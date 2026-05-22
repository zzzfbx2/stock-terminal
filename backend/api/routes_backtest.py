"""Backtest API routes."""

import asyncio

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.massive_client import massive
from core.cache import cache
from backtest.engine import run_backtest

router = APIRouter(prefix="/api/backtest", tags=["backtest"])


class BacktestRequest(BaseModel):
    ticker: str
    from_date: str
    to_date: str
    entry_threshold: float = 30.0
    exit_threshold: float = -10.0
    initial_capital: float = 100000.0


@router.post("/run")
async def run_backtest_endpoint(req: BacktestRequest):
    """Run all signal strategies against historical data for a ticker."""
    ticker = req.ticker.upper()
    cache_key = f"backtest:{ticker}:{req.from_date}:{req.to_date}:{req.entry_threshold}:{req.exit_threshold}"

    cached = cache.get(cache_key)
    if cached:
        return cached

    # Fetch historical OHLCV in a thread (blocking Polygon SDK call)
    try:
        bars = await asyncio.to_thread(
            massive.get_aggs,
            ticker, 1, "day",
            req.from_date, req.to_date, 5000,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to fetch data: {e}")

    if not bars or len(bars) < 60:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient data for {ticker}: need at least 60 bars, got {len(bars or [])}",
        )

    # Run backtest in a thread (CPU-bound numpy)
    result = await asyncio.to_thread(
        run_backtest,
        ticker,
        bars,
        req.entry_threshold,
        req.exit_threshold,
        req.initial_capital,
    )

    cache.set(cache_key, result, ttl=300)
    return result
