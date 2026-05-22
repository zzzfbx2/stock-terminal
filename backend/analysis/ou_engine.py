"""Ornstein-Uhlenbeck Process Engine.

Models mean reversion in log-price space:
    dX_t = theta * (mu - X_t) * dt + sigma * dW_t

Provides:
  - OLS parameter estimation (theta, mu, sigma_ou, sigma_eq, half_life)
  - ADF validation for stationarity
  - Quality scoring (0-1) combining ADF, R², t-stat, half-life
  - Z-score computation and forecasting
  - Signal generation (LONG/SHORT/NEUTRAL with conviction)

Minimum data requirement: 252 daily bars (1 year).
"""

import math
from typing import Any

import numpy as np
from scipy import stats


# ── Parameter Estimation ─────────────────────────────────────────

def estimate_ou_parameters(closes: np.ndarray, dt: float = 1.0) -> dict[str, Any]:
    """Estimate OU parameters from daily close prices via OLS.

    Regresses dx on lagged log-price:
        dx[t] = a + b * X[t-1] + epsilon
    where X = log(price).

    If b >= 0, the series is NOT mean-reverting.

    Args:
        closes: Array of close prices (>= 252 observations).
        dt: Time step (1.0 for daily).

    Returns dict with:
        theta, mu, sigma_ou, sigma_eq, half_life, is_mean_reverting,
        slope_b, intercept_a, p_value, r_squared, t_statistic,
        current_log_price, z_score.
    """
    n = len(closes)
    if n < 252:
        return {
            "is_mean_reverting": False,
            "error": f"Insufficient data: need >= 252 bars, got {n}",
        }

    series = np.log(closes)
    dx = np.diff(series)
    x_lag = series[:-1]

    # OLS regression: dx = a + b * x_lag
    slope_result = stats.linregress(x_lag, dx)
    b = slope_result.slope
    a = slope_result.intercept
    r_squared = slope_result.rvalue ** 2
    p_value = slope_result.pvalue
    t_stat = slope_result.slope / slope_result.stderr if slope_result.stderr > 1e-15 else 0.0

    if b >= 0:
        return {
            "is_mean_reverting": False,
            "slope_b": round(float(b), 6),
            "intercept_a": round(float(a), 6),
            "p_value": round(float(p_value), 6),
            "r_squared": round(float(r_squared), 6),
            "t_statistic": round(float(t_stat), 4),
            "current_log_price": round(float(series[-1]), 6),
        }

    # OU parameters
    theta = -b / dt
    mu = -a / b  # equilibrium in log-space

    # Residual volatility
    residuals = dx - (a + b * x_lag)
    eps_std = float(np.std(residuals, ddof=2))

    # OU process volatility
    denom = 1.0 - math.exp(2.0 * b * dt)
    if denom > 1e-10:
        sigma_ou = eps_std * math.sqrt(-2.0 * b / denom)
    else:
        sigma_ou = eps_std * math.sqrt(252)  # fallback

    # Half-life
    half_life = math.log(2) / theta if theta > 1e-10 else 999.0

    # Equilibrium standard deviation
    sigma_eq = sigma_ou / math.sqrt(2.0 * theta) if theta > 1e-10 else float("inf")

    # Z-score: how far current price is from equilibrium
    current_log = float(series[-1])
    z_score = (current_log - mu) / sigma_eq if sigma_eq > 1e-10 and sigma_eq != float("inf") else 0.0

    return {
        "is_mean_reverting": True,
        "theta": round(float(theta), 6),
        "mu": round(float(mu), 6),
        "mu_price": round(float(math.exp(mu)), 2),
        "sigma_ou": round(float(sigma_ou), 6),
        "sigma_eq": round(float(sigma_eq), 6),
        "half_life": round(float(half_life), 1),
        "slope_b": round(float(b), 6),
        "intercept_a": round(float(a), 6),
        "p_value": round(float(p_value), 6),
        "r_squared": round(float(r_squared), 6),
        "t_statistic": round(float(t_stat), 4),
        "current_log_price": round(float(current_log), 6),
        "current_price": round(float(closes[-1]), 2),
        "z_score": round(float(z_score), 4),
    }


# ── ADF Validation ───────────────────────────────────────────────

def adf_test(closes: np.ndarray) -> dict[str, Any]:
    """Run Augmented Dickey-Fuller test on log-price series.

    ADF tests H0: unit root exists (non-stationary).
    p < 0.05 → reject H0 → series IS stationary → mean-reverting.
    """
    try:
        from statsmodels.tsa.stattools import adfuller
    except ImportError:
        return {
            "adf_available": False,
            "error": "statsmodels not installed",
        }

    series = np.log(closes)
    max_lags = int(math.sqrt(len(series)))

    try:
        adf_stat, adf_p, used_lags, nobs, crit_values, icbest = adfuller(
            series, maxlag=max_lags, regression="c", autolag="AIC"
        )
    except Exception as e:
        return {"adf_available": False, "error": str(e)}

    return {
        "adf_available": True,
        "adf_statistic": round(float(adf_stat), 4),
        "adf_p_value": round(float(adf_p), 6),
        "adf_pass": adf_p < 0.05,
        "used_lags": int(used_lags),
        "n_observations": int(nobs),
        "critical_values": {k: round(v, 4) for k, v in crit_values.items()},
    }


