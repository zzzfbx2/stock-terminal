"""Monte Carlo Simulation Engine — GBM + Merton Jump-Diffusion.

Simulates N price paths forward from current price using calibrated
drift and volatility from historical OHLCV data. Supports variance
reduction (antithetic variates + stratified sampling), probability
cone extraction, target price analysis, and VaR/CVaR computation.

Key math:
  GBM:     S(t+dt) = S(t) * exp((mu - sigma^2/2)*dt + sigma*sqrt(dt)*Z)
  Merton:  S(t+dt) = S(t) * exp((mu - sigma^2/2 - lambda*k)*dt + sigma*sqrt(dt)*Z + J)
           where J ~ N(mu_j, sigma_j) with Poisson arrival rate lambda
  VaR:     q-th percentile of loss distribution
  CVaR:    E[Loss | Loss > VaR] = mean of losses beyond VaR
"""

import math
from datetime import datetime, timedelta
from typing import Any

import numpy as np
from scipy import stats


# ── Parameter Calibration ────────────────────────────────────────

def calibrate_parameters(
    closes: np.ndarray,
    risk_free_rate: float = 0.05,
    use_historical_drift: bool = True,
) -> dict[str, float]:
    """Calibrate GBM + Merton parameters from historical closes.

    Returns dict with: mu, sigma, lambda_j, mu_j, sigma_j, skewness, kurtosis.
    """
    log_returns = np.diff(np.log(closes))

    mu_daily = float(np.mean(log_returns))
    sigma_daily = float(np.std(log_returns, ddof=1))

    mu = mu_daily * 252 if use_historical_drift else risk_free_rate
    sigma = sigma_daily * math.sqrt(252)

    skewness = float(stats.skew(log_returns))
    kurtosis = float(stats.kurtosis(log_returns))  # excess kurtosis

    # Jump detection: returns beyond 2.5 sigma from mean
    threshold = 2.5 * sigma_daily
    jumps = log_returns[np.abs(log_returns - mu_daily) > threshold]

    lambda_j = len(jumps) / len(log_returns) * 252 if len(jumps) > 0 else 0.0
    mu_j = float(np.mean(jumps)) if len(jumps) > 0 else 0.0
    sigma_j = float(np.std(jumps, ddof=1)) if len(jumps) > 1 else 0.0

    return {
        "mu": round(mu, 6),
        "sigma": round(sigma, 6),
        "lambda_j": round(lambda_j, 4),
        "mu_j": round(mu_j, 6),
        "sigma_j": round(sigma_j, 6),
        "skewness": round(skewness, 4),
        "kurtosis": round(kurtosis, 4),
    }


# ── Path Simulation ─────────────────────────────────────────────

def simulate_paths(
    s0: float,
    mu: float,
    sigma: float,
    days: int,
    n_sims: int,
    dt: float = 1 / 252,
    model: str = "gbm",
    lambda_j: float = 0.0,
    mu_j: float = 0.0,
    sigma_j: float = 0.0,
    variance_reduction: bool = True,
    seed: int | None = None,
) -> np.ndarray:
    """Simulate price paths using GBM or Merton jump-diffusion.

    Applies variance reduction:
      1. Stratified sampling: partition [0,1] into N strata → norm.ppf
      2. Antithetic variates: simulate both Z and -Z

    Returns shape (n_paths, days+1) including S0 at index 0.
    n_paths = n_sims * 2 when variance_reduction=True.
    """
    rng = np.random.default_rng(seed)
    sqrt_dt = math.sqrt(dt)

    # ── Generate Z random normals ────────────────────────────
    if variance_reduction:
        # Stratified sampling: divide [0,1] into n_sims strata
        strata_edges = np.linspace(0, 1, n_sims + 1)
        Z = np.zeros((n_sims, days))
        for t in range(days):
            u = rng.uniform(strata_edges[:-1], strata_edges[1:])
            rng.shuffle(u)  # break correlation between timesteps
            Z[:, t] = u
        Z = stats.norm.ppf(np.clip(Z, 1e-10, 1 - 1e-10))
    else:
        Z = rng.standard_normal((n_sims, days))

    # ── GBM log-increments ───────────────────────────────────
    drift_term = (mu - 0.5 * sigma**2) * dt
    log_increments = drift_term + sigma * sqrt_dt * Z

    # ── Merton jump-diffusion ────────────────────────────────
    jump_component = None
    if model == "jump_diffusion" and lambda_j > 0:
        k = math.exp(mu_j + 0.5 * sigma_j**2) - 1  # compensator
        n_jumps = rng.poisson(lambda_j * dt, size=(n_sims, days))
        jump_sizes = np.zeros((n_sims, days))
        mask = n_jumps > 0
        if np.any(mask):
            jump_counts = n_jumps[mask]
            jump_sizes[mask] = np.array([
                rng.normal(mu_j * nj, sigma_j * math.sqrt(max(nj, 1)))
                for nj in jump_counts
            ])
        jump_component = jump_sizes
        log_increments += jump_sizes - lambda_j * k * dt

    # ── Antithetic variates: mirror the diffusion ────────────
    if variance_reduction:
        anti_increments = drift_term + sigma * sqrt_dt * (-Z)
        if model == "jump_diffusion" and lambda_j > 0 and jump_component is not None:
            k = math.exp(mu_j + 0.5 * sigma_j**2) - 1
            anti_increments += jump_component - lambda_j * k * dt
        log_increments = np.vstack([log_increments, anti_increments])

    # ── Build price paths ────────────────────────────────────
    n_paths = log_increments.shape[0]
    log_s0 = math.log(s0)
    log_paths = np.zeros((n_paths, days + 1))
    log_paths[:, 0] = log_s0
    log_paths[:, 1:] = log_s0 + np.cumsum(log_increments, axis=1)

    return np.exp(log_paths)


