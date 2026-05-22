"""Regime-Aware Monte Carlo Simulation Engine.

Instead of one-size-fits-all GBM, this classifies the stock's current
regime using three independent indicators and uses the appropriate
simulation kernel:

  1. MEAN_REVERTING → OU Euler-Maruyama kernel
  2. TRENDING       → GBM with time-decaying drift
  3. RANDOM_WALK    → Standard GBM with Cornish-Fisher fat tails

Regime classification:
  - Hurst exponent (R/S analysis)
  - OU slope (mean-reversion test)
  - Trend t-statistic (63-day window)

Also includes jump-diffusion (Merton) as an alternative non-regime model.

Volatility priority: ATM IV → GARCH(1,1) → Realized vol.
"""

import math
from datetime import datetime, timedelta
from typing import Any

import numpy as np
from scipy import stats

from analysis.hurst import hurst_exponent
from analysis.ou_engine import estimate_ou_parameters


# ── Cornish-Fisher Expansion ─────────────────────────────────────

def cornish_fisher(z: np.ndarray, skew: float, excess_kurt: float) -> np.ndarray:
    """Adjust standard normal draws for skewness and kurtosis.

    z_adj = z + (z²-1)*skew/6 + (z³-3z)*kurt/24 - (2z³-5z)*skew²/36

    Clips skewness to [-2, 2] and excess kurtosis to [-2, 8] to
    avoid pathological draws.
    """
    s = np.clip(skew, -2.0, 2.0)
    k = np.clip(excess_kurt, -2.0, 8.0)

    z2 = z * z
    z3 = z2 * z

    return (
        z
        + (z2 - 1) * s / 6.0
        + (z3 - 3 * z) * k / 24.0
        - (2 * z3 - 5 * z) * s * s / 36.0
    )


# ── Regime Classification ────────────────────────────────────────

def classify_regime(
    prices: np.ndarray,
    log_returns: np.ndarray,
) -> dict[str, Any]:
    """Classify stock regime using three independent indicators.

    1. Hurst exponent via R/S analysis
    2. Quick OU estimation: slope b and p-value from OLS on log-prices
    3. Trend t-statistic over 63-day window

    Classification rules (AND logic):
      MEAN_REVERTING: hurst < 0.45 AND slope < 0 AND p_value < 0.10
      TRENDING:       hurst > 0.55 AND |trend_tstat| > 1.5
      RANDOM_WALK:    everything else
    """
    # 1. Hurst exponent
    H = hurst_exponent(prices)

    # 2. Quick OU estimation on log-prices
    log_prices = np.log(prices)
    dx = np.diff(log_prices)
    x_lag = log_prices[:-1]

    ou_result = stats.linregress(x_lag, dx)
    ou_slope = ou_result.slope
    ou_intercept = ou_result.intercept
    ou_pvalue = ou_result.pvalue

    ou_params = {}
    if ou_slope < 0:
        theta = -ou_slope
        mu = -ou_intercept / ou_slope
        residuals = dx - (ou_intercept + ou_slope * x_lag)
        eps_std = float(np.std(residuals, ddof=2))
        denom = 1.0 - math.exp(2.0 * ou_slope)
        if denom > 1e-10:
            sigma_ou = eps_std * math.sqrt(-2.0 * ou_slope / denom)
        else:
            sigma_ou = eps_std * math.sqrt(252)
        half_life = math.log(2) / theta if theta > 1e-10 else 999.0

        ou_params = {
            "theta": round(float(theta), 6),
            "mu": round(float(mu), 6),
            "mu_price": round(float(math.exp(mu)), 2),
            "sigma_ou": round(float(sigma_ou), 6),
            "half_life": round(float(half_life), 1),
        }

    # 3. Trend analysis (63-day window)
    window = min(63, len(log_returns))
    recent = log_returns[-window:]
    t_idx = np.arange(window, dtype=float)
    trend_result = stats.linregress(t_idx, recent)
    trend_tstat = trend_result.slope / trend_result.stderr if trend_result.stderr > 1e-15 else 0.0
    trend_direction = "UP" if trend_result.slope > 0 else "DOWN"

    # 4. Classification
    if H < 0.45 and ou_slope < 0 and ou_pvalue < 0.10:
        regime = "MEAN_REVERTING"
    elif H > 0.55 and abs(trend_tstat) > 1.5:
        regime = "TRENDING"
    else:
        regime = "RANDOM_WALK"

    return {
        "regime": regime,
        "hurst": H,
        "ou_slope": round(float(ou_slope), 6),
        "ou_pvalue": round(float(ou_pvalue), 6),
        "ou_params": ou_params,
        "trend_tstat": round(float(trend_tstat), 4),
        "trend_direction": trend_direction,
        "trend_slope": round(float(trend_result.slope), 8),
    }


