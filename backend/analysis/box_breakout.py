"""Box Breakout Engine — PDH/PDL Breakout vs Fakeout Assessment.

Combines 8 independent scoring factors into a composite Breakout Score
(0-100) with actionable trade setups and a fakeout risk checklist.

Box Levels:
  PDH = Previous Day High, PDL = Previous Day Low
  Box Range = PDH - PDL, Box Midpoint = (PDH + PDL) / 2

Scoring Factors (F&O, total 100):
  1. ADR Exhaustion       (20) — daily range consumed
  2. GEX Regime           (20) — gamma exposure dealer effect
  3. OU Z-Score           (15) — distance from OU equilibrium
  4. Hurst Exponent       (15) — trending vs mean-reverting
  5. Volume at Approach   (10) — 5-min volume surge
  6. Options Signal       (10) — directional alignment
  7. VRP Regime            (5) — volatility risk premium
  8. Markov Transition     (5) — zone transition probability

Non-F&O Redistribution (6 factors, total 100):
  ADR: 29, OU: 21, Hurst: 21, Volume: 14, VRP: 8, Markov: 7

Trade Types:
  LONG_BREAK  — breakout above PDH (score >= 65 + AT/ABOVE PDH)
  SHORT_BREAK — breakout below PDL (score >= 65 + AT/BELOW PDL)
  FADE_SHORT  — fakeout short into box (score < 35 + ABOVE/AT PDH)
  FADE_LONG   — fakeout long into box (score < 35 + BELOW/AT PDL)
  NO_TRADE    — everything else
"""

import math
from typing import Any

import numpy as np


# ── Constants ────────────────────────────────────────────────────

FNO_WEIGHTS = {
    "adr_exhaustion": 20,
    "gex_regime": 20,
    "ou_zscore": 15,
    "hurst": 15,
    "volume_approach": 10,
    "options_signal": 10,
    "vrp_regime": 5,
    "markov_transition": 5,
}

NON_FNO_WEIGHTS = {
    "adr_exhaustion": 29,
    "ou_zscore": 21,
    "hurst": 21,
    "volume_approach": 14,
    "vrp_regime": 8,
    "markov_transition": 7,
}

SCORE_LABELS = {
    70: "STRONG BREAKOUT",
    55: "MODERATE BREAKOUT",
    40: "WEAK / UNCERTAIN",
    0: "FAKEOUT LIKELY",
}


# ── Box Level Computation ────────────────────────────────────────

def compute_box_levels(
    daily_ohlcv: list[dict],
    ltp: float,
    intraday_ohlcv: list[dict] | None = None,
) -> dict[str, Any]:
    """Compute PDH, PDL, box range, ADR, and today's range consumption.

    CRITICAL: Appends LTP as today's bar to daily OHLCV so that
    [-1] = today, [-2] = yesterday (correct PDH/PDL source).

    Args:
        daily_ohlcv: List of daily bar dicts (keys: open, high, low, close, volume).
        ltp: Live last traded price.
        intraday_ohlcv: Optional 5-min candle dicts for today's range.
    """
    if len(daily_ohlcv) < 12:
        raise ValueError(f"Need >= 12 daily bars, got {len(daily_ohlcv)}")

    # Append LTP as today's bar
    highs = [b["high"] for b in daily_ohlcv] + [ltp]
    lows = [b["low"] for b in daily_ohlcv] + [ltp]
    closes = [b["close"] for b in daily_ohlcv] + [ltp]

    # PDH/PDL = yesterday's high/low ([-2] because [-1] is today)
    pdh = highs[-2]
    pdl = lows[-2]
    box_range = pdh - pdl

    if box_range < 1e-6:
        box_range = 1e-6  # prevent division by zero

    box_midpoint = (pdh + pdl) / 2.0

    # ADR_10: mean of daily ranges for last 10 completed days
    # [-2] to [-11] = 10 completed days (skip today at [-1])
    n_adr = min(10, len(daily_ohlcv))
    daily_ranges = []
    for i in range(n_adr):
        idx = -(i + 2)  # -2, -3, ..., -11
        if abs(idx) <= len(highs):
            daily_ranges.append(highs[idx] - lows[idx])

    adr_10 = float(np.mean(daily_ranges)) if daily_ranges else box_range

    # Today's range: prefer intraday data
    if intraday_ohlcv and len(intraday_ohlcv) > 0:
        today_high = max(b["high"] for b in intraday_ohlcv)
        today_low = min(b["low"] for b in intraday_ohlcv)
    else:
        today_high = ltp
        today_low = ltp

    adr_consumed = (today_high - today_low) / adr_10 if adr_10 > 1e-6 else 0.0

    return {
        "pdh": round(pdh, 2),
        "pdl": round(pdl, 2),
        "box_range": round(box_range, 2),
        "box_midpoint": round(box_midpoint, 2),
        "adr_10": round(adr_10, 2),
        "adr_consumed": round(adr_consumed, 4),
        "today_high": round(today_high, 2),
        "today_low": round(today_low, 2),
        "ltp": round(ltp, 2),
    }


# ── Position Classification ─────────────────────────────────────

def classify_position(ltp: float, pdh: float, pdl: float, box_range: float) -> dict:
    """Classify LTP position relative to the box.

    Tolerance = 3% of box range.
    """
    tolerance = box_range * 0.03
    position_pct = ((ltp - pdl) / box_range) * 100 if box_range > 1e-6 else 50.0

    if ltp > pdh + tolerance:
        position = "ABOVE_PDH"
    elif abs(ltp - pdh) <= tolerance:
        position = "AT_PDH"
    elif ltp < pdl - tolerance:
        position = "BELOW_PDL"
    elif abs(ltp - pdl) <= tolerance:
        position = "AT_PDL"
    else:
        position = "INSIDE_BOX"

    return {
        "position": position,
        "position_pct": round(position_pct, 1),
    }


# ── The 8 Scoring Factors ───────────────────────────────────────

