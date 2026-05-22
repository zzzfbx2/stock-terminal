import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent / ".env")


class Settings:
    MASSIVE_API_KEY: str = os.getenv("MASSIVE_API_KEY", "")
    MASSIVE_S3_ACCESS_KEY_ID: str = os.getenv("MASSIVE_S3_ACCESS_KEY_ID", "")
    MASSIVE_S3_SECRET_ACCESS_KEY: str = os.getenv("MASSIVE_S3_SECRET_ACCESS_KEY", "")
    MASSIVE_S3_ENDPOINT: str = os.getenv("MASSIVE_S3_ENDPOINT", "https://files.massive.com")
    MASSIVE_S3_BUCKET: str = os.getenv("MASSIVE_S3_BUCKET", "flatfiles")

    CORS_ORIGINS: list[str] = [
        o.strip() for o in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:3003,http://127.0.0.1:3000",
        ).split(",") if o.strip()
    ]
    DEFAULT_WATCHLIST: list[str] = ["AAPL", "MSFT", "GOOGL", "TSLA", "NVDA", "AMZN", "META", "SPY", "QQQ", "AMD"]

    # Signal weights
    GARCH_WEIGHT: float = 0.35
    RAINBOW_WEIGHT: float = 0.35
    INSIDER_WEIGHT: float = 0.30


settings = Settings()