# ── Volatility Estimation ────────────────────────────────────────

def estimate_volatility(
    log_returns: np.ndarray,
    atm_iv: float | None = None,
) -> dict[str, Any]:
    """Estimate annualized volatility with priority chain.

    Priority:
      1. ATM Implied Volatility (if 0.05 < IV < 2.0)
      2. Simple GARCH(1,1): alpha=0.08, beta=0.88
      3. Realized volatility: std(returns[-252:]) * sqrt(252)
    """
    # 1. ATM IV
    if atm_iv is not None and 0.05 < atm_iv < 2.0:
        return {
            "volatility": round(atm_iv, 6),
            "source": "implied_volatility",
            "atm_iv": round(atm_iv, 6),
        }

    # 2. Simple GARCH(1,1)
    try:
        garch_vol = _garch11_volatility(log_returns)
        if 0.05 <= garch_vol <= 2.0:
            return {
                "volatility": round(garch_vol, 6),
                "source": "garch",
                "garch_vol": round(garch_vol, 6),
            }
    except Exception:
        pass

    # 3. Realized volatility
    recent = log_returns[-252:] if len(log_returns) > 252 else log_returns
    realized = float(np.std(recent, ddof=1)) * math.sqrt(252)
    return {
        "volatility": round(realized, 6),
        "source": "realized",
        "realized_vol": round(realized, 6),
    }


def _garch11_volatility(log_returns: np.ndarray) -> float:
    """Simple GARCH(1,1) with fixed parameters.

    alpha=0.08, beta=0.88, omega = long_run_var * (1 - alpha - beta).
    h[t] = omega + alpha * r[t-1]^2 + beta * h[t-1]
    """
    alpha = 0.08
    beta = 0.88
    omega_frac = 1.0 - alpha - beta  # 0.04

    long_run_var = float(np.var(log_returns, ddof=1))
    omega = long_run_var * omega_frac

    h = long_run_var  # initialize h[0]
    for r in log_returns:
        h = omega + alpha * r * r + beta * h

    annualized = math.sqrt(h * 252)
    return annualized


# ── Simulation Kernels ───────────────────────────────────────────

def _simulate_gbm(
    log_s0: float,
    mu: float,
    vol: float,
    days: int,
    n_sims: int,
    Z: np.ndarray,
    skew: float,
    excess_kurt: float,
    dt: float = 1 / 252,
) -> np.ndarray:
    """Standard GBM kernel with Cornish-Fisher fat-tail adjustment.

    For each day t:
      z_adj = cornish_fisher(z, skew, excess_kurtosis)
      log_increment = (drift - 0.5*vol²)*dt + vol*sqrt(dt)*z_adj
    """
    sqrt_dt = math.sqrt(dt)
    Z_adj = cornish_fisher(Z, skew, excess_kurt)

    drift_term = (mu - 0.5 * vol ** 2) * dt
    log_increments = drift_term + vol * sqrt_dt * Z_adj

    log_paths = np.zeros((n_sims, days + 1))
    log_paths[:, 0] = log_s0
    log_paths[:, 1:] = log_s0 + np.cumsum(log_increments, axis=1)

    return log_paths


