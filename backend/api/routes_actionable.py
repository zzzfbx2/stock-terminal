"""API routes for the actionable scanner."""

from fastapi import APIRouter
from pydantic import BaseModel, Field

from scanner.actionable import scan_universe

router = APIRouter(prefix="/api/scanner", tags=["actionable-scanner"])


class ActionableScanRequest(BaseModel):
    risk_per_trade: float = Field(default=500.0, ge=10, le=100_000)
    universe: str = Field(default="all", pattern="^(all|dow30|nasdaq100)$")


@router.post("/actionable")
async def run_actionable_scan(req: ActionableScanRequest):
    """Scan NASDAQ-100 / DOW-30 for actionable BUY/SELL signals.

    Returns trade plans with entry, stop-loss, targets, and position sizing.
    """
    result = await scan_universe(
        universe=req.universe,
        risk_per_trade=req.risk_per_trade,
    )
    return result
