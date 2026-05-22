"""API routes for the Liquidity Void / Volume Profile Engine."""

from fastapi import APIRouter, Query

from analysis.volume_profile import scan_voids, get_ticker_detail

router = APIRouter(prefix="/api/analysis", tags=["volume"])


@router.get("/volume/scan")
async def volume_scan(
    universe: str = Query("all", regex="^(all|dow30|nasdaq100)$"),
    min_score: float = Query(40.0, ge=10.0, le=100.0),
):
    """Scan for tickers with high-probability liquidity voids.

    Returns tickers sorted by top void score descending.
    Only tickers with at least one void scoring >= min_score.
    """
    return await scan_voids(universe=universe, min_score=min_score)


@router.get("/volume/profile")
async def volume_profile(
    ticker: str = Query(..., min_length=1, max_length=10),
):
    """Get full volume profile + void analysis for a single ticker.

    Returns profile bins, voids, FVGs, GARCH regime, and trade setups.
    """
    return await get_ticker_detail(ticker=ticker.upper())