def _simulate_ou(
    log_s0: float,
    theta: float,
    mu: float,
    sigma_ou: float,
    days: int,
    n_sims: int,
    Z: np.ndarray,
    skew: float,
    excess_kurt: float,
    dt: float = 1 / 252,
) -> np.ndarray:
    """OU Euler-Maruyama kernel in log-price space.

    For each day t:
      dx = theta * (mu - x) * dt + sigma_ou * sqrt(dt) * z_adj
      x[t+1] = x[t] + dx
    """
    sqrt_dt = math.sqrt(dt)
    Z_adj = cornish_fisher(Z, skew, excess_kurt)

    log_paths = np.zeros((n_sims, days + 1))
    log_paths[:, 0] = log_s0

    for t in range(days):
        x = log_paths[:, t]
        dx = theta * (mu - x) * dt + sigma_ou * sqrt_dt * Z_adj[:, t]
        log_paths[:, t + 1] = x + dx

    return log_paths


def _simulate_trending(
    log_s0: float,
    mu_long: float,
    mu_recent: float,
    vol: float,
    days: int,
    n_sims: int,
    Z: np.ndarray,
    skew: float,
    excess_kurt: float,
    tau: float = 21.0,
    dt: float = 1 / 252,
) -> np.ndarray:
    """Trending GBM kernel with time-decaying drift.

    mu(t) = mu_long + (mu_recent - mu_long) * exp(-t/tau)
    tau = 21 trading days (drift half-life).
    """
    sqrt_dt = math.sqrt(dt)
    Z_adj = cornish_fisher(Z, skew, excess_kurt)

    log_paths = np.zeros((n_sims, days + 1))
    log_paths[:, 0] = log_s0

    for t in range(days):
        decay = math.exp(-t / tau)
        mu_t = mu_long + (mu_recent - mu_long) * decay
        drift_term = (mu_t - 0.5 * vol ** 2) * dt
        diffusion = vol * sqrt_dt * Z_adj[:, t]
        log_paths[:, t + 1] = log_paths[:, t] + drift_term + diffusion

    return log_paths


def _simulate_jump_diffusion(
    log_s0: float,
    mu: float,
    vol: float,
    days: int,
    n_sims: int,
    Z: np.ndarray,
    lambda_j: float,
    mu_j: float,
    sigma_j: float,
    rng: np.random.Generator,
    dt: float = 1 / 252,
) -> np.ndarray:
    """Merton jump-diffusion model.

    Calibration clips: lambda [0.01, 0.3], mu_j [-0.10, 0.10], sigma_j [0.005, 0.10].
    """
    sqrt_dt = math.sqrt(dt)
    lambda_j = np.clip(lambda_j, 0.01, 0.3)
    mu_j = np.clip(mu_j, -0.10, 0.10)
    sigma_j = np.clip(sigma_j, 0.005, 0.10)

    k = math.exp(mu_j + 0.5 * sigma_j ** 2) - 1  # compensator
    drift_term = (mu - 0.5 * vol ** 2 - lambda_j * k) * dt

    log_increments = drift_term + vol * sqrt_dt * Z

    # Jump component
    n_jumps = rng.poisson(lambda_j * dt, size=(n_sims, days))
    jump_sizes = np.zeros((n_sims, days))
    mask = n_jumps > 0
    if np.any(mask):
        counts = n_jumps[mask]
        jump_sizes[mask] = np.array([
            rng.normal(mu_j * nj, sigma_j * math.sqrt(max(nj, 1)))
            for nj in counts
        ])

    log_increments += jump_sizes

    log_paths = np.zeros((n_sims, days + 1))
    log_paths[:, 0] = log_s0
    log_paths[:, 1:] = log_s0 + np.cumsum(log_increments, axis=1)

    return log_paths


# ── Output Statistics ────────────────────────────────────────────

