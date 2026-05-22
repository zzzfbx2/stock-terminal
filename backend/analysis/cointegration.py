"""Cointegration Engine — Statistical Arbitrage Pairs Scanner.

Discovers cointegrated stock pairs within sector groups and produces
actionable trade recommendations. Uses ADF (Augmented Dickey-Fuller) test
on 180 days of daily spread data to prove mean-reversion, then computes
Z-Score, hedge ratio, half-life, and trade direction.

Key math:
  1. OLS regression: A = beta * B + alpha + epsilon  -> hedge ratio beta
  2. Spread:  S = A - beta * B
  3. ADF test: p < 0.05  -> spread is stationary -> cointegrated
  4. Z-Score:  (S_current - mu) / sigma  -> Z > 2 short spread, Z < -2 long spread
  5. Half-life: Ornstein-Uhlenbeck  HL = -ln(2) / theta
"""

import asyncio
import math
import time
from datetime import datetime, timedelta
from itertools import combinations
from typing import Any

import numpy as np
from scipy import stats as scipy_stats

from analysis.hurst import hurst_exponent, classify_hurst
from core.cache import cache
from core.massive_client import massive
from insider.sp500 import SP500_SECTORS, TICKER_TO_SECTOR
from scanner.universe import get_universe


# ─── Statistical Helpers ───────────────────────────────────────────


def _ols_regression(
    y: np.ndarray, x: np.ndarray
) -> tuple[float, float, np.ndarray]:
    """Ordinary Least Squares: y = beta*x + alpha + residuals.

    Returns (beta, alpha, residuals).
    """
    n = len(x)
    X = np.column_stack([x, np.ones(n)])
    result, _, _, _ = np.linalg.lstsq(X, y, rcond=None)
    beta = float(result[0])
    alpha = float(result[1])
    residuals = y - (beta * x + alpha)
    return beta, alpha, residuals


def _adf_test(series: np.ndarray) -> tuple[float, float]:
    """Augmented Dickey-Fuller test for stationarity.

    Returns (adf_statistic, p_value).
    p < 0.05 means the series IS stationary (reject unit root).
    """
    from statsmodels.tsa.stattools import adfuller

    result = adfuller(series, autolag="AIC")
    return float(result[0]), float(result[1])


def _half_life(spread: np.ndarray) -> float:
    """Ornstein-Uhlenbeck half-life of mean reversion.

    Regresses delta_spread on lagged_spread:
        delta_S = theta * S_lag + epsilon
        half_life = -ln(2) / theta

    Returns half-life in days. Clamped to [1, 999].
    """
    spread_lag = spread[:-1]
    spread_diff = np.diff(spread)

    # OLS: spread_diff = theta * spread_lag + const
    X = np.column_stack([spread_lag, np.ones(len(spread_lag))])
    result, _, _, _ = np.linalg.lstsq(X, spread_diff, rcond=None)
    theta = float(result[0])

    if theta >= 0:
        # No mean reversion (diverging) — return large number
        return 999.0

    hl = -np.log(2) / theta
    return float(np.clip(hl, 1.0, 999.0))


def _z_score(spread: np.ndarray) -> tuple[float, float, float]:
    """Current Z-Score of the spread.

    Returns (z_score, mean, std).
    """
    mean = float(np.mean(spread))
    std = float(np.std(spread))
    if std < 1e-10:
        return 0.0, mean, std
    z = float((spread[-1] - mean) / std)
    return z, mean, std


def _correlation(a: np.ndarray, b: np.ndarray) -> float:
    """Pearson correlation between two price series."""
    if len(a) < 2:
        return 0.0
    corr = np.corrcoef(a, b)[0, 1]
    return float(corr) if np.isfinite(corr) else 0.0


