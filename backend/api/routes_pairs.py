"""API routes for the Cointegration / Statistical Arbitrage Pairs Engine."""

from fastapi import APIRouter, Query

from analysis.cointegration import scan_pairs, test_pair

router = APIRouter(prefix="/api/analysis", tags=["pairs"])


@router.get("/pairs")
async def pairs_scan(
    universe: str = Query("all", regex="^(all|dow30|nasdaq100)$"),
    min_zscore: float = Query(1.5, ge=0.5, le=5.0),
):
    """Scan for cointegrated pairs within sector groups.

    Returns pairs sorted by |Z-Score| descending.
    Only pairs that pass ADF (p < 0.05) and meet min_zscore threshold.
    """
    return await scan_pairs(universe=universe, min_zscore=min_zscore)


@router.get("/pairs/test")
async def pairs_test(
    a: str = Query(..., min_length=1, max_length=10),
    b: str = Query(..., min_length=1, max_length=10),
):
    """Test a specific pair for cointegration.

    Returns full analysis with spread_history[] for charting.
    """
    return await test_pair(ticker_a=a.upper(), ticker_b=b.upper())
