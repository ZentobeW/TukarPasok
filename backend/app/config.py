from decimal import Decimal
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql://tukarpasok:tukarpasok_dev@localhost:5432/tukarpasok"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-4-hydrogen"
    gemini_fallback_model: str = "gemini-3.5-flash-lite"
    gemini_secondary_fallback_models: str = "gemini-3.5-flash,gemini-3.1-flash-lite"
    fx_fallback_usd_idr: Decimal = Decimal("18417.00")
    fx_breach_threshold_usd_idr: Decimal = Decimal("18350.00")
    telegram_bot_token: str = ""
    telegram_demo_chat_id: str = ""
    webhook_fallback_url: str = ""
    backend_cors_origins: str = "http://localhost:3000"
    app_env: str = "development"


settings = Settings()
