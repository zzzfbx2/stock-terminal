"""Monte Carlo Simulation API routes."""

import asyncio

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from core.massive_client import massive
from core.cache import cache
from analysis.montecarlo import run_monte_carlo

router = APIRouter(prefix="/api/montecarlo", tags=["montecarlo"])


class MonteCarloRequest(BaseModel):
    ticker: str
    holding_days: int = Field(default=30, ge=5, le=252)
    n_sims: int = Field(default=10000, ge=1000, le=100000)
    target_price: float | None = None
    position_value: float = Field(default=10000.0, ge=100.0)
    model: str = Field(default="gbm", pattern="^(gbm|jump_diffusion)$")
    drift_mode: str = Field(default="historical", pattern="^(historical|risk_free)$")


@router.post("/simulate")
async def run_simulation(req: MonteCarloRequest):
    """Run Monte Carlo simulation for a ticker."""
    ticker = req.ticker.upper()
    cache_key = (
        f"mc:{ticker}:{req.holding_days}:{req.n_sims}:"
        f"{req.model}:{req.drift_mode}:{req.target_price}:{req.position_value}"
    )

    cached = cache.get(cache_key)
    if cached:
        return cached

    # Fetch daily bars (need enough for calibration)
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
        run_monte_carlo,
        bars,
        req.holding_days,
        req.n_sims,
        req.target_price,
        req.position_value,
        req.model,
        req.drift_mode,
    )
    result["ticker"] = ticker

    cache.set(cache_key, result, ttl=300)
    return result