def _compute_cone(paths: np.ndarray) -> dict[str, list[float]]:
    """Percentile paths: P5, P25, P50, P75, P95."""
    result = {}
    for p in [5, 10, 25, 50, 75, 90, 95]:
        vals = np.percentile(paths, p, axis=0)
        result[f"p{p}"] = np.round(vals, 2).tolist()
    return result


def _compute_terminal_stats(paths: np.ndarray) -> dict[str, Any]:
    """Terminal price distribution: percentiles, mean, histogram."""
    s0 = float(paths[0, 0])
    terminal = paths[:, -1]
    returns = (terminal - s0) / s0

    result: dict[str, Any] = {
        "mean_price": round(float(np.mean(terminal)), 2),
        "median_price": round(float(np.median(terminal)), 2),
        "std_price": round(float(np.std(terminal)), 2),
        "mean_return_pct": round(float(np.mean(returns) * 100), 2),
        "median_return_pct": round(float(np.median(returns) * 100), 2),
        "skewness": round(float(stats.skew(terminal)), 3),
        "kurtosis": round(float(stats.kurtosis(terminal)), 3),
        "min_price": round(float(np.min(terminal)), 2),
        "max_price": round(float(np.max(terminal)), 2),
    }

    for p in [5, 10, 25, 50, 75, 90, 95]:
        result[f"p{p}"] = round(float(np.percentile(terminal, p)), 2)

    # Histogram (30 bins)
    counts, bin_edges = np.histogram(terminal, bins=30)
    total = len(terminal)
    histogram = []
    for i in range(len(counts)):
        histogram.append({
            "price_low": round(float(bin_edges[i]), 2),
            "price_high": round(float(bin_edges[i + 1]), 2),
            "count": int(counts[i]),
            "density": round(float(counts[i] / total), 4),
        })
    result["histogram"] = histogram
    return result


def _compute_probabilities(paths: np.ndarray) -> dict[str, float]:
    """P(profit), P(+5%), P(+10%), P(-5%), P(-10%)."""
    s0 = float(paths[0, 0])
    terminal = paths[:, -1]
    n = len(terminal)

    return {
        "prob_profit": round(float(np.sum(terminal > s0) / n), 4),
        "prob_up_5pct": round(float(np.sum(terminal > s0 * 1.05) / n), 4),
        "prob_up_10pct": round(float(np.sum(terminal > s0 * 1.10) / n), 4),
        "prob_down_5pct": round(float(np.sum(terminal < s0 * 0.95) / n), 4),
        "prob_down_10pct": round(float(np.sum(terminal < s0 * 0.90) / n), 4),
    }


def _compute_risk(
    paths: np.ndarray,
    position_value: float,
) -> dict[str, float]:
    """VaR/CVaR at 95% and 99%, max drawdown (median & P95)."""
    terminal_returns = (paths[:, -1] - paths[:, 0]) / paths[:, 0]
    result: dict[str, float] = {}

    for cl in [0.95, 0.99]:
        alpha = 1 - cl
        var_pct = -float(np.percentile(terminal_returns, alpha * 100))
        tail = terminal_returns[terminal_returns <= -var_pct]
        cvar_pct = -float(np.mean(tail)) if len(tail) > 0 else var_pct
        label = int(cl * 100)

        result[f"var_{label}_pct"] = round(var_pct * 100, 2)
        result[f"cvar_{label}_pct"] = round(cvar_pct * 100, 2)
        result[f"var_{label}_dollar"] = round(var_pct * position_value, 2)
        result[f"cvar_{label}_dollar"] = round(cvar_pct * position_value, 2)

    # Max drawdown per path
    cummax = np.maximum.accumulate(paths, axis=1)
    drawdowns = (cummax - paths) / cummax
    max_dd_per_path = np.max(drawdowns, axis=1)

    result["max_drawdown_median_pct"] = round(float(np.median(max_dd_per_path) * 100), 2)
    result["max_drawdown_p95_pct"] = round(float(np.percentile(max_dd_per_path, 95) * 100), 2)

    return result


