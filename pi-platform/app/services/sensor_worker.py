"""Background sampling for PIR / environment sensors."""

from __future__ import annotations

import threading
import time
from app.config import get_settings
from app.services.hardware import append_motion_event, hardware_hub
from app.services.settings_cache import get_public


class SensorWorker(threading.Thread):
    def __init__(self) -> None:
        super().__init__(daemon=True)
        self._stop = threading.Event()

    def stop(self) -> None:
        self._stop.set()

    def run(self) -> None:
        path = get_settings().data_dir / "motion_events.json"
        while not self._stop.is_set():
            frame = hardware_hub.read_frame()
            public = get_public()
            if frame.pir_motion:
                append_motion_event(path)
            flow_disabled = (not public.hardware.flow_sensor_enabled) or (
                get_settings().flow_gpio_pin is None
            )
            if flow_disabled:
                hardware_hub.note_flow_pulse()
            time.sleep(2.0)
