#!/usr/bin/env python3
"""Live sensor dashboard for SSH on the Pi. Press x to exit (Ctrl+C also works).

Run from the pi-platform directory with the venv active, e.g.:
  cd ~/morgan/pi-platform && . .venv/bin/activate && python scripts/sensor_tui.py

Direct hardware (GPIO / I2C / 1-Wire) in this process — mic/smoke stay at defaults unless workers run here.

While morgan-web is running, poll the API for the same snapshot as the Status page (live mic, etc.):
  python scripts/sensor_tui.py --http
  python scripts/sensor_tui.py --http http://127.0.0.1:8080/api -i 0.25
"""

from __future__ import annotations

import argparse
import json
import select
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.config import get_settings
from app.services.hardware import hardware_hub
from app.services.runtime import runtime_signals


def _clear() -> None:
    sys.stdout.write("\033[2J\033[H")
    sys.stdout.flush()


def _fmt_temp(c: object) -> str:
    if c is None:
        return "—"
    if isinstance(c, (int, float)):
        return f"{float(c):.2f} °C"
    return "—"


def _fmt_pct(p: object) -> str:
    if p is None:
        return "—"
    if isinstance(p, (int, float)):
        return f"{float(p):.1f} %"
    return "—"


def _fmt_hpa(h: object) -> str:
    if h is None:
        return "—"
    if isinstance(h, (int, float)):
        return f"{float(h):.1f} hPa"
    return "—"


def _read_key_unix(timeout: float) -> str | None:
    if select.select([sys.stdin], [], [], timeout)[0]:
        return sys.stdin.read(1)
    return None


