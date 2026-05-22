"""Signal generation API routes."""

import asyncio
from fastapi import APIRouter

from core.massive_client import massive
from core.cache import cache
from signals.garch import compute_garch_signal
from signals.rainbow import compute_rainbow_oscillator
from signals.insider import compute_insider_signal
from signals.composite import compute_composite_signal

router = APIRouter(prefix="/api/signals", tags=["signals"])


@router.get("/{ticker}")
async def get_signals(ticker: str):
    """Get composite buy/sell signal for a ticker."""
    cache_key = f"signal:{ticker}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    ticker = ticker.upper()

    # Fetch price data + short interest in parallel
    aggs_task = asyncio.to_thread(massive.get_aggs, ticker, 1, "day", limit=365)
    si_task = massive.get_short_interest(ticker)
    sv_task = massive.get_short_volume(ticker, limit=5)

    aggs, short_interest, short_volume = await asyncio.gather(
        aggs_task, si_task, sv_task, return_exceptions=True,
    )
    if isinstance(aggs, Exception):
        aggs = []
    if isinstance(short_interest, Exception):
        short_interest = None
    if isinstance(short_volume, Exception):
        short_volume = []

    closes = [a["close"] for a in aggs if a.get("close")]

    # Compute all signals
    garch = compute_garch_signal(closes)
    rainbow = compute_rainbow_oscillator(closes)
    insider = await asyncio.to_thread(
        compute_insider_signal, ticker, short_interest, short_volume,
    )

    composite = compute_composite_signal(ticker, garch, rainbow, insider)
    result = composite.to_dict()

    cache.set(cache_key, result, ttl=30)
    return result


@router.get("/{ticker}/garch")
async def get_garch_signal(ticker: str):
    """Get GARCH volatility signal only."""
    ticker = ticker.upper()
    aggs = massive.get_aggs(ticker, 1, "day", limit=365)
    closes = [a["close"] for a in aggs if a.get("close")]
    return compute_garch_signal(closes).to_dict()


@router.get("/{ticker}/rainbow")
async def get_rainbow_signal(ticker: str):
    """Get Rainbow Oscillator signal only."""
    ticker = ticker.upper()
    aggs = massive.get_aggs(ticker, 1, "day", limit=200)
    closes = [a["close"] for a in aggs if a.get("close")]
    return compute_rainbow_oscillator(closes).to_dict()
