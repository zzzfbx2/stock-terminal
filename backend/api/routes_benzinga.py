"""Benzinga analyst ratings and earnings API routes."""

from fastapi import APIRouter

from core.massive_client import massive
from core.cache import cache

router = APIRouter(prefix="/api/benzinga", tags=["benzinga"])


@router.get("/consensus/{ticker}")
async def get_consensus(ticker: str):
    """Get Benzinga consensus analyst ratings for a ticker."""
    ticker = ticker.upper()
    cache_key = f"benzinga:consensus:{ticker}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    result = await massive.get_consensus_ratings(ticker)
    if result is None:
        result = {"ticker": ticker, "error": "No consensus data available"}

    cache.set(cache_key, result, ttl=300)
    return result


@router.get("/earnings/{ticker}")
async def get_earnings(ticker: str, limit: int = 4):
    """Get recent earnings data for a ticker."""
    ticker = ticker.upper()
    cache_key = f"benzinga:earnings:{ticker}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    earnings = await massive.get_earnings(ticker, limit=limit)
    result = {"ticker": ticker, "earnings": earnings}
    cache.set(cache_key, result, ttl=300)
    return result


@router.get("/ratings/{ticker}")
async def get_ratings(ticker: str, limit: int = 10):
    """Get recent analyst upgrades/downgrades for a ticker."""
    ticker = ticker.upper()
    cache_key = f"benzinga:ratings:{ticker}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    ratings = await massive.get_analyst_ratings(ticker, limit=limit)
    result = {"ticker": ticker, "ratings": ratings}
    cache.set(cache_key, result, ttl=300)
    return result