def _compute_target(
    paths: np.ndarray,
    target_price: float,
) -> dict[str, Any]:
    """Target analysis: P(above at expiry), P(above ever), avg first-hit day."""
    s0 = float(paths[0, 0])
    direction = "above" if target_price > s0 else "below"

    if direction == "above":
        reached_ever = np.any(paths >= target_price, axis=1)
        reached_terminal = paths[:, -1] >= target_price
        if np.any(reached_ever):
            hits = np.argmax(paths[reached_ever] >= target_price, axis=1)
            avg_hit = float(np.mean(hits))
        else:
            avg_hit = float("nan")
    else:
        reached_ever = np.any(paths <= target_price, axis=1)
        reached_terminal = paths[:, -1] <= target_price
        if np.any(reached_ever):
            hits = np.argmax(paths[reached_ever] <= target_price, axis=1)
            avg_hit = float(np.mean(hits))
        else:
            avg_hit = float("nan")

    return {
        "target_price": target_price,
        "direction": direction,
        "prob_at_expiry": round(float(np.mean(reached_terminal)), 4),
        "prob_ever": round(float(np.mean(reached_ever)), 4),
        "avg_first_hit_day": round(avg_hit, 1) if not math.isnan(avg_hit) else None,
    }


# ── Orchestrator ─────────────────────────────────────────────────