def _enhance_with_hurst_ou(
    spread: np.ndarray, p_value: float
) -> dict[str, Any]:
    """Compute Hurst exponent and OU parameters directly on the spread.

    Hurst: shift spread to be strictly positive, then call hurst_exponent().
    OU: regress delta_spread on lagged spread to get theta, mu, forecasts.
    Quality: combine ADF p-value, R², |t-stat|, half-life reasonableness.
    """
    result: dict[str, Any] = {}

    # ── Hurst on spread (shift to positive for log-return computation) ──
    shifted = spread - spread.min() + 1.0
    H = hurst_exponent(shifted, max_lag=40)
    classification = classify_hurst(H)
    result["hurst"] = round(H, 4)
    result["hurst_regime"] = classification["regime"]
    result["hurst_description"] = classification["description"]

    # ── OU regression on raw spread: dx = a + b * x_lag ──
    dx = np.diff(spread)
    x_lag = spread[:-1]

    if len(x_lag) < 30:
        result["ou_is_mean_reverting"] = False
        return result

    slope_res = scipy_stats.linregress(x_lag, dx)
    b = slope_res.slope
    a = slope_res.intercept
    r_sq = slope_res.rvalue ** 2
    t_stat = slope_res.slope / slope_res.stderr if slope_res.stderr > 1e-15 else 0.0

    result["ou_r_squared"] = round(float(r_sq), 6)

    if b >= 0:
        result["ou_is_mean_reverting"] = False
        return result

    theta = float(-b)
    mu = float(-a / b)

    # Residual volatility
    residuals = dx - (a + b * x_lag)
    eps_std = float(np.std(residuals, ddof=2))

    # Equilibrium std deviation
    sigma_eq = eps_std / math.sqrt(2.0 * theta) if theta > 1e-10 else float("inf")

    # Half-life
    hl = math.log(2) / theta if theta > 1e-10 else 999.0

    # Current Z-score relative to OU equilibrium
    z_score = (float(spread[-1]) - mu) / sigma_eq if sigma_eq > 1e-10 and sigma_eq != float("inf") else 0.0

    result["ou_is_mean_reverting"] = True
    result["ou_theta"] = round(theta, 6)
    result["ou_mu"] = round(mu, 4)
    result["ou_sigma_eq"] = round(sigma_eq, 6)
    result["ou_z_score"] = round(z_score, 4)

    # ── Quality score (0 to 1) ──
    quality = 0.0
    # ADF significance (40%)
    if p_value < 0.01:
        quality += 0.40
    elif p_value < 0.05:
        quality += 0.30
    elif p_value < 0.10:
        quality += 0.15
    # R-squared (20%)
    quality += min(r_sq * 4, 0.20)
    # |t-statistic| (20%)
    t_abs = abs(t_stat)
    if t_abs > 3.0:
        quality += 0.20
    elif t_abs > 2.0:
        quality += 0.15
    elif t_abs > 1.5:
        quality += 0.08
    # Half-life (20%)
    if 5 <= hl <= 120:
        quality += 0.20
    elif 3 <= hl <= 200:
        quality += 0.10

    result["ou_quality"] = round(quality, 3)

    # ── Forecasts at 5d, 10d, 21d ──
    s0 = float(spread[-1])
    forecasts = []
    for h in [5, 10, 21]:
        decay = math.exp(-theta * h)
        expected = mu + (s0 - mu) * decay
        forecasts.append({
            "horizon_days": h,
            "expected_spread": round(expected, 4),
            "decay_factor": round(decay, 4),
            "convergence_pct": round((1.0 - decay) * 100, 1),
        })
    result["ou_forecasts"] = forecasts

    return result


# ─── Core Pair Analysis ───────────────────────────────────────────