def _fetch_status_board(api_base: str) -> dict[str, Any] | None:
    url = api_base.rstrip("/") + "/status/services"
    req = urllib.request.Request(url, headers={"Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=2.5) as resp:
            return json.loads(resp.read().decode())
    except (urllib.error.URLError, urllib.error.HTTPError, json.JSONDecodeError, OSError):
        return None


def _lines_from_api(data: dict[str, Any], ts: str, interval: float, api_base: str, tty_ok: bool) -> list[str]:
    s = data.get("sensors") or {}
    mic = s.get("mic_level_rms")
    mic_s = f"{float(mic):.6f}" if isinstance(mic, (int, float)) else "—"

    lines: list[str] = [
        "  Morgan@Home — sensor monitor (HTTP)   (x = exit, Ctrl+C = quit)",
        f"  Source: {api_base}/status/services",
        f"  Updated: {ts}   (refresh {interval}s)",
        "",
        "  Snapshot (from running morgan-web)",
        f"    pir_motion:            {s.get('pir_motion')}",
        f"    temperature (air):     {_fmt_temp(s.get('temperature_c'))}",
        f"    water_temperature:     {_fmt_temp(s.get('water_temperature_c'))}",
        f"    humidity:              {_fmt_pct(s.get('humidity_pct'))}",
        f"    pressure:              {_fmt_hpa(s.get('pressure_hpa'))}",
        f"    mic_level_rms:         {mic_s}",
        f"    smoke_chirp_detected:  {s.get('smoke_chirp_detected')}",
        f"    pet_sound_hint:        {s.get('pet_sound_hint')}",
        f"    flow_pulses_last_hour: {s.get('flow_pulses_last_hour')}",
        f"    wake_transcript:       {str(s.get('wake_transcript') or '—')[:72]}",
    ]
    mb = s.get("mic_event_badges")
    if isinstance(mb, list) and mb:
        lines.append(f"    mic_events:            {', '.join(str(x) for x in mb)}")
    lines += [
        "",
        "  Related services",
    ]
    for svc in data.get("services", []):
        if not isinstance(svc, dict):
            continue
        name = str(svc.get("name", ""))
        if name in (
            "PIR sensor",
            "Climate sensor",
            "DS18B20 (water/probe)",
            "Microphone worker",
        ):
            ok = svc.get("healthy")
            det = str(svc.get("detail", ""))[:100]
            lines.append(f"    [{'OK' if ok else '!!'}] {name}: {det}")
    lines += [
        "",
        "  ─────────────────────────────────────────",
        "  Press x to exit" if tty_ok else "  Ctrl+C to exit (no TTY for single-key exit)",
    ]
    return lines


def _read_key_win(timeout: float) -> str | None:
    import msvcrt

    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if msvcrt.kbhit():
            ch = msvcrt.getch()
            if ch in (b"\x03",):
                raise KeyboardInterrupt
            try:
                return ch.decode("utf-8", errors="replace")
            except Exception:
                return "?"
        time.sleep(0.05)
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description="Live Morgan hardware / sensor view over SSH.")
    parser.add_argument(
        "--http",
        nargs="?",
        const="http://127.0.0.1:8080/api",
        metavar="API_BASE",
        help="Read sensors from running Morgan (e.g. http://127.0.0.1:8080/api) for live mic/smoke. Default base if flag alone.",
    )
    parser.add_argument("-i", "--interval", type=float, default=0.5, help="Refresh seconds (default 0.5)")
    args = parser.parse_args()
    interval = max(0.15, float(args.interval))
    api_base: str | None = args.http

    tty_ok = sys.stdin.isatty() and sys.stdout.isatty()
    use_unix_raw = tty_ok and sys.platform != "win32"

    old_term: list | None = None
    if use_unix_raw:
        import termios
        import tty

        fd = sys.stdin.fileno()
        old_term = termios.tcgetattr(fd)
        tty.setcbreak(fd)

    try:
        while True:
            ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

            if api_base:
                data = _fetch_status_board(api_base)
                if data is None:
                    lines = [
                        "  Morgan@Home — sensor monitor (HTTP)",
                        f"  Updated: {ts}",
                        f"  ERROR: could not GET {api_base}/status/services",
                        "  Check that morgan-web is running and the URL is correct.",
                        "",
                        "  Press x to exit" if tty_ok else "  Ctrl+C to exit",
                    ]
                else:
                    lines = _lines_from_api(data, ts, interval, api_base, tty_ok)
            else:
                frame = hardware_hub.read_frame()
                cfg = get_settings()
                rs = runtime_signals

                lines = [
                    "  Morgan@Home — sensor monitor (direct hardware)   (x = exit, Ctrl+C = quit)",
                    f"  Updated: {ts}   (refresh {interval}s)",
                    "  Tip: python scripts/sensor_tui.py --http   for live mic/smoke from morgan-web",
                    "",
                    "  PIR motion",
                    f"    reading: {'YES' if frame.pir_motion else 'no'}",
                    f"    driver:  {'ready' if hardware_hub.pir_ready else 'unavailable'}",
                    "",
                    "  Climate (BME280 / I2C)",
                    f"    temperature: {_fmt_temp(frame.temperature_c)}",
                    f"    humidity:    {_fmt_pct(frame.humidity_pct)}",
                    f"    pressure:    {_fmt_hpa(frame.pressure_hpa)}",
                    f"    driver:      {'ready' if hardware_hub.climate_ready else 'unavailable'}",
                ]
                if not hardware_hub.climate_ready and hardware_hub.climate_init_error:
                    lines.append(f"    note:        {hardware_hub.climate_init_error[:120]}")

                lines += [
                    "",
                    "  Water / probe (DS18B20, 1-Wire)",
                ]
                if cfg.ds18b20_enabled:
                    slave = hardware_hub.ds18b20_slave_id
                    lines.append(f"    reading:     {_fmt_temp(frame.water_temperature_c)}")
                    lines.append(f"    slave id:    {slave or '(none discovered)'}")
                    lines.append(f"    enabled:     yes (DS18B20_DEVICE_ID={cfg.ds18b20_device_id or 'auto'})")
                else:
                    lines.append("    (disabled in config: DS18B20_ENABLED=false)")

                lines += [
                    "",
                    "  Flow (pulses in last hour)",
                    f"    count:       {frame.flow_pulses_last_hour if frame.flow_pulses_last_hour is not None else '—'}",
                    "",
                    "  Microphone / smoke / wake (this process only — use --http for live server)",
                    f"    mic_rms:     {rs.mic_rms:.6f}",
                    f"    note:        {rs.last_audio_note or '—'}",
                    f"    smoke_chirp: {rs.smoke_chirp}",
                    f"    pet_hint:    {rs.pet_sound_hint}",
                    f"    last_wake:   {(rs.last_wake_transcript or '—')[:72]}",
                    "",
                ]
                if frame.last_error:
                    lines.append(f"  Hardware last_error: {frame.last_error}")
                    lines.append("")

                lines.append("  ─────────────────────────────────────────")
                lines.append("  Press x to exit" if tty_ok else "  Ctrl+C to exit (no TTY for single-key exit)")

            _clear()
            sys.stdout.write("\n".join(lines) + "\n")
            sys.stdout.flush()

            if tty_ok:
                if sys.platform == "win32":
                    key = _read_key_win(interval)
                else:
                    key = _read_key_unix(interval)
                if key and key.lower() == "x":
                    break
            else:
                time.sleep(interval)
    except KeyboardInterrupt:
        pass
    finally:
        if use_unix_raw and old_term is not None:
            import termios

            termios.tcsetattr(sys.stdin.fileno(), termios.TCSADRAIN, old_term)
        print("\nBye.")


if __name__ == "__main__":
    main()
