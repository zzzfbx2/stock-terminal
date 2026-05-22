"""Hurst Exponent Engine — Rescaled Range (R/S) Analysis.

Quantifies whether a time series is trending (H > 0.5),
mean-reverting (H < 0.5), or a random walk (H ≈ 0.5).

Algorithm:
  1. Compute log-returns from price series
  2. For each lag in [10, max_lag]:
     - Split returns into non-overlapping chunks of size `lag`
     - For each chunk: R/S = (max(cumdev) - min(cumdev)) / std(chunk)
     - Average R/S across chunks for this lag
  3. OLS regression: log(R/S) = H * log(lag) + c
  4. H = slope, clipped to [0.01, 0.99]

Interpretation:
  H > 0.60  Strong trending (momentum strategies work)
  0.55-0.60 Mild trending
  0.45-0.55 Random walk (no exploitable pattern)
  0.40-0.45 Mild mean-reverting
  H < 0.40  Strong mean-reverting (reversal strategies work)
"""

import numpy as np


# ── Thresholds ───────────────────────────────────────────────────

HURST_STRONG_TRENDING = 0.60
HURST_MILD_TRENDING = 0.55
HURST_MILD_REVERTING = 0.45
HURST_STRONG_REVERTING = 0.40


def classify_hurst(h: float) -> dict:
    """Classify a Hurst exponent into regime label + description."""
    if h > HURST_STRONG_TRENDING:
        return {"regime": "STRONG_TRENDING", "description": "Momentum strategies work"}
    elif h > HURST_MILD_TRENDING:
        return {"regime": "MILD_TRENDING", "description": "Weak persistence"}
    elif h > HURST_MILD_REVERTING:
        return {"regime": "RANDOM_WALK", "description": "No exploitable pattern"}
    elif h > HURST_STRONG_REVERTING:
        return {"regime": "MILD_REVERTING", "description": "Weak anti-persistence"}
    else:
        return {"regime": "STRONG_REVERTING", "description": "Reversal strategies work"}


# ── Core Algorithm ───────────────────────────────────────────────

def hurst_exponent(prices: np.ndarray, max_lag: int = 40) -> float:
    """Compute the Hurst exponent via R/S analysis.

    Args:
        prices: Array of close prices (minimum 60 observations).
        max_lag: Maximum lag for R/S computation (default 40).

    Returns:
        H: Hurst exponent clipped to [0.01, 0.99].
             Returns 0.5 (random walk) if insufficient data.
    """
    n = len(prices)
    if n < 60:
        return 0.5

    log_returns = np.diff(np.log(prices))
    max_lag = min(max_lag, n // 4)
    lags = range(10, max_lag + 1)

    rs_values = []
    lag_values = []

    for lag in lags:
        n_chunks = len(log_returns) // lag
        if n_chunks < 1:
            continue

        rs_chunk = []
        for i in range(n_chunks):
            chunk = log_returns[i * lag : (i + 1) * lag]
            mean_chunk = np.mean(chunk)
            deviations = np.cumsum(chunk - mean_chunk)
            R = np.max(deviations) - np.min(deviations)
            S = np.std(chunk, ddof=1)
            if S > 1e-10:
                rs_chunk.append(R / S)

        if rs_chunk:
            rs_values.append(np.mean(rs_chunk))
            lag_values.append(lag)

    if len(rs_values) < 3:
        return 0.5

    # OLS regression: log(R/S) = H * log(lag) + c
    coeffs = np.polyfit(np.log(lag_values), np.log(rs_values), 1)
    H = float(np.clip(coeffs[0], 0.01, 0.99))

    return round(H, 4)


def hurst_full(prices: np.ndarray, max_lag: int = 40) -> dict:
    """Compute Hurst exponent with full classification output.

    Returns dict with: hurst, regime, description, n_observations.
    """
    H = hurst_exponent(prices, max_lag)
    classification = classify_hurst(H)

    return {
        "hurst": H,
        **classification,
        "n_observations": len(prices),
    }
