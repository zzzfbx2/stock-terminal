"""Macro regime computation from treasury yields and inflation data."""

from typing import Any


def compute_macro_regime(yields: list[dict], inflation: list[dict]) -> dict:
    """Determine macro regime from yield curve shape and CPI trend.

    Regime logic:
        RISK-OFF:  Inverted yield curve (10Y-2Y < 0)
        CAUTIOUS:  Flat curve (spread < 0.5) + rising inflation
        RISK-ON:   Steep curve (spread > 1.0) + cooling inflation
        NEUTRAL:   Everything else

    Returns:
        Dict with regime, yield_spread, cpi_latest, cpi_trend, and raw data.
    """
    result: dict[str, Any] = {
        "regime": "NEUTRAL",
        "yield_spread": None,
        "yield_10y": None,
        "yield_2y": None,
        "cpi_latest": None,
        "cpi_trend": None,
        "cpi_3mo_ago": None,
    }

    # ── Yield spread (10Y - 2Y) ──
    if yields:
        latest = yields[0]
        y10 = latest.get("yield_10_year")
        y2 = latest.get("yield_2_year")
        if y10 is not None and y2 is not None:
            result["yield_10y"] = y10
            result["yield_2y"] = y2
            result["yield_spread"] = round(y10 - y2, 3)

    # ── CPI trend (latest vs 3 months ago) ──
    if inflation:
        latest_cpi = inflation[0].get("cpi_year_over_year")
        result["cpi_latest"] = latest_cpi

        # Find ~3 months back
        if len(inflation) >= 4:
            cpi_3mo = inflation[3].get("cpi_year_over_year")
            result["cpi_3mo_ago"] = cpi_3mo
            if latest_cpi is not None and cpi_3mo is not None:
                result["cpi_trend"] = round(latest_cpi - cpi_3mo, 3)

    # ── Regime determination ──
    spread = result["yield_spread"]
    trend = result["cpi_trend"]

    if spread is not None:
        if spread < 0:
            result["regime"] = "RISK-OFF"
        elif spread < 0.5 and trend is not None and trend > 0:
            result["regime"] = "CAUTIOUS"
        elif spread > 1.0 and (trend is None or trend <= 0):
            result["regime"] = "RISK-ON"
        else:
            result["regime"] = "NEUTRAL"

    return result


# ── Maturity order for yield curve ──────────────────────────────
_MATURITIES = [
    ("1M", 1, "yield_1_month"),
    ("3M", 3, "yield_3_month"),
    ("6M", 6, "yield_6_month"),
    ("1Y", 12, "yield_1_year"),
    ("2Y", 24, "yield_2_year"),
    ("5Y", 60, "yield_5_year"),
    ("10Y", 120, "yield_10_year"),
    ("30Y", 360, "yield_30_year"),
]


def compute_macro_dashboard(yields: list[dict], inflation: list[dict]) -> dict:
    """Build comprehensive macro dashboard data.

    Returns regime, yield curve, yield history, inflation history,
    derived spreads, and curve shape classification.
    """
    regime = compute_macro_regime(yields, inflation)

    # ── Current yield curve (latest data point) ──
    yield_curve: list[dict] = []
    if yields:
        latest = yields[0]
        for label, months, key in _MATURITIES:
            val = latest.get(key)
            if val is not None:
                yield_curve.append({
                    "maturity": label,
                    "months": months,
                    "yield_pct": round(val, 3),
                })

    # ── Yield history for charting (chronological order) ──
    yield_history: list[dict] = []
    for y in reversed(yields):
        y10 = y.get("yield_10_year")
        y2 = y.get("yield_2_year")
        if y10 is not None and y2 is not None:
            yield_history.append({
                "date": y.get("date", ""),
                "yield_10y": round(y10, 3),
                "yield_2y": round(y2, 3),
                "spread": round(y10 - y2, 3),
            })

    # ── Inflation history for charting (chronological order) ──
    inflation_history: list[dict] = []
    for i in reversed(inflation):
        inflation_history.append({
            "date": i.get("date", ""),
            "cpi_yoy": i.get("cpi_year_over_year"),
            "cpi_core": i.get("cpi_core"),
        })

    # ── Derived metrics ──
    spread_10y_2y = regime.get("yield_spread")
    spread_10y_3m = None
    if yields:
        latest = yields[0]
        y10 = latest.get("yield_10_year")
        y3m = latest.get("yield_3_month")
        if y10 is not None and y3m is not None:
            spread_10y_3m = round(y10 - y3m, 3)

    # Curve shape classification
    curve_shape = "NORMAL"
    if spread_10y_2y is not None:
        if spread_10y_2y < 0:
            curve_shape = "INVERTED"
        elif spread_10y_2y < 0.25:
            curve_shape = "FLAT"
        elif spread_10y_2y > 1.5:
            curve_shape = "STEEP"

    return {
        "regime": regime,
        "yield_curve": yield_curve,
        "yield_history": yield_history,
        "inflation_history": inflation_history,
        "spread_10y_2y": spread_10y_2y,
        "spread_10y_3m": spread_10y_3m,
        "curve_shape": curve_shape,
    }
