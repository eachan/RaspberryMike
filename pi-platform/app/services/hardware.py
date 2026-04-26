"""GPIO / I2C sensors with safe fallbacks off-device."""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from app.config import get_settings

_BME280_CHIP_ID_REG = 0xD0
_BME280_CHIP_IDS = frozenset({0x60, 0x58})  # BME280 / BMP280


@dataclass
class LiveSensorFrame:
    pir_motion: bool = False
    temperature_c: float | None = None
    """Room / air temperature from BME280 when present."""

    water_temperature_c: float | None = None
    """DS18B20 1-Wire probe (sysfs) when enabled — typically water tank or pipe."""

    humidity_pct: float | None = None
    pressure_hpa: float | None = None
    mic_rms: float | None = None
    flow_pulses_last_hour: int | None = None
    last_error: str | None = None


def _climate_error_hints(exc: Exception) -> str:
    msg = str(exc).strip()
    parts = [msg] if msg else []
    if isinstance(exc, PermissionError) or "Permission denied" in msg:
        parts.append("I2C permission denied: add the service user to group i2c (sudo usermod -aG i2c USER) then reboot")
    if isinstance(exc, FileNotFoundError) or "No such file or directory" in msg:
        parts.append(
            "No /dev/i2c-*: enable I2C (sudo raspi-config → Interface Options → I2C, "
            "or dtparam=i2c_arm=on in /boot/firmware/config.txt), then reboot if the device node is still missing"
        )
    if "No BME280" in msg or "chip id" in msg.lower():
        parts.append("Check wiring (SDA GPIO2, SCL GPIO3), 3V3, and ADDR pin (0x76 vs 0x77)")
    return " — ".join(parts)


_W1_ROOT = Path("/sys/bus/w1/devices")


def _discover_ds18b20_dir(w1_root: Path = _W1_ROOT) -> Path | None:
    if not w1_root.is_dir():
        return None
    for child in sorted(w1_root.iterdir()):
        if child.is_dir() and child.name.startswith("28-") and (child / "w1_slave").is_file():
            return child
    return None


def _read_ds18b20_celsius(device_dir: Path) -> float | None:
    """Parse Maxim DS18B20 ``w1_slave`` (millidegrees t= line, CRC YES)."""
    slave = device_dir / "w1_slave"
    try:
        raw = slave.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    lines = [ln.strip() for ln in raw.strip().splitlines() if ln.strip()]
    if len(lines) < 2:
        return None
    if "YES" not in lines[0]:
        return None
    m = re.search(r"t=(-?\d+)", lines[1])
    if not m:
        return None
    return int(m.group(1)) / 1000.0


