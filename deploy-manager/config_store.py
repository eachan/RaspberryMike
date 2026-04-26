"""Persist deploy-manager settings between sessions (Windows-friendly)."""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import keyring

APP_NAME = "RaspberryMikeDeploy"
CONFIG_DIR = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local")) / APP_NAME
CONFIG_FILE = CONFIG_DIR / "deploy_config.json"
SERVICE_KEYRING = "deploy_services_json"


@dataclass
class ServiceEntry:
    id: str
    name: str
    systemd_unit: str


@dataclass
class DeployConfig:
    host: str = ""
    port: int = 22
    username: str = ""
    use_password: bool = True
    key_path: str = ""
    remote_base_path: str = "~/morgan"
    openai_api_key: str = ""
    local_project_root: str = ""

    services: list[ServiceEntry] = field(
        default_factory=lambda: [
            ServiceEntry(
                id="morgan-web",
                name="Morgan Web",
                systemd_unit="morgan-web.service",
            )
        ]
    )

    def to_json_dict(self) -> dict[str, Any]:
        d = asdict(self)
        d["services"] = [asdict(s) for s in self.services]
        return d

    @staticmethod
    def from_json_dict(data: dict[str, Any]) -> DeployConfig:
        services_raw = data.get("services") or []
        services = [
            ServiceEntry(
                id=s.get("id", "svc"),
                name=s.get("name", "Service"),
                systemd_unit=s.get("systemd_unit", "service.service"),
            )
            for s in services_raw
        ]
        return DeployConfig(
            host=data.get("host", ""),
            port=int(data.get("port", 22)),
            username=data.get("username", ""),
            use_password=bool(data.get("use_password", True)),
            key_path=data.get("key_path", ""),
            remote_base_path=data.get("remote_base_path", "/home/pi/morgan"),
            openai_api_key="",
            local_project_root=data.get("local_project_root", ""),
            services=services or DeployConfig().services,
        )


def load_config() -> DeployConfig:
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    cfg = DeployConfig()
    if CONFIG_FILE.is_file():
        try:
            raw = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
            cfg = DeployConfig.from_json_dict(raw)
        except (json.JSONDecodeError, OSError, TypeError, ValueError):
            cfg = DeployConfig()
    key = keyring.get_password(APP_NAME, "openai_api_key")
    if key:
        cfg.openai_api_key = key
    return cfg


def save_config(cfg: DeployConfig, password: str | None = None) -> None:
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    to_save = cfg.to_json_dict()
    to_save.pop("openai_api_key", None)
    CONFIG_FILE.write_text(json.dumps(to_save, indent=2), encoding="utf-8")
    if cfg.openai_api_key:
        keyring.set_password(APP_NAME, "openai_api_key", cfg.openai_api_key)
    if password is not None and cfg.username and cfg.host:
        keyring.set_password(APP_NAME, f"ssh_password:{cfg.username}@{cfg.host}", password)


def get_cached_password(cfg: DeployConfig) -> str | None:
    return keyring.get_password(APP_NAME, f"ssh_password:{cfg.username}@{cfg.host}")
