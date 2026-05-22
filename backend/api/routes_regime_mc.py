"""Regime-Aware Monte Carlo Simulation API routes."""

import asyncio

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from core.massive_client import massive
from core.cache import cache
from analysis.regime_montecarlo import run_regime_monte_carlo

router = APIRouter(prefix="/api/regime-mc", tags=["regime-montecarlo"])


class RegimeMCRequest(BaseModel):
    ticker: str
    holding_days: int = Field(default=30, ge=5, le=252)
    n_sims: int = Field(default=2000, ge=500, le=50000)
    target_price: float | None = None
    position_value: float = Field(default=10000.0, ge=100.0)
    model: str = Field(default="regime_aware", pattern="^(regime_aware|jump_diffusion)$")


@router.post("/simulate")
async def run_simulation(req: RegimeMCRequest):
    """Run regime-aware Monte Carlo simulation for a ticker.

    Classifies the stock's regime (trending/mean-reverting/random-walk)
    and uses the appropriate simulation kernel.
    """
    ticker = req.ticker.upper()
    cache_key = (
        f"rmc:{ticker}:{req.holding_days}:{req.n_sims}:"
        f"{req.model}:{req.target_price}:{req.position_value}"
    )

    cached = cache.get(cache_key)
    if cached:
        return cached

    # Fetch daily bars (need >= 60, prefer 500 for robust Hurst/OU)
    try:
        bars = await asyncio.to_thread(
            massive.get_aggs,
            ticker, 1, "day",
            None, None, 500,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to fetch data: {e}")

    if not bars or len(bars) < 60:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient data for {ticker}: need >= 60 bars, got {len(bars or [])}",
        )

    # Run simulation in thread (CPU-bound numpy)
    result = await asyncio.to_thread(
        run_regime_monte_carlo,
        bars,
        req.holding_days,
        req.n_sims,
        req.target_price,
        req.position_value,
        req.model,
    )
    result["ticker"] = ticker

    cache.set(cache_key, result, ttl=300)
    return result