# ── Probability Cone ─────────────────────────────────────────────

def compute_probability_cone(
    paths: np.ndarray,
    percentiles: list[int] = [5, 10, 25, 50, 75, 90, 95],
) -> dict[str, list[float]]:
    """Extract percentile bands from simulated paths for fan chart."""
    result = {}
    for p in percentiles:
        vals = np.percentile(paths, p, axis=0)
        result[f"p{p}"] = np.round(vals, 2).tolist()
    return result


# ── Target Price Analysis ────────────────────────────────────────

def compute_target_probability(
    paths: np.ndarray,
    target_price: float,
    direction: str = "above",
) -> dict[str, Any]:
    """Probability of reaching target price during holding period."""
    if direction == "above":
        max_prices = np.max(paths, axis=1)
        reached = max_prices >= target_price
        terminal_reached = paths[:, -1] >= target_price
        if np.any(reached):
            first_hits = np.argmax(paths[reached] >= target_price, axis=1)
            avg_first_hit = float(np.mean(first_hits))
        else:
            avg_first_hit = float("nan")
    else:
        min_prices = np.min(paths, axis=1)
        reached = min_prices <= target_price
        terminal_reached = paths[:, -1] <= target_price
        if np.any(reached):
            first_hits = np.argmax(paths[reached] <= target_price, axis=1)
            avg_first_hit = float(np.mean(first_hits))
        else:
            avg_first_hit = float("nan")

    return {
        "target_price": target_price,
        "direction": direction,
        "probability": round(float(np.mean(reached)), 4),
        "probability_at_expiry": round(float(np.mean(terminal_reached)), 4),
        "expected_first_hit_day": round(avg_first_hit, 1) if not math.isnan(avg_first_hit) else None,
        "paths_reaching": int(np.sum(reached)),
        "total_paths": len(paths),
    }


# ── VaR & CVaR ──────────────────────────────────────────────────

def compute_var_cvar(
    paths: np.ndarray,
    position_value: float,
    confidence_levels: list[float] = [0.95, 0.99],
) -> dict[str, float]:
    """Compute Value at Risk and Conditional VaR from terminal prices.

    VaR_q  = -percentile(returns, (1-q)*100)
    CVaR_q = -E[returns | returns < -VaR_q]
    """
    terminal_returns = (paths[:, -1] - paths[:, 0]) / paths[:, 0]
    result: dict[str, float] = {}

    for cl in confidence_levels:
        alpha = 1 - cl
        var_pct = -float(np.percentile(terminal_returns, alpha * 100))
        tail = terminal_returns[terminal_returns <= -var_pct]
        cvar_pct = -float(np.mean(tail)) if len(tail) > 0 else var_pct

        cl_label = int(cl * 100)
        result[f"var_{cl_label}_pct"] = round(var_pct * 100, 2)
        result[f"cvar_{cl_label}_pct"] = round(cvar_pct * 100, 2)
        result[f"var_{cl_label}_dollar"] = round(var_pct * position_value, 2)
        result[f"cvar_{cl_label}_dollar"] = round(cvar_pct * position_value, 2)

    return result


