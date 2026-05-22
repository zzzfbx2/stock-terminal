"""Rainbow Regression for trend signal generation.

Uses power-law log-regression with 10 sigma-based bands for scoring.

Math:
    ln(price) = slope × ln(index) + intercept   (Power Law)
    Bands: center ± offset × (σ × width / 5)
    offsets = [-5, -4, -3, -2, -1, 0, +1, +2, +3, +4]

Score: 0 (deepest undervalue) → 100 (max bubble)

Composite compatibility:
    compat_score = -(regression_score - 50) × 2
    Maps:  0 → +100 (STRONG BUY)
          25 → +50  (BUY)
          50 →   0  (NEUTRAL)
          75 → -50  (SELL)
         100 → -100 (STRONG SELL)
"""

import numpy as np
from scipy import stats

from signals.models import SignalResult, SignalType, score_to_signal

# ── Constants ─────────────────────────────────────────────────────

DEFAULT_LOOKBACK = 300          # ~1.2 years of daily bars
DEFAULT_BAND_WIDTH = 2.0        # sigma multiplier
DEFAULT_MODEL = "power_law"     # "power_law" or "exponential"
BUY_THRESHOLD = 25.0            # regression score ≤ this = BUY zone
SELL_THRESHOLD = 75.0           # regression score ≥ this = SELL zone

BAND_OFFSETS = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4]

ZONE_LABELS = [
    "Dead Zone", "Fire Sale", "BUY!", "Accumulate", "Still Cheap",
    "Fair Value", "HODL", "Bubble?", "FOMO", "MAX BUBBLE",
]
ZONE_COLORS = [
    "#9C27B0", "#673AB7", "#2196F3", "#009688", "#4CAF50",
    "#8BC34A", "#FFEB3B", "#FF9800", "#FF5722", "#F44336",
]


# ── Core regression engine ────────────────────────────────────────

def _run_regression(
    closes: np.ndarray,
    lookback: int = DEFAULT_LOOKBACK,
    band_width: float = DEFAULT_BAND_WIDTH,
    model: str = DEFAULT_MODEL,
) -> dict | None:
    """Run log-regression on close prices.

    Returns dict with regression stats and per-bar metrics,
    or None if insufficient data (< 50 bars).
    """
    n = len(closes)
    if n < 50:
        return None

    eff = min(lookback, n)
    window = closes[-eff:]

    # Sequential index 1..eff
    seq = np.arange(1, eff + 1, dtype=float)
    X = np.log(seq) if model == "power_law" else seq
    Y = np.log(np.maximum(window, 1e-10))

    # OLS regression
    slope, intercept, r_val, _, _ = stats.linregress(X, Y)
    r_sq = r_val ** 2

    # Residual sigma
    predicted = slope * X + intercept
    sigma = float(np.std(Y - predicted, ddof=2))
    band_step = sigma * band_width / 5.0

    # ── Compute per-bar: center, bands, score ────────────────
    centers = np.exp(predicted)                  # center regression line
    log_bands = np.zeros((10, eff))
    band_prices = np.zeros((10, eff))

    for bi, off in enumerate(BAND_OFFSETS):
        log_bands[bi] = predicted + off * band_step
        band_prices[bi] = np.exp(log_bands[bi])

    # Score per bar: position within band_0 (lowest) to band_9 (highest)
    log_lo = log_bands[0]   # band_0 (offset=-5)
    log_hi = log_bands[9]   # band_9 (offset=+4)
    denom = log_hi - log_lo
    denom = np.where(denom == 0, 1, denom)
    scores = (Y - log_lo) / denom * 100.0
    scores = np.clip(scores, 0.0, 100.0)

    return {
        "slope": float(slope),
        "intercept": float(intercept),
        "r_squared": float(r_sq),
        "sigma": sigma,
        "band_step": band_step,
        "centers": centers,           # shape (eff,)
        "band_prices": band_prices,   # shape (10, eff)
        "scores": scores,             # shape (eff,) — 0 to 100
        "eff": eff,
    }


# ── Public API — backwards-compatible ────────────────────────────

def compute_rainbow_bands(
    closes: list[float],
    lookback: int = DEFAULT_LOOKBACK,
) -> dict:
    """Compute 10-level rainbow regression bands.

    Backward-compatible wrapper around _run_regression().
    Returns dict with band arrays and metadata.
    """
    prices = np.array(closes, dtype=float)
    reg = _run_regression(prices, lookback)
    if reg is None:
        return {"bands": [], "error": "insufficient data"}

    return {
        "bands": [reg["band_prices"][i] for i in range(10)],
        "centers": reg["centers"],
        "scores": reg["scores"],
        "r_squared": reg["r_squared"],
        "sigma": reg["sigma"],
    }