def analyze_pair(
    ticker_a: str,
    ticker_b: str,
    bars_a: list[dict],
    bars_b: list[dict],
    sector: str,
    include_spread_history: bool = False,
) -> dict | None:
    """Run full cointegration analysis on a pair of tickers.

    Aligns bars by timestamp, runs OLS -> ADF -> Z-Score -> Half-life.

    Returns analysis dict or None if not enough data or analysis fails.
    """
    # Align bars by timestamp (trading days may differ)
    ts_a = {b["timestamp"]: b for b in bars_a}
    ts_b = {b["timestamp"]: b for b in bars_b}
    common_ts = sorted(set(ts_a.keys()) & set(ts_b.keys()))

    if len(common_ts) < 120:
        return None

    prices_a = np.array([ts_a[ts]["close"] for ts in common_ts], dtype=float)
    prices_b = np.array([ts_b[ts]["close"] for ts in common_ts], dtype=float)

    if np.any(prices_a <= 0) or np.any(prices_b <= 0):
        return None

    # 1. OLS regression: A = beta * B + alpha + residuals
    try:
        beta, alpha, residuals = _ols_regression(prices_a, prices_b)
    except Exception:
        return None

    # 2. Spread = A - beta * B
    spread = prices_a - beta * prices_b

    # 3. ADF test on spread
    try:
        adf_stat, p_value = _adf_test(spread)
    except Exception:
        return None

    # 4. Z-Score
    z_score, spread_mean, spread_std = _z_score(spread)

    # 5. Half-life
    hl = _half_life(spread)

    # 6. Correlation
    corr = _correlation(prices_a, prices_b)

    # 6b. Hurst + OU enhancement on spread
    try:
        hurst_ou = _enhance_with_hurst_ou(spread, p_value)
    except Exception:
        hurst_ou = {}

    # 7. Determine trade direction
    trade_direction = "NONE"
    if z_score >= 2.0:
        trade_direction = "SHORT_A_LONG_B"
    elif z_score <= -2.0:
        trade_direction = "LONG_A_SHORT_B"
    elif z_score >= 1.5:
        trade_direction = "APPROACHING_SHORT"
    elif z_score <= -1.5:
        trade_direction = "APPROACHING_LONG"

    result: dict[str, Any] = {
        "ticker_a": ticker_a,
        "ticker_b": ticker_b,
        "sector": sector,
        "price_a": round(float(prices_a[-1]), 2),
        "price_b": round(float(prices_b[-1]), 2),
        "hedge_ratio": round(beta, 4),
        "alpha": round(alpha, 4),
        "adf_statistic": round(adf_stat, 4),
        "p_value": round(p_value, 6),
        "is_cointegrated": p_value < 0.05,
        "z_score": round(z_score, 4),
        "spread_mean": round(spread_mean, 4),
        "spread_std": round(spread_std, 4),
        "half_life_days": round(hl, 1),
        "correlation": round(corr, 4),
        "trade_direction": trade_direction,
        "common_bars": len(common_ts),
        **hurst_ou,
    }

    if include_spread_history:
        # Build spread history for charting (Z-Score over time)
        z_history = []
        if spread_std > 1e-10:
            for i, ts in enumerate(common_ts):
                z_val = (spread[i] - spread_mean) / spread_std
                z_history.append({
                    "timestamp": ts,
                    "z_score": round(float(z_val), 4),
                    "spread": round(float(spread[i]), 4),
                    "price_a": round(float(prices_a[i]), 2),
                    "price_b": round(float(prices_b[i]), 2),
                })
        result["spread_history"] = z_history

    return result


# ─── Pair Discovery ───────────────────────────────────────────────


def _generate_sector_pairs(
    universe_tickers: list[str],
) -> list[tuple[str, str, str]]:
    """Generate all C(n,2) pairs within each sector.

    Only tests pairs where BOTH tickers are in the requested universe
    AND in the same GICS sector. Returns list of (ticker_a, ticker_b, sector).
    """
    ticker_set = set(universe_tickers)
    pairs: list[tuple[str, str, str]] = []

    for sector, sector_tickers in SP500_SECTORS.items():
        # Intersect with our universe
        in_universe = [t for t in sector_tickers if t in ticker_set]
        if len(in_universe) < 2:
            continue
        for a, b in combinations(sorted(in_universe), 2):
            pairs.append((a, b, sector))

    return pairs


# ─── Orchestrators ────────────────────────────────────────────────


