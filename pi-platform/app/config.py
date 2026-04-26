from functools import lru_cache
from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Override with DATA_DIR or MORGAN_DATA_DIR to keep SQLite outside the deployed tree (survives full-tree uploads).
    data_dir: Path = Field(
        default_factory=lambda: Path(__file__).resolve().parent.parent / "data",
        validation_alias=AliasChoices("data_dir", "DATA_DIR", "MORGAN_DATA_DIR"),
    )
    database_url: str = "sqlite+aiosqlite:///./data/app.db"
    openai_api_key: str = ""
    pir_gpio_pin: int = 17
    # I2C: enable in raspi-config; app also probes common buses / 0x76+0x77 if defaults fail
    bme280_bus: int = 1
    bme280_address: int = 0x76
    # DS18B20 1-Wire: default Pi overlay uses GPIO4 (physical pin 7). Set dtoverlay=w1-gpio,gpiopin=4 in
    # /boot/firmware/config.txt, reboot, then a folder like 28-xxxx appears under /sys/bus/w1/devices/.
    ds18b20_enabled: bool = True
    ds18b20_device_id: str | None = Field(
        default=None,
        description="1-Wire slave id folder under /sys/bus/w1/devices/ (e.g. 28-03119760123ff); else first 28-*.",
    )

    flow_gpio_pin: int | None = None
    assistant_wake_phrase: str = "hey morgan"
    public_bind: str = "0.0.0.0"
    port: int = 8080


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.data_dir.mkdir(parents=True, exist_ok=True)
    return s