def _score_adr_exhaustion(adr_consumed: float, weight: int) -> dict:
    """Factor 1: ADR Exhaustion."""
    if adr_consumed < 0.50:
        score = weight
        label = "Ample range for breakout"
    elif adr_consumed < 0.80:
        score = weight // 2
        label = "Moderate range remaining"
    elif adr_consumed < 1.00:
        score = 0
        label = "Range near exhaustion"
    elif adr_consumed < 1.25:
        score = -(weight // 2)
        label = "Extended, fakeout risk elevated"
    else:
        score = -weight
        label = "Severely extended, high fakeout risk"

    return {"name": "ADR Exhaustion", "weight": weight, "score": score, "label": label,
            "value": round(adr_consumed, 4)}


def _score_gex_regime(
    gex_profile: dict | None,
    ltp: float,
    pdh: float,
    pdl: float,
    box_range: float,
    weight: int,
) -> dict:
    """Factor 2: GEX Regime (F&O only).

    Negative gamma → dealer amplification (+12).
    Positive gamma → dealer pinning (-12).
    Position vs HVL adjusts ±4. Options wall proximity adjusts ±4.
    Clamped to [-weight, +weight].
    """
    if gex_profile is None:
        return {"name": "GEX Regime", "weight": 0, "score": 0,
                "label": "N/A (non-F&O)", "value": None}

    score = 0
    labels = []

    gamma_regime = gex_profile.get("gamma_regime", "neutral")
    hvl = gex_profile.get("hvl")
    call_wall = gex_profile.get("call_wall")
    put_wall = gex_profile.get("put_wall")

    # Gamma direction
    if gamma_regime == "negative":
        score += 12
        labels.append("Dealer amplification")
    elif gamma_regime == "positive":
        score -= 12
        labels.append("Dealer pinning")

    # Position vs HVL
    if hvl is not None:
        if ltp < hvl and gamma_regime == "negative":
            score += 4
            labels.append("Downside momentum")
        elif ltp > hvl and gamma_regime == "positive":
            score -= 4
            labels.append("Mean reversion pull")

    # Options wall proximity (within 50% of box range)
    proximity = box_range * 0.50
    if call_wall is not None and abs(ltp - call_wall) < proximity:
        score -= 4
        labels.append("Near call wall")
    if put_wall is not None and abs(ltp - put_wall) < proximity:
        score -= 4
        labels.append("Near put wall")

    score = int(np.clip(score, -weight, weight))

    return {"name": "GEX Regime", "weight": weight, "score": score,
            "label": "; ".join(labels) if labels else "Neutral", "value": gamma_regime}


def _score_ou_zscore(z_score: float | None, weight: int) -> dict:
    """Factor 3: OU Z-Score.

    Low |z| = near equilibrium (breakout-friendly).
    High |z| = overstretched (fakeout risk).
    """
    if z_score is None:
        return {"name": "OU Z-Score", "weight": weight, "score": 0,
                "label": "N/A (insufficient data)", "value": None}

    az = abs(z_score)
    if az < 0.5:
        score = weight
        label = "Near equilibrium, breakout-friendly"
    elif az < 1.0:
        score = int(weight * 0.53)  # ~8 for weight=15
        label = "Mild extension"
    elif az < 1.5:
        score = 0
        label = "Moderate extension, neutral"
    elif az < 2.0:
        score = -int(weight * 0.53)
        label = "Stretched, mean reversion risk"
    else:
        score = -weight
        label = "Severely stretched, fakeout likely"

    return {"name": "OU Z-Score", "weight": weight, "score": score,
            "label": label, "value": round(z_score, 4)}


def _score_hurst(hurst: float | None, weight: int) -> dict:
    """Factor 4: Hurst Exponent."""
    if hurst is None:
        return {"name": "Hurst Exponent", "weight": weight, "score": 0,
                "label": "N/A", "value": None}

    if hurst > 0.60:
        score = weight
        label = "Strong trending, breakout favorable"
    elif hurst > 0.55:
        score = int(weight * 0.53)
        label = "Mild trending bias"
    elif hurst > 0.45:
        score = 0
        label = "Random walk, neutral"
    elif hurst > 0.40:
        score = -int(weight * 0.53)
        label = "Mild mean-reverting"
    else:
        score = -weight
        label = "Strong mean-reverting, fakeout risk"

    return {"name": "Hurst Exponent", "weight": weight, "score": score,
            "label": label, "value": round(hurst, 4)}


def _score_volume(
    intraday_volumes: list[float] | None,
    weight: int,
) -> dict:
    """Factor 5: Volume at Approach.

    Compares mean of last 5 bars to session average.
    """
    if not intraday_volumes or len(intraday_volumes) < 6:
        return {"name": "Volume at Approach", "weight": weight, "score": 0,
                "label": "N/A (no intraday data)", "value": None}

    session_avg = float(np.mean(intraday_volumes))
    if session_avg < 1e-6:
        return {"name": "Volume at Approach", "weight": weight, "score": 0,
                "label": "No volume data", "value": 0.0}

    recent_avg = float(np.mean(intraday_volumes[-5:]))
    vol_ratio = recent_avg / session_avg

    if vol_ratio > 2.0:
        score = weight
        label = "Volume surge, strong confirmation"
    elif vol_ratio > 1.5:
        score = weight // 2
        label = "Elevated volume"
    elif vol_ratio > 0.8:
        score = 0
        label = "Normal, neutral"
    else:
        score = -weight
        label = "Thin volume, weak conviction"

    return {"name": "Volume at Approach", "weight": weight, "score": score,
            "label": label, "value": round(vol_ratio, 4)}


def _score_options_signal(
    options_signal: dict | None,
    position: str,
    weight: int,
) -> dict:
    """Factor 6: Options Signal alignment (F&O only).

    Checks if options direction aligns with box position.
    """
    if options_signal is None:
        return {"name": "Options Signal", "weight": 0, "score": 0,
                "label": "N/A (non-F&O)", "value": None}

    direction = options_signal.get("direction", "NEUTRAL")
    conviction = options_signal.get("conviction", 0)

    # Alignment check
    bullish_positions = ("AT_PDH", "ABOVE_PDH")
    bearish_positions = ("AT_PDL", "BELOW_PDL")

    aligned = False
    opposed = False

    if position in bullish_positions and direction in ("BUY_CE", "BULLISH"):
        aligned = True
    elif position in bearish_positions and direction in ("BUY_PE", "BEARISH"):
        aligned = True
    elif position in bullish_positions and direction in ("BUY_PE", "BEARISH"):
        opposed = True
    elif position in bearish_positions and direction in ("BUY_CE", "BULLISH"):
        opposed = True

    if aligned and conviction > 60:
        score = weight
        label = "Options confirm breakout direction"
    elif aligned and conviction > 40:
        score = weight // 2
        label = "Weakly aligned"
    elif opposed and conviction > 60:
        score = -weight
        label = "Options oppose breakout"
    elif opposed and conviction > 40:
        score = -(weight // 2)
        label = "Mildly opposed"
    else:
        score = 0
        label = "Neutral"

    return {"name": "Options Signal", "weight": weight, "score": score,
            "label": label, "value": direction}


def _score_vrp(vrp_data: dict | None, weight: int) -> dict:
    """Factor 7: VRP Regime."""
    if vrp_data is None:
        return {"name": "VRP Regime", "weight": weight, "score": 0,
                "label": "N/A", "value": None}

    regime = vrp_data.get("regime", "neutral")
    vrp_pctile = vrp_data.get("vrp_percentile")

    if regime == "complacency" or (vrp_pctile is not None and vrp_pctile < 20):
        score = weight
        label = "Low fear, breakout favorable"
    elif regime == "overpriced_fear" or (vrp_pctile is not None and vrp_pctile > 80):
        score = -int(weight * 0.6)  # -3 for weight=5
        label = "Elevated fear, fakeout bias"
    else:
        score = 0
        label = "Neutral"

    return {"name": "VRP Regime", "weight": weight, "score": score,
            "label": label, "value": regime}


def _score_markov(
    markov_forecast: dict | None,
    position: str,
    weight: int,
) -> dict:
    """Factor 8: Markov Transition probability."""
    if markov_forecast is None:
        return {"name": "Markov Transition", "weight": weight, "score": 0,
                "label": "N/A", "value": None}

    probs = markov_forecast.get("zone_probabilities", {})
    if not probs:
        return {"name": "Markov Transition", "weight": weight, "score": 0,
                "label": "No forecast data", "value": None}

    # Favorable zones for breakout direction
    bullish_positions = ("AT_PDH", "ABOVE_PDH")
    bearish_positions = ("AT_PDL", "BELOW_PDL")

    if position in bullish_positions:
        # Favorable = high zones (7, 8, 9), unfavorable = low zones (0, 1, 2)
        p_fav = sum(probs.get(str(z), 0) for z in range(7, 10))
        p_unfav = sum(probs.get(str(z), 0) for z in range(0, 3))
    elif position in bearish_positions:
        p_fav = sum(probs.get(str(z), 0) for z in range(0, 3))
        p_unfav = sum(probs.get(str(z), 0) for z in range(7, 10))
    else:
        p_fav = 0.0
        p_unfav = 0.0

    if p_fav > 0.6:
        score = weight
        label = "Zone momentum supports breakout"
    elif p_unfav > 0.6:
        score = -weight
        label = "Zone reversal likely"
    else:
        score = 0
        label = "Balanced"

    return {"name": "Markov Transition", "weight": weight, "score": score,
            "label": label, "value": {"p_favorable": round(p_fav, 4), "p_unfavorable": round(p_unfav, 4)}}


# ── Score Normalization ──────────────────────────────────────────

def normalize_score(factors: list[dict]) -> tuple[float, str]:
    """Normalize bipolar factor scores to [0, 100].

    Formula: ((raw_sum + max_possible) / (2 * max_possible)) * 100

    Returns (score, label).
    """
    active_factors = [f for f in factors if f["weight"] > 0]
    if not active_factors:
        return 50.0, "WEAK / UNCERTAIN"

    max_possible = sum(abs(f["weight"]) for f in active_factors)
    raw_sum = sum(f["score"] for f in active_factors)

    normalized = ((raw_sum + max_possible) / (2 * max_possible)) * 100
    breakout_score = float(np.clip(normalized, 0, 100))

    # Label
    if breakout_score >= 70:
        label = "STRONG BREAKOUT"
    elif breakout_score >= 55:
        label = "MODERATE BREAKOUT"
    elif breakout_score >= 40:
        label = "WEAK / UNCERTAIN"
    else:
        label = "FAKEOUT LIKELY"

    return round(breakout_score, 1), label


# ── ATR (Wilder Smoothing) ──────────────────────────────────────

def compute_atr(daily_ohlcv: list[dict], period: int = 14) -> float:
    """Compute ATR with Wilder smoothing.

    true_range[i] = max(H-L, |H-C_prev|, |L-C_prev|)
    atr = mean(TR[:14]), then atr = (atr*(n-1) + TR[i]) / n
    """
    if len(daily_ohlcv) < period + 1:
        # Fallback: simple average of ranges
        ranges = [b["high"] - b["low"] for b in daily_ohlcv]
        return float(np.mean(ranges)) if ranges else 0.0

    true_ranges = []
    for i, bar in enumerate(daily_ohlcv):
        hl = bar["high"] - bar["low"]
        if i == 0:
            true_ranges.append(hl)
        else:
            prev_close = daily_ohlcv[i - 1]["close"]
            hc = abs(bar["high"] - prev_close)
            lc = abs(bar["low"] - prev_close)
            true_ranges.append(max(hl, hc, lc))

    # Initial ATR = mean of first `period` TRs
    atr = float(np.mean(true_ranges[:period]))

    # Wilder smoothing for remaining TRs
    for i in range(period, len(true_ranges)):
        atr = (atr * (period - 1) + true_ranges[i]) / period

    return round(atr, 2)


# ── Trade Setup Generation ──────────────────────────────────────

def generate_trade_setup(
    score: float,
    position: str,
    ltp: float,
    pdh: float,
    pdl: float,
    box_midpoint: float,
    atr: float,
) -> dict[str, Any]:
    """Generate trade setup based on score and position.

    LONG_BREAK:   score >= 65 + AT/ABOVE PDH
    SHORT_BREAK:  score >= 65 + AT/BELOW PDL
    FADE_SHORT:   score < 35 + ABOVE/AT PDH
    FADE_LONG:    score < 35 + BELOW/AT PDL
    NO_TRADE:     otherwise
    """
    trade: dict[str, Any] = {"direction": "NO_TRADE"}

    if score >= 65 and position in ("AT_PDH", "ABOVE_PDH"):
        entry = pdh + 2
        sl = pdh - 0.5 * atr
        t1 = entry + 1.0 * atr
        t2 = entry + 2.0 * atr
        risk = abs(entry - sl)
        rr = abs(t1 - entry) / risk if risk > 0 else 0

        trade = {
            "direction": "LONG_BREAK",
            "entry": round(entry, 2),
            "stop_loss": round(sl, 2),
            "target_1": round(t1, 2),
            "target_2": round(t2, 2),
            "risk": round(risk, 2),
            "reward_risk_ratio": round(rr, 2),
        }

    elif score >= 65 and position in ("AT_PDL", "BELOW_PDL"):
        entry = pdl - 2
        sl = pdl + 0.5 * atr
        t1 = entry - 1.0 * atr
        t2 = entry - 2.0 * atr
        risk = abs(entry - sl)
        rr = abs(t1 - entry) / risk if risk > 0 else 0

        trade = {
            "direction": "SHORT_BREAK",
            "entry": round(entry, 2),
            "stop_loss": round(sl, 2),
            "target_1": round(t1, 2),
            "target_2": round(t2, 2),
            "risk": round(risk, 2),
            "reward_risk_ratio": round(rr, 2),
        }

    elif score < 35 and position in ("ABOVE_PDH", "AT_PDH"):
        entry = ltp
        sl = ltp + 0.5 * atr
        t1 = box_midpoint
        t2 = pdl
        risk = abs(entry - sl)
        rr = abs(t1 - entry) / risk if risk > 0 else 0

        trade = {
            "direction": "FADE_SHORT",
            "entry": round(entry, 2),
            "stop_loss": round(sl, 2),
            "target_1": round(t1, 2),
            "target_2": round(t2, 2),
            "risk": round(risk, 2),
            "reward_risk_ratio": round(rr, 2),
        }

    elif score < 35 and position in ("BELOW_PDL", "AT_PDL"):
        entry = ltp
        sl = ltp - 0.5 * atr
        t1 = box_midpoint
        t2 = pdh
        risk = abs(entry - sl)
        rr = abs(t1 - entry) / risk if risk > 0 else 0

        trade = {
            "direction": "FADE_LONG",
            "entry": round(entry, 2),
            "stop_loss": round(sl, 2),
            "target_1": round(t1, 2),
            "target_2": round(t2, 2),
            "risk": round(risk, 2),
            "reward_risk_ratio": round(rr, 2),
        }

    return trade


# ── Fakeout Risk Checklist ───────────────────────────────────────

def compute_fakeout_checklist(
    adr_consumed: float,
    gex_profile: dict | None,
    ltp: float,
    z_score: float | None,
    hurst: float | None,
    vol_ratio: float | None,
    box_range: float,
) -> dict[str, Any]:
    """6 binary fakeout risk checks.

    1. ADR Extended:      adr_consumed > 1.0
    2. Gamma Pinning:     positive gamma + price above HVL
    3. OU Stretched:      |z_score| > 1.5
    4. Mean-Reverting H:  hurst < 0.45
    5. Weak Volume:       vol_ratio < 1.0
    6. Wall Magnet:       price within 50% box_range of call/put wall
    """
    checklist = []
    triggered = 0

    # 1. ADR Extended
    check_1 = adr_consumed > 1.0
    checklist.append({
        "check": "ADR Extended",
        "triggered": check_1,
        "condition": "adr_consumed > 1.0",
        "value": round(adr_consumed, 4),
        "rationale": "Range exhausted, no fuel for breakout",
    })
    if check_1:
        triggered += 1

    # 2. Gamma Pinning
    check_2 = False
    if gex_profile is not None:
        gamma = gex_profile.get("gamma_regime", "neutral")
        hvl = gex_profile.get("hvl")
        if gamma == "positive" and hvl is not None and ltp > hvl:
            check_2 = True
    checklist.append({
        "check": "Gamma Pinning",
        "triggered": check_2,
        "condition": "Positive gamma + price above HVL",
        "value": gex_profile.get("gamma_regime") if gex_profile else "N/A",
        "rationale": "Dealer hedging opposes movement",
    })
    if check_2:
        triggered += 1

    # 3. OU Stretched
    check_3 = z_score is not None and abs(z_score) > 1.5
    checklist.append({
        "check": "OU Stretched",
        "triggered": check_3,
        "condition": "|z_score| > 1.5",
        "value": round(z_score, 4) if z_score is not None else "N/A",
        "rationale": "Strong mean-reversion pull",
    })
    if check_3:
        triggered += 1

    # 4. Mean-Reverting Hurst
    check_4 = hurst is not None and hurst < 0.45
    checklist.append({
        "check": "Mean-Reverting Hurst",
        "triggered": check_4,
        "condition": "hurst < 0.45",
        "value": round(hurst, 4) if hurst is not None else "N/A",
        "rationale": "Statistical anti-persistence",
    })
    if check_4:
        triggered += 1

    # 5. Weak Volume
    check_5 = vol_ratio is not None and vol_ratio < 1.0
    checklist.append({
        "check": "Weak Volume",
        "triggered": check_5,
        "condition": "vol_ratio < 1.0",
        "value": round(vol_ratio, 4) if vol_ratio is not None else "N/A",
        "rationale": "No conviction behind the move",
    })
    if check_5:
        triggered += 1

    # 6. Wall Magnet
    check_6 = False
    if gex_profile is not None:
        proximity = box_range * 0.50
        call_wall = gex_profile.get("call_wall")
        put_wall = gex_profile.get("put_wall")
        if call_wall is not None and abs(ltp - call_wall) < proximity:
            check_6 = True
        if put_wall is not None and abs(ltp - put_wall) < proximity:
            check_6 = True
    checklist.append({
        "check": "Wall Magnet",
        "triggered": check_6,
        "condition": "Price within 50% box_range of call/put wall",
        "value": "near wall" if check_6 else "clear",
        "rationale": "Options wall gravity",
    })
    if check_6:
        triggered += 1

    # Risk label
    risk_pct = (triggered / 6) * 100
    if risk_pct >= 67:
        risk_label = "EXTREME"
    elif risk_pct >= 50:
        risk_label = "HIGH"
    elif risk_pct >= 33:
        risk_label = "MODERATE"
    else:
        risk_label = "LOW"

    return {
        "risk_pct": round(risk_pct, 1),
        "risk_label": risk_label,
        "triggered_count": triggered,
        "total_checks": 6,
        "checklist": checklist,
    }


# ── Actionable Insights Generator ────────────────────────────────

def generate_insights(assessment: dict) -> list[dict]:
    """Generate plain-language actionable insights from a completed assessment.

    Produces 7 structured insights that synthesize the score, position,
    factors, and fakeout checklist into trader-friendly narratives.

    Each insight: { type, icon, title, text, sentiment }
    sentiment: "bullish" | "bearish" | "neutral" | "warning"
    """
    insights: list[dict] = []
    box = assessment["box"]
    pos = assessment["position"]
    position = pos["position"]
    position_pct = pos["position_pct"]
    score = assessment["breakout_score"]
    score_label = assessment["score_label"]
    factors = assessment["factors"]
    trade = assessment["trade"]
    fakeout = assessment["fakeout"]
    ltp = box["ltp"]
    pdh = box["pdh"]
    pdl = box["pdl"]
    adr_consumed = box["adr_consumed"]
    atr = assessment["atr"]

    # Helper: find factor by name
    def _factor(name: str) -> dict | None:
        for f in factors:
            if f["name"] == name:
                return f
        return None

    # ── 1. Position Context ──────────────────────────────────
    if position == "ABOVE_PDH":
        dist = ltp - pdh
        dist_pct = (dist / box["box_range"]) * 100 if box["box_range"] > 0 else 0
        insights.append({
            "type": "position",
            "icon": "arrow_upward",
            "title": "Breakout Territory",
            "text": f"Price \u20b9{ltp:.2f} broke above PDH (\u20b9{pdh:.2f}) by \u20b9{dist:.2f} "
                    f"({dist_pct:.0f}% of box range). Trading above yesterday's high — "
                    f"bulls have control unless this is a fakeout.",
            "sentiment": "bullish",
        })
    elif position == "AT_PDH":
        insights.append({
            "type": "position",
            "icon": "horizontal_rule",
            "title": "Testing PDH",
            "text": f"Price \u20b9{ltp:.2f} is testing the Previous Day High (\u20b9{pdh:.2f}). "
                    f"This is a critical decision zone — a sustained hold above PDH "
                    f"confirms breakout, rejection signals fakeout.",
            "sentiment": "neutral",
        })
    elif position == "INSIDE_BOX":
        dist_to_pdh = pdh - ltp
        dist_to_pdl = ltp - pdl
        closer = "PDH" if dist_to_pdh < dist_to_pdl else "PDL"
        insights.append({
            "type": "position",
            "icon": "crop_square",
            "title": "Range-Bound",
            "text": f"Price \u20b9{ltp:.2f} is contained within the box "
                    f"(\u20b9{pdl:.2f} – \u20b9{pdh:.2f}). No breakout yet. "
                    f"Closer to {closer} — watch for a decisive break in that direction.",
            "sentiment": "neutral",
        })
    elif position == "AT_PDL":
        insights.append({
            "type": "position",
            "icon": "horizontal_rule",
            "title": "Testing PDL",
            "text": f"Price \u20b9{ltp:.2f} is testing the Previous Day Low (\u20b9{pdl:.2f}). "
                    f"A break below confirms bearish breakdown. Bounce off PDL "
                    f"signals demand support and potential fakedown.",
            "sentiment": "neutral",
        })
    elif position == "BELOW_PDL":
        dist = pdl - ltp
        dist_pct = (dist / box["box_range"]) * 100 if box["box_range"] > 0 else 0
        insights.append({
            "type": "position",
            "icon": "arrow_downward",
            "title": "Breakdown Territory",
            "text": f"Price \u20b9{ltp:.2f} broke below PDL (\u20b9{pdl:.2f}) by \u20b9{dist:.2f} "
                    f"({dist_pct:.0f}% of box range). Trading below yesterday's low — "
                    f"bears have control unless this is a fakedown.",
            "sentiment": "bearish",
        })

    # ── 2. Breakout vs Fakeout Verdict ───────────────────────
    fakeout_risk = fakeout["risk_label"]
    triggered_count = fakeout["triggered_count"]
    total_checks = fakeout["total_checks"]

    if score >= 65 and position in ("AT_PDH", "ABOVE_PDH"):
        risk_qualifier = "minimal" if triggered_count <= 1 else "moderate" if triggered_count <= 3 else "elevated despite strong score"
        insights.append({
            "type": "verdict",
            "icon": "verified",
            "title": "Bullish Breakout Confirmed",
            "text": f"Score {score:.0f}/100 ({score_label}) with price above PDH supports "
                    f"a genuine upside breakout. Fakeout risk is {risk_qualifier} "
                    f"({triggered_count}/{total_checks} flags). The weight of evidence favors continuation higher.",
            "sentiment": "bullish",
        })
    elif score >= 65 and position in ("AT_PDL", "BELOW_PDL"):
        risk_qualifier = "minimal" if triggered_count <= 1 else "moderate" if triggered_count <= 3 else "elevated despite strong score"
        insights.append({
            "type": "verdict",
            "icon": "verified",
            "title": "Bearish Breakdown Confirmed",
            "text": f"Score {score:.0f}/100 ({score_label}) with price below PDL supports "
                    f"a genuine downside breakdown. Fakeout risk is {risk_qualifier} "
                    f"({triggered_count}/{total_checks} flags). The weight of evidence favors continuation lower.",
            "sentiment": "bearish",
        })
    elif score < 35 and position in ("ABOVE_PDH", "AT_PDH"):
        insights.append({
            "type": "verdict",
            "icon": "warning",
            "title": "Fakeout Alert — Upside Trap",
            "text": f"Price is above PDH but score is only {score:.0f}/100 — the move lacks "
                    f"conviction. {triggered_count}/{total_checks} fakeout flags are active. "
                    f"This looks like a bull trap. Expect price to retreat back into the box.",
            "sentiment": "warning",
        })
    elif score < 35 and position in ("BELOW_PDL", "AT_PDL"):
        insights.append({
            "type": "verdict",
            "icon": "warning",
            "title": "Fakedown Alert — Downside Trap",
            "text": f"Price is below PDL but score is only {score:.0f}/100 — the move lacks "
                    f"conviction. {triggered_count}/{total_checks} fakeout flags are active. "
                    f"This looks like a bear trap. Expect price to recover back into the box.",
            "sentiment": "warning",
        })
    elif position in ("ABOVE_PDH", "BELOW_PDL"):
        direction = "above PDH" if position == "ABOVE_PDH" else "below PDL"
        insights.append({
            "type": "verdict",
            "icon": "help_outline",
            "title": "Inconclusive Breakout",
            "text": f"Price is {direction} but score {score:.0f}/100 is in the neutral zone. "
                    f"Not enough evidence to confirm or deny the breakout. "
                    f"Wait for score to push above 65 (confirm) or below 35 (fakeout) for clarity.",
            "sentiment": "neutral",
        })
    else:
        insights.append({
            "type": "verdict",
            "icon": "hourglass_empty",
            "title": "No Breakout Signal",
            "text": f"Price is inside the box with score {score:.0f}/100. "
                    f"No breakout or breakdown in progress. Monitor for price to approach "
                    f"PDH (\u20b9{pdh:.2f}) or PDL (\u20b9{pdl:.2f}) before taking action.",
            "sentiment": "neutral",
        })

    # ── 3. Range Fuel (ADR Exhaustion) ───────────────────────
    adr_pct = adr_consumed * 100
    if adr_consumed < 0.50:
        insights.append({
            "type": "range_fuel",
            "icon": "local_gas_station",
            "title": "Ample Range Fuel",
            "text": f"Only {adr_pct:.0f}% of the average daily range consumed. "
                    f"Plenty of fuel remaining for a sustained move. "
                    f"Breakouts from this level have room to run.",
            "sentiment": "bullish",
        })
    elif adr_consumed < 0.80:
        insights.append({
            "type": "range_fuel",
            "icon": "local_gas_station",
            "title": "Moderate Range Remaining",
            "text": f"{adr_pct:.0f}% of the average daily range consumed. "
                    f"Some fuel left but the move may slow. Targets should be conservative.",
            "sentiment": "neutral",
        })
    elif adr_consumed < 1.00:
        insights.append({
            "type": "range_fuel",
            "icon": "battery_alert",
            "title": "Range Near Exhaustion",
            "text": f"{adr_pct:.0f}% of the average daily range already consumed. "
                    f"The move is running on fumes. Any breakout from here faces "
                    f"diminishing probability of follow-through today.",
            "sentiment": "warning",
        })
    else:
        insights.append({
            "type": "range_fuel",
            "icon": "battery_alert",
            "title": "Range Exhausted — Extended",
            "text": f"Price has moved {adr_pct:.0f}% of the typical daily range — "
                    f"well beyond normal. This extension significantly elevates "
                    f"reversion risk. New breakouts are suspect at this stretch level.",
            "sentiment": "warning",
        })

    # ── 4. Momentum Character (Hurst + OU) ───────────────────
    hurst_f = _factor("Hurst Exponent")
    ou_f = _factor("OU Z-Score")
    h_val = hurst_f["value"] if hurst_f and hurst_f["value"] is not None else None
    z_val = ou_f["value"] if ou_f and ou_f["value"] is not None else None

    if h_val is not None and z_val is not None:
        az = abs(z_val)
        if h_val > 0.55 and az < 1.0:
            insights.append({
                "type": "momentum",
                "icon": "trending_up",
                "title": "Trending + Near Equilibrium",
                "text": f"Hurst exponent {h_val:.2f} shows trending persistence and "
                        f"OU z-score {z_val:+.2f} indicates price is near fair value. "
                        f"This is the ideal setup for genuine breakouts — momentum with room to extend.",
                "sentiment": "bullish",
            })
        elif h_val < 0.45 and az > 1.5:
            insights.append({
                "type": "momentum",
                "icon": "swap_vert",
                "title": "Mean-Reverting + Stretched",
                "text": f"Hurst exponent {h_val:.2f} shows mean-reversion tendency and "
                        f"OU z-score {z_val:+.2f} indicates price is overstretched. "
                        f"Double fakeout risk — this regime actively pulls price back to equilibrium.",
                "sentiment": "warning",
            })
        elif h_val < 0.45:
            insights.append({
                "type": "momentum",
                "icon": "swap_vert",
                "title": "Mean-Reverting Regime",
                "text": f"Hurst exponent {h_val:.2f} indicates anti-persistent price action. "
                        f"OU z-score {z_val:+.2f}. Breakouts in mean-reverting regimes "
                        f"have lower follow-through probability.",
                "sentiment": "warning" if position in ("ABOVE_PDH", "BELOW_PDL") else "neutral",
            })
        elif h_val > 0.55:
            insights.append({
                "type": "momentum",
                "icon": "trending_up",
                "title": "Trending Regime",
                "text": f"Hurst exponent {h_val:.2f} shows persistent trending behavior. "
                        f"OU z-score {z_val:+.2f}. Trending regimes favor breakout "
                        f"continuation — moves tend to extend further than expected.",
                "sentiment": "bullish" if position in ("ABOVE_PDH", "AT_PDH") else "neutral",
            })
        else:
            insights.append({
                "type": "momentum",
                "icon": "remove",
                "title": "Random Walk — No Edge",
                "text": f"Hurst {h_val:.2f} (near 0.50) with z-score {z_val:+.2f}. "
                        f"No clear trending or mean-reverting character. "
                        f"Breakout quality depends entirely on other factors.",
                "sentiment": "neutral",
            })
    elif h_val is not None:
        regime = "trending" if h_val > 0.55 else "mean-reverting" if h_val < 0.45 else "random walk"
        insights.append({
            "type": "momentum",
            "icon": "trending_up" if h_val > 0.55 else "swap_vert" if h_val < 0.45 else "remove",
            "title": f"{'Trending' if h_val > 0.55 else 'Mean-Reverting' if h_val < 0.45 else 'Random Walk'} Regime",
            "text": f"Hurst exponent {h_val:.2f} indicates {regime} behavior. "
                    f"OU data unavailable (insufficient history). "
                    f"{'Breakouts tend to follow through.' if h_val > 0.55 else 'Breakouts tend to fail.' if h_val < 0.45 else 'No directional edge from regime.'}",
            "sentiment": "bullish" if h_val > 0.55 else "warning" if h_val < 0.45 else "neutral",
        })
    else:
        insights.append({
            "type": "momentum",
            "icon": "remove",
            "title": "Regime Data Unavailable",
            "text": "Insufficient price history for Hurst/OU analysis. "
                    "Regime character unknown — rely on other factors for conviction.",
            "sentiment": "neutral",
        })

    # ── 5. Volume Conviction ─────────────────────────────────
    vol_f = _factor("Volume at Approach")
    vol_ratio = vol_f["value"] if vol_f and vol_f["value"] is not None else None

    if vol_ratio is not None:
        if vol_ratio > 2.0:
            insights.append({
                "type": "volume",
                "icon": "bar_chart",
                "title": "Volume Surge — Strong Conviction",
                "text": f"Recent volume is {vol_ratio:.1f}x the session average — "
                        f"significant participation spike. Institutional activity is elevated. "
                        f"This confirms real interest behind the current price move.",
                "sentiment": "bullish",
            })
        elif vol_ratio > 1.5:
            insights.append({
                "type": "volume",
                "icon": "bar_chart",
                "title": "Elevated Volume",
                "text": f"Volume at {vol_ratio:.1f}x session average — above normal but "
                        f"not exceptional. Moderate confirmation of the move.",
                "sentiment": "neutral",
            })
        elif vol_ratio > 0.8:
            insights.append({
                "type": "volume",
                "icon": "bar_chart",
                "title": "Normal Volume",
                "text": f"Volume at {vol_ratio:.1f}x session average — no unusual activity. "
                        f"The move is not volume-confirmed, but not volume-rejected either.",
                "sentiment": "neutral",
            })
        else:
            insights.append({
                "type": "volume",
                "icon": "bar_chart",
                "title": "Thin Volume — Weak Conviction",
                "text": f"Volume at only {vol_ratio:.1f}x session average — well below normal. "
                        f"This move lacks participation. Thin-volume breakouts are prime "
                        f"candidates for fakeouts and sharp reversals.",
                "sentiment": "warning",
            })
    else:
        insights.append({
            "type": "volume",
            "icon": "bar_chart",
            "title": "No Volume Data",
            "text": "Intraday volume data unavailable. Cannot assess conviction behind the move.",
            "sentiment": "neutral",
        })

    # ── 6. Fakeout Risk Summary ──────────────────────────────
    triggered_names = [c["check"] for c in fakeout["checklist"] if c["triggered"]]

    if triggered_count == 0:
        insights.append({
            "type": "fakeout_summary",
            "icon": "shield",
            "title": "Clean Slate — No Fakeout Flags",
            "text": f"Zero fakeout warning flags triggered (0/{total_checks}). "
                    f"All systems clear for a genuine breakout if score supports it.",
            "sentiment": "bullish",
        })
    elif triggered_count <= 2:
        insights.append({
            "type": "fakeout_summary",
            "icon": "shield",
            "title": "Low Fakeout Risk",
            "text": f"Only {triggered_count}/{total_checks} fakeout flags active: "
                    f"{', '.join(triggered_names)}. Risk is manageable — "
                    f"these alone are not enough to invalidate a breakout.",
            "sentiment": "neutral",
        })
    elif triggered_count <= 4:
        insights.append({
            "type": "fakeout_summary",
            "icon": "error_outline",
            "title": "Elevated Fakeout Risk",
            "text": f"Multiple warning flags active ({triggered_count}/{total_checks}): "
                    f"{', '.join(triggered_names)}. Exercise caution — "
                    f"the probability of this move reversing is meaningfully elevated.",
            "sentiment": "warning",
        })
    else:
        insights.append({
            "type": "fakeout_summary",
            "icon": "dangerous",
            "title": "Extreme Fakeout Risk",
            "text": f"Critical warning: {triggered_count}/{total_checks} fakeout flags triggered: "
                    f"{', '.join(triggered_names)}. "
                    f"This move is highly suspect. Strong expectation of reversal.",
            "sentiment": "warning",
        })

    # ── 7. Action Recommendation ─────────────────────────────
    trade_dir = trade["direction"]

    if trade_dir == "LONG_BREAK":
        insights.append({
            "type": "action",
            "icon": "north_east",
            "title": "Action: Long Breakout",
            "text": f"Consider long entry above PDH (\u20b9{trade.get('entry', pdh):.2f}) "
                    f"with stop at \u20b9{trade.get('stop_loss', pdh - 0.5 * atr):.2f} "
                    f"and target \u20b9{trade.get('target_1', pdh + atr):.2f}. "
                    f"R:R = {trade.get('reward_risk_ratio', 0):.1f}x. "
                    f"Score {score:.0f} and position support this setup.",
            "sentiment": "bullish",
        })
    elif trade_dir == "SHORT_BREAK":
        insights.append({
            "type": "action",
            "icon": "south_east",
            "title": "Action: Short Breakdown",
            "text": f"Consider short entry below PDL (\u20b9{trade.get('entry', pdl):.2f}) "
                    f"with stop at \u20b9{trade.get('stop_loss', pdl + 0.5 * atr):.2f} "
                    f"and target \u20b9{trade.get('target_1', pdl - atr):.2f}. "
                    f"R:R = {trade.get('reward_risk_ratio', 0):.1f}x. "
                    f"Score {score:.0f} and position support this setup.",
            "sentiment": "bearish",
        })
    elif trade_dir == "FADE_SHORT":
        insights.append({
            "type": "action",
            "icon": "south_west",
            "title": "Action: Fade the Fakeout (Short)",
            "text": f"Price above PDH is likely a trap. Consider fading short at "
                    f"\u20b9{trade.get('entry', ltp):.2f} with stop \u20b9{trade.get('stop_loss', ltp + 0.5 * atr):.2f}. "
                    f"Target box midpoint \u20b9{box['box_midpoint']:.2f} or PDL \u20b9{pdl:.2f}. "
                    f"Score {score:.0f} signals insufficient breakout quality.",
            "sentiment": "warning",
        })
    elif trade_dir == "FADE_LONG":
        insights.append({
            "type": "action",
            "icon": "north_west",
            "title": "Action: Fade the Fakedown (Long)",
            "text": f"Price below PDL is likely a trap. Consider fading long at "
                    f"\u20b9{trade.get('entry', ltp):.2f} with stop \u20b9{trade.get('stop_loss', ltp - 0.5 * atr):.2f}. "
                    f"Target box midpoint \u20b9{box['box_midpoint']:.2f} or PDH \u20b9{pdh:.2f}. "
                    f"Score {score:.0f} signals insufficient breakdown quality.",
            "sentiment": "warning",
        })
    elif position == "INSIDE_BOX":
        insights.append({
            "type": "action",
            "icon": "do_not_disturb",
            "title": "Action: Wait",
            "text": f"No actionable setup. Price is range-bound between \u20b9{pdl:.2f} and "
                    f"\u20b9{pdh:.2f}. Wait for a decisive break above PDH or below PDL "
                    f"with score confirmation before committing capital.",
            "sentiment": "neutral",
        })
    else:
        insights.append({
            "type": "action",
            "icon": "hourglass_top",
            "title": "Action: Monitor",
            "text": f"Signal quality insufficient for a trade (score {score:.0f}, "
                    f"position {position.replace('_', ' ')}). Monitor for score convergence "
                    f"above 65 or below 35 before taking action.",
            "sentiment": "neutral",
        })

    return insights


# ── Main Assessment Orchestrator ─────────────────────────────────

def assess(
    daily_ohlcv: list[dict],
    ltp: float,
    intraday_ohlcv: list[dict] | None = None,
    is_fno: bool = False,
    ou_signal: dict | None = None,
    hurst_value: float | None = None,
    vrp_data: dict | None = None,
    markov_forecast: dict | None = None,
    gex_profile: dict | None = None,
    options_signal: dict | None = None,
) -> dict[str, Any]:
    """Full box breakout assessment.

    Orchestrates: box levels → position → 8 factors → score →
    trade setup → fakeout checklist.

    Args:
        daily_ohlcv: Daily bar dicts (>= 12 bars).
        ltp: Live last traded price.
        intraday_ohlcv: Optional 5-min candle dicts.
        is_fno: Whether stock is F&O eligible.
        ou_signal: Output from ou_engine.generate_signal().
        hurst_value: Hurst exponent float.
        vrp_data: VRP engine output dict.
        markov_forecast: Markov forecast dict.
        gex_profile: GEX engine output dict (F&O only).
        options_signal: Options signal dict (F&O only).

    Returns complete assessment dict.
    """
    # 1. Box levels
    box = compute_box_levels(daily_ohlcv, ltp, intraday_ohlcv)

    # 2. Position classification
    pos_info = classify_position(ltp, box["pdh"], box["pdl"], box["box_range"])
    position = pos_info["position"]

    # 3. Extract values from engine outputs
    z_score = None
    if ou_signal and ou_signal.get("ou_params", {}).get("is_mean_reverting"):
        z_score = ou_signal["ou_params"].get("z_score")

    vol_ratio = None
    intraday_volumes = None
    if intraday_ohlcv and len(intraday_ohlcv) > 0:
        intraday_volumes = [b.get("volume", 0) for b in intraday_ohlcv]
        session_avg = float(np.mean(intraday_volumes)) if intraday_volumes else 0
        if session_avg > 0 and len(intraday_volumes) >= 5:
            vol_ratio = float(np.mean(intraday_volumes[-5:])) / session_avg

    # 4. Select weight table
    weights = FNO_WEIGHTS if is_fno else NON_FNO_WEIGHTS

    # 5. Score all factors
    factors = []

    factors.append(_score_adr_exhaustion(
        box["adr_consumed"], weights["adr_exhaustion"]))

    if is_fno:
        factors.append(_score_gex_regime(
            gex_profile, ltp, box["pdh"], box["pdl"], box["box_range"],
            weights.get("gex_regime", 0)))

    factors.append(_score_ou_zscore(z_score, weights["ou_zscore"]))
    factors.append(_score_hurst(hurst_value, weights["hurst"]))
    factors.append(_score_volume(intraday_volumes, weights["volume_approach"]))

    if is_fno:
        factors.append(_score_options_signal(
            options_signal, position, weights.get("options_signal", 0)))

    factors.append(_score_vrp(vrp_data, weights["vrp_regime"]))
    factors.append(_score_markov(markov_forecast, position, weights["markov_transition"]))

    # 6. Normalize score
    breakout_score, score_label = normalize_score(factors)

    # 7. ATR for trade setup
    atr = compute_atr(daily_ohlcv)

    # 8. Trade setup
    trade = generate_trade_setup(
        breakout_score, position, ltp,
        box["pdh"], box["pdl"], box["box_midpoint"], atr,
    )

    # 9. Fakeout checklist
    fakeout = compute_fakeout_checklist(
        box["adr_consumed"], gex_profile, ltp,
        z_score, hurst_value, vol_ratio, box["box_range"],
    )

    result = {
        "box": box,
        "position": pos_info,
        "breakout_score": breakout_score,
        "score_label": score_label,
        "factors": factors,
        "trade": trade,
        "fakeout": fakeout,
        "is_fno": is_fno,
        "atr": atr,
    }

    # 10. Generate actionable insights
    result["insights"] = generate_insights(result)

    return result