async def scan_pairs(
    universe: str = "all",
    min_zscore: float = 1.5,
    max_concurrent: int = 10,
) -> dict[str, Any]:
    """Scan all sector pairs for cointegration.

    1. Generates sector-based pairs from the requested universe
    2. Fetches bars for all unique tickers (reuses bars:6m cache)
    3. Runs analyze_pair() for each in thread pool
    4. Filters: ADF p < 0.05 AND |Z| >= min_zscore
    5. Sorts by |Z-Score| descending

    Cached for 300s.
    """
    cache_key = f"pairs:scan:{universe}:{min_zscore}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    start = time.time()
    tickers = get_universe(universe)
    sector_pairs = _generate_sector_pairs(tickers)

    if not sector_pairs:
        return {
            "pairs": [],
            "scan_time_seconds": 0.0,
            "pairs_tested": 0,
            "cointegrated_count": 0,
            "actionable_count": 0,
            "sectors_scanned": 0,
            "universe": universe,
            "min_zscore": min_zscore,
        }

    # Collect unique tickers that need bars
    unique_tickers = sorted(set(
        t for pair in sector_pairs for t in (pair[0], pair[1])
    ))

    # Fetch bars for all tickers (reuse bars:6m cache from actionable scanner)
    sem = asyncio.Semaphore(max_concurrent)
    from_date = (datetime.now() - timedelta(days=365)).strftime("%Y-%m-%d")
    to_date = datetime.now().strftime("%Y-%m-%d")

    bars_map: dict[str, list[dict]] = {}

    async def fetch_bars(ticker: str) -> tuple[str, list[dict]]:
        bars_cache_key = f"bars:6m:{ticker}"
        cached_bars = cache.get(bars_cache_key)
        if cached_bars:
            return ticker, cached_bars

        async with sem:
            try:
                bars = await asyncio.to_thread(
                    massive.get_aggs, ticker, 1, "day", from_date, to_date, 5000
                )
                if bars:
                    cache.set(bars_cache_key, bars, ttl=300)
                return ticker, bars or []
            except Exception:
                return ticker, []

    bar_tasks = [fetch_bars(t) for t in unique_tickers]
    bar_results = await asyncio.gather(*bar_tasks, return_exceptions=True)

    for result in bar_results:
        if isinstance(result, tuple):
            ticker, bars = result
            if bars:
                bars_map[ticker] = bars

    # Run pair analysis in thread pool
    def analyze_all() -> list[dict]:
        results: list[dict] = []
        for ticker_a, ticker_b, sector in sector_pairs:
            if ticker_a not in bars_map or ticker_b not in bars_map:
                continue
            try:
                analysis = analyze_pair(
                    ticker_a, ticker_b,
                    bars_map[ticker_a], bars_map[ticker_b],
                    sector,
                    include_spread_history=False,
                )
                if analysis:
                    results.append(analysis)
            except Exception:
                continue
        return results

    all_analyses = await asyncio.to_thread(analyze_all)

    # Filter: cointegrated AND meets min Z-Score threshold
    filtered = [
        a for a in all_analyses
        if a["is_cointegrated"] and abs(a["z_score"]) >= min_zscore
    ]

    # Sort by |Z-Score| descending
    filtered.sort(key=lambda a: abs(a["z_score"]), reverse=True)

    elapsed = round(time.time() - start, 1)
    cointegrated_count = sum(1 for a in all_analyses if a["is_cointegrated"])
    sectors_scanned = len(set(p[2] for p in sector_pairs))

    response = {
        "pairs": filtered,
        "scan_time_seconds": elapsed,
        "pairs_tested": len(sector_pairs),
        "cointegrated_count": cointegrated_count,
        "actionable_count": sum(
            1 for a in filtered
            if a["trade_direction"] in ("SHORT_A_LONG_B", "LONG_A_SHORT_B")
        ),
        "sectors_scanned": sectors_scanned,
        "universe": universe,
        "min_zscore": min_zscore,
    }

    cache.set(cache_key, response, ttl=300)
    return response


async def test_pair(
    ticker_a: str,
    ticker_b: str,
) -> dict[str, Any]:
    """Test a single pair with full spread history for charting.

    Fetches bars for both tickers and returns complete analysis
    including spread_history[] for the frontend chart.

    Cached for 300s.
    """
    cache_key = f"pairs:test:{ticker_a}:{ticker_b}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    start = time.time()

    # Determine sector
    sector_a = TICKER_TO_SECTOR.get(ticker_a, "Unknown")
    sector_b = TICKER_TO_SECTOR.get(ticker_b, "Unknown")
    sector = sector_a if sector_a == sector_b else f"{sector_a} / {sector_b}"

    # Fetch bars in parallel
    from_date = (datetime.now() - timedelta(days=365)).strftime("%Y-%m-%d")
    to_date = datetime.now().strftime("%Y-%m-%d")

    async def fetch(ticker: str) -> list[dict]:
        bars_cache_key = f"bars:6m:{ticker}"
        cached_bars = cache.get(bars_cache_key)
        if cached_bars:
            return cached_bars
        try:
            bars = await asyncio.to_thread(
                massive.get_aggs, ticker, 1, "day", from_date, to_date, 5000
            )
            if bars:
                cache.set(bars_cache_key, bars, ttl=300)
            return bars or []
        except Exception:
            return []

    bars_a, bars_b = await asyncio.gather(fetch(ticker_a), fetch(ticker_b))

    if not bars_a or not bars_b:
        return {
            "error": f"No data for {'both' if (not bars_a and not bars_b) else ticker_a if not bars_a else ticker_b}",
            "ticker_a": ticker_a,
            "ticker_b": ticker_b,
        }

    # Run analysis with spread history
    analysis = await asyncio.to_thread(
        analyze_pair, ticker_a, ticker_b, bars_a, bars_b, sector, True
    )

    if not analysis:
        return {
            "error": "Not enough overlapping data (need >= 120 common trading days)",
            "ticker_a": ticker_a,
            "ticker_b": ticker_b,
        }

    elapsed = round(time.time() - start, 1)
    analysis["analysis_time_seconds"] = elapsed

    cache.set(cache_key, analysis, ttl=300)
    return analysis