# ── Quality Score ────────────────────────────────────────────────

def compute_quality_score(ou_params: dict, adf_result: dict) -> float:
    """Score the quality of the OU fit (0 to 1).

    Components:
      ADF significance  (40%): p<0.01→0.40, p<0.05→0.30, p<0.10→0.15
      R-squared         (20%): min(R² * 4, 0.20)
      |b t-statistic|   (20%): >3.0→0.20, >2.0→0.15, >1.5→0.08
      Half-life         (20%): 5-120 days→0.20, 3-200 days→0.10
    """
    if not ou_params.get("is_mean_reverting"):
        return 0.0

    quality = 0.0

    # ADF significance (40%)
    if adf_result.get("adf_available"):
        p = adf_result["adf_p_value"]
        if p < 0.01:
            quality += 0.40
        elif p < 0.05:
            quality += 0.30
        elif p < 0.10:
            quality += 0.15

    # R-squared (20%)
    r2 = ou_params.get("r_squared", 0)
    quality += min(r2 * 4, 0.20)

    # |t-statistic| (20%)
    t_abs = abs(ou_params.get("t_statistic", 0))
    if t_abs > 3.0:
        quality += 0.20
    elif t_abs > 2.0:
        quality += 0.15
    elif t_abs > 1.5:
        quality += 0.08

    # Half-life (20%)
    hl = ou_params.get("half_life", 999)
    if 5 <= hl <= 120:
        quality += 0.20
    elif 3 <= hl <= 200:
        quality += 0.10

    return round(quality, 3)


# ── Z-Score Interpretation ───────────────────────────────────────

def interpret_zscore(z: float) -> dict:
    """Interpret OU z-score magnitude."""
    az = abs(z)
    if az < 0.5:
        return {"level": "NEAR_EQUILIBRIUM", "description": "Near fair value"}
    elif az < 1.0:
        return {"level": "MILD_EXTENSION", "description": "Mild extension"}
    elif az < 1.5:
        return {"level": "MODERATE_EXTENSION", "description": "Moderate extension"}
    elif az < 2.0:
        return {"level": "STRETCHED", "description": "Mean reversion likely"}
    else:
        return {"level": "SEVERELY_STRETCHED", "description": "Strong reversion force"}


# ── Forecasting ──────────────────────────────────────────────────

def forecast_ou(
    ou_params: dict,
    horizons: list[int] | None = None,
) -> list[dict]:
    """Forecast expected price and variance at future horizons.

    E[X_h] = mu + (X_0 - mu) * exp(-theta * h)
    Var[X_h] = (sigma_ou^2 / (2*theta)) * (1 - exp(-2*theta*h))

    Args:
        ou_params: Output from estimate_ou_parameters().
        horizons: List of forward days (default [5, 10, 21, 42, 63]).

    Returns list of forecast dicts.
    """
    if not ou_params.get("is_mean_reverting"):
        return []

    if horizons is None:
        horizons = [5, 10, 21, 42, 63]

    theta = ou_params["theta"]
    mu = ou_params["mu"]
    sigma_ou = ou_params["sigma_ou"]
    x0 = ou_params["current_log_price"]

    forecasts = []
    for h in horizons:
        decay = math.exp(-theta * h)
        expected_log = mu + (x0 - mu) * decay

        var_log = (sigma_ou ** 2 / (2 * theta)) * (1 - math.exp(-2 * theta * h))
        std_log = math.sqrt(max(var_log, 0))

        expected_price = math.exp(expected_log)
        price_upper = math.exp(expected_log + 1.96 * std_log)
        price_lower = math.exp(expected_log - 1.96 * std_log)

        forecasts.append({
            "horizon_days": h,
            "expected_log_price": round(expected_log, 6),
            "expected_price": round(expected_price, 2),
            "std_log": round(std_log, 6),
            "price_upper_95": round(price_upper, 2),
            "price_lower_95": round(price_lower, 2),
            "decay_factor": round(decay, 4),
        })

    return forecasts


# ── Signal Generation ────────────────────────────────────────────

def generate_signal(closes: np.ndarray) -> dict[str, Any]:
    """Full OU signal pipeline: estimate → ADF → quality → z-score → signal.

    Returns complete signal dict for API consumption.
    """
    ou_params = estimate_ou_parameters(closes)

    # ADF test (optional dependency)
    adf_result = adf_test(closes) if len(closes) >= 252 else {"adf_available": False}

    quality = compute_quality_score(ou_params, adf_result)

    # Signal logic
    direction = "NEUTRAL"
    conviction = "none"

    if ou_params.get("is_mean_reverting") and adf_result.get("adf_pass", False):
        z = ou_params.get("z_score", 0)
        az = abs(z)

        if az > 1.5:
            direction = "LONG" if z < 0 else "SHORT"
            conviction = "strong" if az > 2.0 else "moderate"
        elif az > 0.5:
            direction = "NEUTRAL"
            conviction = "weak"
        else:
            direction = "NEUTRAL"
            conviction = "none"

    z_interp = interpret_zscore(ou_params.get("z_score", 0))
    forecasts = forecast_ou(ou_params)

    return {
        "ou_params": ou_params,
        "adf": adf_result,
        "quality_score": quality,
        "z_interpretation": z_interp,
        "forecasts": forecasts,
        "signal": {
            "direction": direction,
            "conviction": conviction,
        },
    }
