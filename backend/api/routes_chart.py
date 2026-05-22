"""Chart data API routes."""

from fastapi import APIRouter, Query
from core.massive_client import massive
from core.cache import cache

router = APIRouter(prefix="/api/chart", tags=["chart"])


@router.get("/aggs/{ticker}")
async def get_aggregates(
    ticker: str,
    timespan: str = Query(default="day", regex="^(minute|hour|day|week|month)$"),
    multiplier: int = Query(default=1, ge=1, le=60),
    from_date: str | None = None,
    to_date: str | None = None,
    limit: int = Query(default=500, le=5000),
):
    """Get OHLCV aggregate bars for charting."""
    cache_key = f"aggs:{ticker}:{timespan}:{multiplier}:{from_date}:{to_date}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    aggs = massive.get_aggs(
        ticker=ticker.upper(),
        multiplier=multiplier,
        timespan=timespan,
        from_date=from_date,
        to_date=to_date,
        limit=limit,
    )

    result = {"ticker": ticker.upper(), "count": len(aggs), "bars": aggs}
    cache.set(cache_key, result, ttl=15)
    return result


@router.get("/snapshot/{ticker}")
async def get_snapshot(ticker: str):
    """Get current ticker snapshot."""
    snap = massive.get_snapshot(ticker.upper())
    return snap or {"error": "not found"}


@router.get("/indicators/{ticker}")
async def get_indicators(ticker: str):
    """Get all technical indicators for a ticker."""
    import asyncio

    sma_20, sma_50, ema_12, ema_26, rsi, macd = await asyncio.gather(
        massive.get_sma(ticker.upper(), 20),
        massive.get_sma(ticker.upper(), 50),
        massive.get_ema(ticker.upper(), 12),
        massive.get_ema(ticker.upper(), 26),
        massive.get_rsi(ticker.upper()),
        massive.get_macd(ticker.upper()),
    )

    return {
        "ticker": ticker.upper(),
        "sma_20": sma_20[:50],
        "sma_50": sma_50[:50],
        "ema_12": ema_12[:50],
        "ema_26": ema_26[:50],
        "rsi": rsi[:50],
        "macd": macd[:50],
    }
