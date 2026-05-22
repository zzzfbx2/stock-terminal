"""Gann Square of 9 data API routes."""

from fastapi import APIRouter, Query
from core.massive_client import massive
from core.cache import cache
from datetime import datetime, timedelta

router = APIRouter(prefix="/api/gann", tags=["gann"])


@router.get("/price-range/{ticker}")
async def get_price_range(
    ticker: str,
    days: int = Query(default=365, ge=1, le=1825),
):
    """Get period high, low, their dates, and current price for Gann calculations."""
    cache_key = f"gann:range:{ticker.upper()}:{days}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    to_date = datetime.now().strftime("%Y-%m-%d")
    from_date = (datetime.now() - timedelta(days=days)).strftime("%Y-%m-%d")

    aggs = massive.get_aggs(
        ticker=ticker.upper(),
        multiplier=1,
        timespan="day",
        from_date=from_date,
        to_date=to_date,
        limit=5000,
    )

    if not aggs:
        return {"error": "No data available"}

    # Find period high and low with their dates
    high_bar = max(aggs, key=lambda b: b["high"])
    low_bar = min(aggs, key=lambda b: b["low"])

    # Get current price from snapshot
    snap = massive.get_snapshot(ticker.upper())
    current_price = snap.get("close", aggs[-1]["close"]) if snap else aggs[-1]["close"]

    result = {
        "ticker": ticker.upper(),
        "period_days": days,
        "current_price": current_price,
        "period_high": high_bar["high"],
        "period_high_date": datetime.fromtimestamp(
            high_bar["timestamp"] / 1000
        ).strftime("%Y-%m-%d"),
        "period_low": low_bar["low"],
        "period_low_date": datetime.fromtimestamp(
            low_bar["timestamp"] / 1000
        ).strftime("%Y-%m-%d"),
    }
    cache.set(cache_key, result, ttl=60)
    return result
