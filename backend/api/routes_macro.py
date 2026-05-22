"""Macro regime and economy data API routes."""

from fastapi import APIRouter

from core.massive_client import massive
from core.cache import cache
from analysis.macro import compute_macro_regime, compute_macro_dashboard

router = APIRouter(prefix="/api/macro", tags=["macro"])


@router.get("/regime")
async def get_macro_regime():
    """Get current macro regime (yield curve + CPI analysis)."""
    cache_key = "macro:regime"
    cached = cache.get(cache_key)
    if cached:
        return cached

    yields = await massive.get_treasury_yields(limit=30)
    inflation = await massive.get_inflation(limit=12)

    result = compute_macro_regime(yields, inflation)
    cache.set(cache_key, result, ttl=3600)
    return result


@router.get("/yields")
async def get_yields():
    """Get recent treasury yield curve data."""
    cache_key = "macro:yields"
    cached = cache.get(cache_key)
    if cached:
        return cached

    yields = await massive.get_treasury_yields(limit=30)
    result = {"yields": yields}
    cache.set(cache_key, result, ttl=3600)
    return result


@router.get("/dashboard")
async def get_macro_dashboard():
    """Comprehensive macro dashboard: regime + yield curve + history + inflation."""
    cache_key = "macro:dashboard"
    cached = cache.get(cache_key)
    if cached:
        return cached

    import asyncio
    yields, inflation = await asyncio.gather(
        massive.get_treasury_yields(limit=30),
        massive.get_inflation(limit=12),
    )

    result = compute_macro_dashboard(yields, inflation)
    cache.set(cache_key, result, ttl=3600)
    return result
