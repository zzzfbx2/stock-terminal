"""API routes for the Rainbow Oscillator Scanner."""

from fastapi import APIRouter, Query
from pydantic import BaseModel

from analysis.rainbow_scanner import scan_rainbow, get_ticker_rainbow

router = APIRouter(prefix="/api/analysis", tags=["rainbow"])


class RainbowScanRequest(BaseModel):
    tickers: list[str]


@router.post("/rainbow/scan")
async def rainbow_scan(req: RainbowScanRequest):
    """Scan multiple tickers for Rainbow Oscillator signals.

    Accepts a list of tickers, returns results sorted by |score| descending.
    """
    return await scan_rainbow(tickers=req.tickers)


@router.get("/rainbow/ticker")
async def rainbow_ticker(
    ticker: str = Query(..., min_length=1, max_length=10),
):
    """Detailed Rainbow Oscillator analysis for a single ticker.

    Returns 180-bar oscillator history with crossover events.
    """
    return await get_ticker_rainbow(ticker=ticker.upper())
