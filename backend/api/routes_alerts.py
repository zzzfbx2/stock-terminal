"""Alert management API routes."""

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from core.alert_engine import alert_engine

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


class CreateAlertRequest(BaseModel):
    ticker: str
    alert_type: str = "signal_threshold"  # signal_threshold | price_level
    condition: str = "above"              # above | below
    threshold: float = 0
    message: str = ""
    one_shot: bool = True


@router.post("/create")
async def create_alert(req: CreateAlertRequest):
    """Create a new alert rule."""
    if req.alert_type not in ("signal_threshold", "price_level"):
        raise HTTPException(400, "alert_type must be 'signal_threshold' or 'price_level'")
    if req.condition not in ("above", "below"):
        raise HTTPException(400, "condition must be 'above' or 'below'")

    rule = alert_engine.add_rule(
        ticker=req.ticker,
        alert_type=req.alert_type,
        condition=req.condition,
        threshold=req.threshold,
        message=req.message,
        one_shot=req.one_shot,
    )
    return rule.to_dict()


@router.get("/list")
async def list_alerts():
    """List all alert rules."""
    return {"rules": alert_engine.list_rules()}


@router.delete("/{rule_id}")
async def delete_alert(rule_id: str):
    """Delete an alert rule."""
    removed = alert_engine.remove_rule(rule_id)
    if not removed:
        raise HTTPException(404, "Alert rule not found")
    return {"status": "deleted", "id": rule_id}


@router.get("/history")
async def alert_history(limit: int = 50):
    """Get fired alert history."""
    return {"alerts": alert_engine.get_history(limit)}


@router.delete("/history/clear")
async def clear_history():
    """Clear fired alert history."""
    alert_engine.clear_history()
    return {"status": "cleared"}
