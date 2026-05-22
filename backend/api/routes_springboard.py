"""API routes for the Springboard Scanner."""

from fastapi import APIRouter, Query

from analysis.springboard import scan_springboard, get_ticker_springboard

router = APIRouter(prefix="/api/analysis", tags=["springboard"])


@router.get("/springboard/scan")
async def springboard_scan(
    universe: str = Query("all", regex="^(all|dow30|nasdaq100)$"),
):
    """Scan for springboard setups — month-low bounce + week-high breakout.

    Returns tickers sorted by springboard score descending.
    """
    return await scan_springboard(universe=universe)


@router.get("/springboard/ticker")
async def springboard_ticker(
    ticker: str = Query(..., min_length=1, max_length=10),
):
    """Analyze a single ticker for springboard setup.

    Returns springboard analysis or error message if no signal.
    """
    return await get_ticker_springboard(ticker=ticker.upper())
