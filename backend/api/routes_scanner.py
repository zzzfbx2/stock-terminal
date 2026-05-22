"""Scanner API routes."""

from fastapi import APIRouter, Query
from scanner.screener import run_scan, get_presets

router = APIRouter(prefix="/api/scanner", tags=["scanner"])


@router.get("/presets")
async def list_presets():
    """List available scan presets."""
    return get_presets()


@router.get("/run/{scan_type}")
async def execute_scan(scan_type: str):
    """Run a specific scan preset."""
    results = await run_scan(scan_type)
    return {"scan_type": scan_type, "count": len(results), "results": results}