class HardwareHub:
    def __init__(self) -> None:
        self._pir = None
        self._bus = None
        self._cal_params = None
        self._bme_address: int | None = None
        self._climate_init_error: str | None = None
        self._last_flow_ts: float = time.time()
        self._pulse_times: list[float] = []
        self._init_attempted = False
        self._init_error: str | None = None
        self._ds18b20_resolved_id: str | None = None

    def _ensure(self) -> None:
        if self._init_attempted:
            return
        self._init_attempted = True
        try:
            from gpiozero import MotionSensor

            settings = get_settings()
            self._pir = MotionSensor(settings.pir_gpio_pin)
        except Exception as exc:  # pragma: no cover - dev machines
            self._pir = None
            self._init_error = f"pir:{exc}"

        try:
            from smbus2 import SMBus
            import bme280

            if not hasattr(bme280, "load_calibration_params"):
                raise ImportError(
                    "Wrong PyPI package: this 'bme280' module has no load_calibration_params. "
                    "Run: pip uninstall -y bme280 && pip install 'RPi.bme280>=0.2.4' pytz"
                )

            settings = get_settings()
            addrs: list[int] = []
            for a in (settings.bme280_address, 0x76, 0x77):
                if a not in addrs:
                    addrs.append(a)
            buses: list[int] = []
            for b in (settings.bme280_bus, 1, 10, 0, 13, 14):
                if b not in buses:
                    buses.append(b)

            self._climate_init_error = None
            any_bus_opened = False
            for bus_num in buses:
                try:
                    bus = SMBus(bus_num)
                except OSError as exc:
                    if self._climate_init_error is None:
                        self._climate_init_error = _climate_error_hints(exc)
                    continue
                any_bus_opened = True
                matched = False
                for addr in addrs:
                    try:
                        chip = bus.read_byte_data(addr, _BME280_CHIP_ID_REG)
                    except OSError:
                        continue
                    if chip not in _BME280_CHIP_IDS:
                        continue
                    calibration = bme280.load_calibration_params(bus, addr)
                    self._bus = bus
                    self._cal_params = calibration
                    self._bme_address = addr
                    matched = True
                    break
                if matched:
                    break
                try:
                    bus.close()
                except OSError:
                    pass

            if self._bus is None:
                if any_bus_opened:
                    self._climate_init_error = (
                        "I2C buses opened but no BME280/BMP280 at 0x76 or 0x77 — "
                        "check wiring (SDA GPIO2 pin 3, SCL GPIO3 pin 5), 3V3, GND, ADDR jumper"
                    )
                detail = self._climate_init_error or "No BME280/BMP280 found — enable I2C and attach sensor"
                raise OSError(detail)
        except Exception as exc:  # pragma: no cover
            self._bus = None
            self._cal_params = None
            self._bme_address = None
            if self._climate_init_error is None:
                self._climate_init_error = _climate_error_hints(exc)
            suffix = f"bme:{exc}"
            self._init_error = f"{self._init_error};{suffix}" if self._init_error else suffix

    def read_frame(self) -> LiveSensorFrame:
        self._ensure()
        frame = LiveSensorFrame()
        if self._pir is not None:
            try:
                frame.pir_motion = bool(self._pir.motion_detected)
            except Exception as exc:
                frame.last_error = str(exc)
        if self._bus is not None and self._cal_params is not None:
            try:
                import bme280

                addr = self._bme_address if self._bme_address is not None else get_settings().bme280_address
                reading = bme280.sample(self._bus, addr, self._cal_params)
                frame.temperature_c = float(reading.temperature)
                frame.humidity_pct = float(reading.humidity)
                frame.pressure_hpa = float(reading.pressure)
            except Exception as exc:
                frame.last_error = str(exc)
        now = time.time()
        self._pulse_times = [t for t in self._pulse_times if now - t < 3600]
        frame.flow_pulses_last_hour = len(self._pulse_times)

        settings = get_settings()
        if settings.ds18b20_enabled:
            device_dir: Path | None = None
            configured = (settings.ds18b20_device_id or "").strip()
            if configured:
                cand = _W1_ROOT / configured
                if (cand / "w1_slave").is_file():
                    device_dir = cand
            if device_dir is None and self._ds18b20_resolved_id:
                cand = _W1_ROOT / self._ds18b20_resolved_id
                if (cand / "w1_slave").is_file():
                    device_dir = cand
            if device_dir is None:
                device_dir = _discover_ds18b20_dir()
                if device_dir is not None and not configured:
                    self._ds18b20_resolved_id = device_dir.name
            if device_dir is not None:
                wt = _read_ds18b20_celsius(device_dir)
                if wt is not None:
                    frame.water_temperature_c = float(wt)

        return frame

    def note_flow_pulse(self) -> None:
        now = time.time()
        self._pulse_times.append(now)
        self._last_flow_ts = now

    def last_flow_event_ts(self) -> float:
        return self._last_flow_ts

    @property
    def pir_ready(self) -> bool:
        self._ensure()
        return self._pir is not None

    @property
    def climate_ready(self) -> bool:
        self._ensure()
        return self._bus is not None

    @property
    def climate_init_error(self) -> str | None:
        self._ensure()
        return self._climate_init_error

    @property
    def ds18b20_slave_id(self) -> str | None:
        """Resolved 1-Wire slave folder name (``28-…``), if any."""
        self._ensure()
        cfg = get_settings().ds18b20_device_id
        if cfg and (_W1_ROOT / cfg.strip() / "w1_slave").is_file():
            return cfg.strip()
        return self._ds18b20_resolved_id


hardware_hub = HardwareHub()


def load_motion_events(path) -> list[float]:
    try:
        raw = path.read_text(encoding="utf-8")
        data = json.loads(raw)
        if isinstance(data, list):
            return [float(x) for x in data if isinstance(x, (int, float))]
    except Exception:
        pass
    return []


def append_motion_event(path, ts: float | None = None) -> None:
    ts = ts or datetime.now(timezone.utc).timestamp()
    events = load_motion_events(path)
    events.append(ts)
    cutoff = datetime.now(timezone.utc).timestamp() - 86400
    events = [e for e in events if e >= cutoff]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(events), encoding="utf-8")