def compute_rainbow_oscillator(
    closes: list[float],
    lookback: int = DEFAULT_LOOKBACK,
    band_width: float = DEFAULT_BAND_WIDTH,
    model: str = DEFAULT_MODEL,
) -> SignalResult:
    """Generate Rainbow Regression signal.

    Uses power-law log-regression with sigma-based bands.
    The regression score (0-100) is converted to [-100, +100] for
    compatibility with the composite signal system.

    Args:
        closes: Historical closing prices (newest last), minimum 50 data points.
        lookback: Regression window length (default 300 bars).
        band_width: Sigma multiplier for band spacing (default 2.0).
        model: "power_law" or "exponential".
    """
    if len(closes) < 50:
        return SignalResult(
            name="Rainbow",
            score=0,
            signal=SignalType.NEUTRAL,
            details={"error": "insufficient data"},
        )

    prices = np.array(closes, dtype=float)
    reg = _run_regression(prices, lookback, band_width, model)
    if reg is None:
        return SignalResult(
            name="Rainbow",
            score=0,
            signal=SignalType.NEUTRAL,
            details={"error": "regression failed"},
        )

    scores = reg["scores"]
    centers = reg["centers"]
    band_prices = reg["band_prices"]
    eff = reg["eff"]

    # ── Current bar metrics ──────────────────────────────────
    curr_regression_score = float(scores[-1])
    zone_idx = min(int(curr_regression_score / 10), 9)
    zone = ZONE_LABELS[zone_idx]
    zone_color = ZONE_COLORS[zone_idx]

    # Signal label (BUY/SELL/HOLD)
    if curr_regression_score <= BUY_THRESHOLD:
        signal_label = "BUY"
        strength = round(
            (BUY_THRESHOLD - curr_regression_score) / BUY_THRESHOLD * 100, 1,
        )
    elif curr_regression_score >= SELL_THRESHOLD:
        signal_label = "SELL"
        strength = round(
            (curr_regression_score - SELL_THRESHOLD) / (100 - SELL_THRESHOLD) * 100, 1,
        )
    else:
        signal_label = "HOLD"
        strength = 0.0

    # ── Convert regression score (0-100) → composite score (-100 to +100)
    #    Low regression score = undervalued = bullish = positive composite
    #    High regression score = overvalued = bearish = negative composite
    compat_score = -(curr_regression_score - 50) * 2.0
    compat_score = max(-100.0, min(100.0, compat_score))

    # Crossover detection (score crossing thresholds)
    crossover_buy = False
    crossover_sell = False
    if eff >= 2:
        prev_score = float(scores[-2])
        if curr_regression_score <= BUY_THRESHOLD and prev_score > BUY_THRESHOLD:
            crossover_buy = True
        if curr_regression_score >= SELL_THRESHOLD and prev_score < SELL_THRESHOLD:
            crossover_sell = True

    # Swing trade levels
    current_price = float(prices[-1])
    center_price = round(float(centers[-1]), 2)
    entry_zone_top = round(float(band_prices[2, -1]), 2)   # top of BUY! zone
    stop_loss = round(float(band_prices[0, -1]), 2)         # below Dead Zone

    risk = max(current_price - stop_loss, 0.01)
    reward = max(center_price - current_price, 0.01)
    risk_reward = round(reward / risk, 2) if risk > 0 else 0.0

    # Current band values
    current_bands = [round(float(band_prices[bi, -1]), 2) for bi in range(10)]

    details = {
        "regression_score": round(curr_regression_score, 1),
        "zone": zone,
        "zone_color": zone_color,
        "signal_label": signal_label,
        "strength": strength,
        "crossover_buy": crossover_buy,
        "crossover_sell": crossover_sell,
        "center_price": center_price,
        "entry_zone_top": entry_zone_top,
        "stop_loss": stop_loss,
        "risk_reward": risk_reward,
        "r_squared": round(reg["r_squared"], 4),
        "slope": round(reg["slope"], 6),
        "intercept": round(reg["intercept"], 4),
        "sigma": round(reg["sigma"], 6),
        "rainbow_bands_current": current_bands,
    }

    return SignalResult(
        name="Rainbow",
        score=compat_score,
        signal=score_to_signal(compat_score),
        details=details,
    )
