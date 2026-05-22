"""Settings API routes for managing API keys and configuration."""

import os
from pathlib import Path
from fastapi import APIRouter, Body
from pydantic import BaseModel

from config import settings

router = APIRouter(prefix="/api/settings", tags=["settings"])

ENV_PATH = Path(__file__).parent.parent / ".env"


class APIKeysUpdate(BaseModel):
    massive_api_key: str | None = None
    massive_s3_access_key_id: str | None = None
    massive_s3_secret_access_key: str | None = None
    massive_s3_endpoint: str | None = None
    massive_s3_bucket: str | None = None


class WatchlistUpdate(BaseModel):
    tickers: list[str]


class SignalWeightsUpdate(BaseModel):
    garch_weight: float | None = None
    rainbow_weight: float | None = None
    insider_weight: float | None = None


@router.get("/api-keys")
async def get_api_keys():
    """Get current API key configuration (masked)."""
    def mask(val: str) -> str:
        if len(val) <= 8:
            return "***"
        return val[:4] + "..." + val[-4:]

    return {
        "massive_api_key": mask(settings.MASSIVE_API_KEY) if settings.MASSIVE_API_KEY else "",
        "massive_s3_access_key_id": mask(settings.MASSIVE_S3_ACCESS_KEY_ID) if settings.MASSIVE_S3_ACCESS_KEY_ID else "",
        "massive_s3_secret_access_key": mask(settings.MASSIVE_S3_SECRET_ACCESS_KEY) if settings.MASSIVE_S3_SECRET_ACCESS_KEY else "",
        "massive_s3_endpoint": settings.MASSIVE_S3_ENDPOINT,
        "massive_s3_bucket": settings.MASSIVE_S3_BUCKET,
        "has_api_key": bool(settings.MASSIVE_API_KEY),
        "has_s3_keys": bool(settings.MASSIVE_S3_ACCESS_KEY_ID and settings.MASSIVE_S3_SECRET_ACCESS_KEY),
    }


@router.put("/api-keys")
async def update_api_keys(keys: APIKeysUpdate):
    """Update API keys and persist to .env file."""
    env_vars = {}
    if ENV_PATH.exists():
        for line in ENV_PATH.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env_vars[k.strip()] = v.strip()

    if keys.massive_api_key is not None:
        env_vars["MASSIVE_API_KEY"] = keys.massive_api_key
        settings.MASSIVE_API_KEY = keys.massive_api_key
    if keys.massive_s3_access_key_id is not None:
        env_vars["MASSIVE_S3_ACCESS_KEY_ID"] = keys.massive_s3_access_key_id
        settings.MASSIVE_S3_ACCESS_KEY_ID = keys.massive_s3_access_key_id
    if keys.massive_s3_secret_access_key is not None:
        env_vars["MASSIVE_S3_SECRET_ACCESS_KEY"] = keys.massive_s3_secret_access_key
        settings.MASSIVE_S3_SECRET_ACCESS_KEY = keys.massive_s3_secret_access_key
    if keys.massive_s3_endpoint is not None:
        env_vars["MASSIVE_S3_ENDPOINT"] = keys.massive_s3_endpoint
        settings.MASSIVE_S3_ENDPOINT = keys.massive_s3_endpoint
    if keys.massive_s3_bucket is not None:
        env_vars["MASSIVE_S3_BUCKET"] = keys.massive_s3_bucket
        settings.MASSIVE_S3_BUCKET = keys.massive_s3_bucket

    # Write back to .env
    lines = [f"{k}={v}" for k, v in env_vars.items()]
    ENV_PATH.write_text("\n".join(lines) + "\n")

    return {"status": "updated", "message": "API keys updated. Restart server to reinitialize clients."}


@router.get("/watchlist")
async def get_watchlist():
    """Get default watchlist tickers."""
    return {"tickers": settings.DEFAULT_WATCHLIST}


@router.put("/watchlist")
async def update_watchlist(data: WatchlistUpdate):
    """Update watchlist tickers."""
    settings.DEFAULT_WATCHLIST = [t.upper() for t in data.tickers]
    return {"tickers": settings.DEFAULT_WATCHLIST}


@router.get("/signal-weights")
async def get_signal_weights():
    """Get current signal model weights."""
    return {
        "garch_weight": settings.GARCH_WEIGHT,
        "rainbow_weight": settings.RAINBOW_WEIGHT,
        "insider_weight": settings.INSIDER_WEIGHT,
    }


@router.put("/signal-weights")
async def update_signal_weights(data: SignalWeightsUpdate):
    """Update signal model weights."""
    if data.garch_weight is not None:
        settings.GARCH_WEIGHT = data.garch_weight
    if data.rainbow_weight is not None:
        settings.RAINBOW_WEIGHT = data.rainbow_weight
    if data.insider_weight is not None:
        settings.INSIDER_WEIGHT = data.insider_weight

    total = settings.GARCH_WEIGHT + settings.RAINBOW_WEIGHT + settings.INSIDER_WEIGHT

    return {
        "garch_weight": settings.GARCH_WEIGHT,
        "rainbow_weight": settings.RAINBOW_WEIGHT,
        "insider_weight": settings.INSIDER_WEIGHT,
        "total": round(total, 2),
        "warning": "Weights should sum to 1.0" if abs(total - 1.0) > 0.01 else None,
    }


@router.get("/status")
async def get_system_status():
    """Check API connectivity status."""
    from core.massive_client import massive

    status = {"api_connected": False, "s3_configured": False}

    try:
        snap = massive.get_snapshot("AAPL")
        status["api_connected"] = snap is not None and "ticker" in (snap or {})
    except Exception as e:
        status["api_error"] = str(e)

    status["s3_configured"] = bool(settings.MASSIVE_S3_ACCESS_KEY_ID and settings.MASSIVE_S3_SECRET_ACCESS_KEY)

    return status