# ── Distribution Statistics ──────────────────────────────────────

def compute_distribution_stats(paths: np.ndarray) -> dict[str, Any]:
    """Compute terminal price distribution statistics and histogram."""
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

    # Percentiles
    for p in [5, 10, 25, 50, 75, 90, 95]:
        result[f"p{p}"] = round(float(np.percentile(terminal, p)), 2)

    # Histogram (50 bins)
    counts, bin_edges = np.histogram(terminal, bins=50)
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


# ── Orchestrator ─────────────────────────────────────────────────

def run_monte_carlo(
    bars: list[dict],
    holding_days: int = 30,
    n_sims: int = 10000,
    target_price: float | None = None,
    position_value: float = 10000.0,
    model: str = "gbm",
    drift_mode: str = "historical",
    seed: int | None = 42,
) -> dict[str, Any]:
    """Full Monte Carlo simulation pipeline.

    Args:
        bars: OHLCV bar dicts from Polygon (keys: close, timestamp).
        holding_days: Forward simulation period in trading days.
        n_sims: Number of simulations (doubled with antithetic variates).
        target_price: Optional target for probability analysis.
        position_value: Dollar value of position for VaR.
        model: "gbm" or "jump_diffusion".
        drift_mode: "historical" or "risk_free".
        seed: Random seed for reproducibility.

    Returns complete result dict for the API response.
    """
    closes = np.array([b["close"] for b in bars], dtype=float)
    timestamps = [b["timestamp"] for b in bars]
    s0 = float(closes[-1])

    # 1. Calibrate parameters
    params = calibrate_parameters(
        closes,
        use_historical_drift=(drift_mode == "historical"),
    )

    # 2. Simulate paths
    paths = simulate_paths(
        s0=s0,
        mu=params["mu"],
        sigma=params["sigma"],
        days=holding_days,
        n_sims=n_sims,
        model=model,
        lambda_j=params["lambda_j"],
        mu_j=params["mu_j"],
        sigma_j=params["sigma_j"],
        variance_reduction=True,
        seed=seed,
    )

    # 3. Probability cone
    cone = compute_probability_cone(paths)

    # 4. Target price analysis
    target_analysis = None
    if target_price is not None:
        direction = "above" if target_price > s0 else "below"
        target_analysis = compute_target_probability(paths, target_price, direction)

    # 5. VaR / CVaR
    risk_metrics = compute_var_cvar(paths, position_value)

    # 6. Distribution stats
    dist_stats = compute_distribution_stats(paths)

    # 7. Sample paths for visualization (200 representative, not all 20K)
    sample_count = min(200, len(paths))
    sample_indices = np.linspace(0, len(paths) - 1, sample_count, dtype=int)
    sample_paths = np.round(paths[sample_indices], 2).tolist()

    # 8. Historical context (last 60 bars for chart overlay)
    history_len = min(60, len(closes))
    history_prices = [round(float(p), 2) for p in closes[-history_len:]]
    history_timestamps = timestamps[-history_len:]

    # 9. Generate forward dates for the cone chart
    last_ts = timestamps[-1]
    last_date = datetime.fromtimestamp(last_ts / 1000)
    forward_dates: list[str] = []
    current = last_date
    for _ in range(holding_days):
        current += timedelta(days=1)
        while current.weekday() >= 5:  # skip weekends
            current += timedelta(days=1)
        forward_dates.append(current.strftime("%Y-%m-%d"))

    # History dates as YYYY-MM-DD strings
    history_dates = [
        datetime.fromtimestamp(ts / 1000).strftime("%Y-%m-%d")
        for ts in history_timestamps
    ]

    return {
        "current_price": s0,
        "holding_days": holding_days,
        "n_simulations": len(paths),
        "model": model,
        "drift_mode": drift_mode,
        "parameters": params,
        "cone": cone,
        "target_analysis": target_analysis,
        "risk_metrics": risk_metrics,
        "distribution": dist_stats,
        "sample_paths": sample_paths,
        "history": {
            "prices": history_prices,
            "dates": history_dates,
        },
        "forward_dates": forward_dates,
    }
