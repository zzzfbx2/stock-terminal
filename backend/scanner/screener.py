"""Market-wide scanner using Massive snapshot data."""

from typing import Any

from core.massive_client import massive
from core.cache import cache


PRESET_SCANS = {
    "top_gainers": {"description": "Top 20 gainers by % change"},
    "top_losers": {"description": "Top 20 losers by % change"},
    "high_volume": {"description": "Stocks with volume > 2x 20-day average"},
    "oversold_bounce": {"description": "RSI < 30 with positive momentum"},
    "overbought": {"description": "RSI > 70 nearing resistance"},
    "squeeze_candidates": {"description": "High short interest + rising price"},
    "gap_up": {"description": "Gap up > 2% from previous close"},
    "gap_down": {"description": "Gap down > 2% from previous close"},
}


async def run_scan(scan_type: str, filters: dict | None = None) -> list[dict]:
    """Run a market scan and return matching tickers."""
    cache_key = f"scan:{scan_type}:{str(filters)}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    results = []

    if scan_type == "top_gainers":
        results = massive.get_gainers_losers("gainers")

    elif scan_type == "top_losers":
        results = massive.get_gainers_losers("losers")

    elif scan_type in ("high_volume", "gap_up", "gap_down", "oversold_bounce", "overbought"):
        snapshots = massive.get_all_snapshots()
        results = _filter_snapshots(snapshots, scan_type, filters)

    if results:
        cache.set(cache_key, results, ttl=30)

    return results


def _filter_snapshots(snapshots: list[dict], scan_type: str, filters: dict | None = None) -> list[dict]:
    """Apply filters to snapshot data."""
    filtered = []

    for snap in snapshots:
        if not snap.get("ticker") or not snap.get("close"):
            continue

        if scan_type == "high_volume":
            vol = snap.get("volume", 0)
            if vol and vol > 1_000_000:  # Base filter, will refine with avg volume
                snap["scan_reason"] = f"Volume: {vol:,.0f}"
                filtered.append(snap)

        elif scan_type == "gap_up":
            prev = snap.get("prev_close", 0)
            open_price = snap.get("open", 0)
            if prev and open_price and prev > 0:
                gap = (open_price - prev) / prev * 100
                if gap > 2.0:
                    snap["gap_percent"] = round(gap, 2)
                    snap["scan_reason"] = f"Gap up {gap:.1f}%"
                    filtered.append(snap)

        elif scan_type == "gap_down":
            prev = snap.get("prev_close", 0)
            open_price = snap.get("open", 0)
            if prev and open_price and prev > 0:
                gap = (open_price - prev) / prev * 100
                if gap < -2.0:
                    snap["gap_percent"] = round(gap, 2)
                    snap["scan_reason"] = f"Gap down {gap:.1f}%"
                    filtered.append(snap)

    # Sort by relevance
    if scan_type == "high_volume":
        filtered.sort(key=lambda x: x.get("volume", 0), reverse=True)
    elif scan_type in ("gap_up", "gap_down"):
        filtered.sort(key=lambda x: abs(x.get("gap_percent", 0)), reverse=True)

    return filtered[:50]


def get_presets() -> dict:
    return PRESET_SCANS