def run_regime_monte_carlo(
    bars: list[dict],
    holding_days: int = 30,
    n_sims: int = 2000,
    target_price: float | None = None,
    position_value: float = 10000.0,
    model: str = "regime_aware",
    risk_free_rate: float = 0.05,
    atm_iv: float | None = None,
) -> dict[str, Any]:
    """Full regime-aware Monte Carlo simulation pipeline.

    Args:
        bars: OHLCV bar dicts (keys: close, timestamp). Need >= 60.
        holding_days: Forward simulation period in trading days.
        n_sims: Number of simulations (default 2000).
        target_price: Optional target for probability analysis.
        position_value: Dollar value of position for VaR.
        model: "regime_aware" or "jump_diffusion".
        risk_free_rate: Annual risk-free rate (default 5%).
        atm_iv: ATM implied volatility if available.

    Returns complete result dict for the API response.
    """
    closes = np.array([b["close"] for b in bars], dtype=float)
    timestamps = [b["timestamp"] for b in bars]
    s0 = float(closes[-1])
    log_s0 = math.log(s0)

    log_returns = np.diff(np.log(closes))
    skewness = float(stats.skew(log_returns))
    excess_kurtosis = float(stats.kurtosis(log_returns))

    dt = 1.0 / 252
    rng = np.random.default_rng()

    # ── Regime classification ────────────────────────────────
    regime_info = classify_regime(closes, log_returns)

    # ── Volatility estimation ────────────────────────────────
    vol_info = estimate_volatility(log_returns, atm_iv)
    vol = vol_info["volatility"]

    # ── Generate Z random normals ────────────────────────────
    Z = rng.standard_normal((n_sims, holding_days))

    # ── Select and run simulation kernel ─────────────────────
    if model == "jump_diffusion":
        # Non-regime jump-diffusion model
        mu_annual = float(np.mean(log_returns)) * 252
        threshold = 2.0 * float(np.std(log_returns))
        jumps = log_returns[np.abs(log_returns - np.mean(log_returns)) > threshold]

        lambda_j = len(jumps) / len(log_returns) * 252 if len(jumps) > 0 else 0.05
        mu_j = float(np.mean(jumps)) if len(jumps) > 0 else 0.0
        sigma_j = float(np.std(jumps, ddof=1)) if len(jumps) > 1 else 0.02

        log_paths = _simulate_jump_diffusion(
            log_s0, mu_annual, vol, holding_days, n_sims, Z,
            lambda_j, mu_j, sigma_j, rng, dt,
        )
        kernel_used = "jump_diffusion"
        kernel_params = {
            "lambda_j": round(lambda_j, 4),
            "mu_j": round(mu_j, 6),
            "sigma_j": round(sigma_j, 6),
        }

    elif regime_info["regime"] == "MEAN_REVERTING" and regime_info.get("ou_params"):
        ou = regime_info["ou_params"]
        log_paths = _simulate_ou(
            log_s0, ou["theta"], ou["mu"], ou["sigma_ou"],
            holding_days, n_sims, Z, skewness, excess_kurtosis, dt,
        )
        kernel_used = "ou_euler_maruyama"
        kernel_params = {
            "theta": ou["theta"],
            "mu": ou["mu"],
            "mu_price": ou["mu_price"],
            "sigma_ou": ou["sigma_ou"],
            "half_life": ou["half_life"],
        }

    elif regime_info["regime"] == "TRENDING":
        mu_long = risk_free_rate / 252
        window = min(63, len(log_returns))
        mu_recent = float(np.mean(log_returns[-window:]))

        log_paths = _simulate_trending(
            log_s0, mu_long, mu_recent, vol,
            holding_days, n_sims, Z, skewness, excess_kurtosis,
            tau=21.0, dt=dt,
        )
        kernel_used = "trending_gbm"
        kernel_params = {
            "mu_long_daily": round(mu_long, 8),
            "mu_recent_daily": round(mu_recent, 8),
            "tau": 21,
            "trend_direction": regime_info["trend_direction"],
        }

    else:
        # RANDOM_WALK → standard GBM
        mu_annual = float(np.mean(log_returns)) * 252
        log_paths = _simulate_gbm(
            log_s0, mu_annual, vol, holding_days, n_sims, Z,
            skewness, excess_kurtosis, dt,
        )
        kernel_used = "standard_gbm"
        kernel_params = {
            "mu_annual": round(mu_annual, 6),
        }

    # ── Convert to price paths ───────────────────────────────
    paths = np.exp(log_paths)

    # ── Compute output statistics ────────────────────────────
    cone = _compute_cone(paths)
    distribution = _compute_terminal_stats(paths)
    probabilities = _compute_probabilities(paths)
    risk_metrics = _compute_risk(paths, position_value)

    target_analysis = None
    if target_price is not None:
        target_analysis = _compute_target(paths, target_price)

    # ── Sample paths for visualization ───────────────────────
    sample_count = min(200, len(paths))
    sample_indices = np.linspace(0, len(paths) - 1, sample_count, dtype=int)
    sample_paths = np.round(paths[sample_indices], 2).tolist()

    # ── Historical context ───────────────────────────────────
    history_len = min(60, len(closes))
    history_prices = [round(float(p), 2) for p in closes[-history_len:]]
    history_timestamps = timestamps[-history_len:]

    # Forward dates
    last_ts = timestamps[-1]
    last_date = datetime.fromtimestamp(last_ts / 1000)
    forward_dates: list[str] = []
    current = last_date
    for _ in range(holding_days):
        current += timedelta(days=1)
        while current.weekday() >= 5:
            current += timedelta(days=1)
        forward_dates.append(current.strftime("%Y-%m-%d"))

    history_dates = [
        datetime.fromtimestamp(ts / 1000).strftime("%Y-%m-%d")
        for ts in history_timestamps
    ]

    return {
        "current_price": s0,
        "holding_days": holding_days,
        "n_simulations": len(paths),
        "model": model,
        "regime": regime_info,
        "volatility": vol_info,
        "kernel_used": kernel_used,
        "kernel_params": kernel_params,
        "parameters": {
            "volatility": vol_info["volatility"],
            "skewness": round(skewness, 4),
            "excess_kurtosis": round(excess_kurtosis, 4),
        },
        "cone": cone,
        "probabilities": probabilities,
        "target_analysis": target_analysis,
        "risk_metrics": risk_metrics,
        "distribution": distribution,
        "sample_paths": sample_paths,
        "history": {
            "prices": history_prices,
            "dates": history_dates,
        },
        "forward_dates": forward_dates,
    }
