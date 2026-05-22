"""Rainbow Regression Scanner — Power-law / exponential log-regression bands
with 10 sigma-based zones, 0-100 scoring, and swing-trade levels.

Math:
    ln(price) = slope * ln(seq_index) + intercept   [Power Law]
    ln(price) = slope * seq_index     + intercept   [Exponential]

Bands: center ± offset * step  where step = sigma * width / 5
       offsets = [-5, -4, -3, -2, -1, 0, +1, +2, +3, +4]

Score: 0 (deepest undervalue) → 100 (max bubble)
"""

import asyncio
import logging
import time
from datetime import datetime, timedelta
from typing import Any

import numpy as np
from scipy import stats

from core.cache import cache
from core.massive_client import massive

logger = logging.getLogger("analysis.rainbow_scanner")

# ── Constants ─────────────────────────────────────────────────────

DEFAULT_LOOKBACK = 300          # ~1.2 years of daily bars
DEFAULT_BAND_WIDTH = 2.0        # sigma multiplier
DEFAULT_MODEL = "power_law"     # "power_law" or "exponential"
BUY_THRESHOLD = 25.0            # score below this = BUY zone
SELL_THRESHOLD = 75.0           # score above this = SELL zone
SIGNAL_COOLDOWN = 10            # bars between signals

BAND_OFFSETS = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4]

ZONE_LABELS = [
    "Dead Zone", "Fire Sale", "BUY!", "Accumulate", "Still Cheap",
    "Fair Value", "HODL", "Bubble?", "FOMO", "MAX BUBBLE",
]
ZONE_COLORS = [
    "#9C27B0", "#673AB7", "#2196F3", "#009688", "#4CAF50",
    "#8BC34A", "#FFEB3B", "#FF9800", "#FF5722", "#F44336",
]
BAND_LINE_COLORS = ZONE_COLORS  # each band matches its zone


# ── Core regression engine ────────────────────────────────────────

def _run_regression(
    closes: np.ndarray,
    lookback: int = DEFAULT_LOOKBACK,
    band_width: float = DEFAULT_BAND_WIDTH,
    model: str = DEFAULT_MODEL,
) -> dict | None:
    """Run log-regression on close prices.

    Returns dict with all computed arrays and stats, or None if
    insufficient data.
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
    log_bands = np.zeros((10, eff))              # 10 bands × eff bars
    band_prices = np.zeros((10, eff))

    for bi, off in enumerate(BAND_OFFSETS):
        log_bands[bi] = predicted + off * band_step
        band_prices[bi] = np.exp(log_bands[bi])

    # Score per bar: position within band_0 (lowest) to band_9 (highest)
    log_lo = log_bands[0]  # band_0 (offset=-5)
    log_hi = log_bands[9]  # band_9 (offset=+4)
    denom = log_hi - log_lo
    denom = np.where(denom == 0, 1, denom)
    scores = (Y - log_lo) / denom * 100.0
    scores = np.clip(scores, 0.0, 100.0)

    return {
        "window": window,
        "seq": seq,
        "X": X,
        "Y": Y,
        "slope": float(slope),
        "intercept": float(intercept),
        "r_squared": float(r_sq),
        "sigma": sigma,
        "band_step": band_step,
        "centers": centers,        # shape (eff,)
        "band_prices": band_prices,  # shape (10, eff)
        "scores": scores,          # shape (eff,)
        "eff": eff,
    }


# ── Per-ticker analysis ──────────────────────────────────────────

def analyze_ticker(
    ticker: str,
    bars: list[dict],
    include_chart_data: bool = False,
    lookback: int = DEFAULT_LOOKBACK,
    band_width: float = DEFAULT_BAND_WIDTH,
    model: str = DEFAULT_MODEL,
) -> dict | None:
    """Analyze a single ticker using Rainbow Regression.

    If include_chart_data=False (scanner mode), returns lightweight metrics.
    If include_chart_data=True (detail mode), includes full band/OHLC arrays.
    """
    if len(bars) < 60:
        return None

    closes = np.array([b["close"] for b in bars], dtype=float)
    reg = _run_regression(closes, lookback, band_width, model)
    if reg is None:
        return None

    eff = reg["eff"]
    scores = reg["scores"]
    centers = reg["centers"]
    band_prices = reg["band_prices"]

    # ── Current bar metrics ──────────────────────────────────
    curr_score = float(scores[-1])
    zone_idx = min(int(curr_score / 10), 9)
    zone = ZONE_LABELS[zone_idx]
    zone_color = ZONE_COLORS[zone_idx]

    # Signal
    if curr_score <= BUY_THRESHOLD:
        signal = "BUY"
        strength = round((BUY_THRESHOLD - curr_score) / BUY_THRESHOLD * 100, 1)
    elif curr_score >= SELL_THRESHOLD:
        signal = "SELL"
        strength = round((curr_score - SELL_THRESHOLD) / (100 - SELL_THRESHOLD) * 100, 1)
    else:
        signal = "HOLD"
        strength = 0.0

    # Swing trade levels
    current_price = float(closes[-1])
    center_price = round(float(centers[-1]), 2)
    entry_zone_top = round(float(band_prices[2, -1]), 2)    # top of "BUY!" zone (band 2)
    target_price = center_price                               # mean reversion target
    stop_loss = round(float(band_prices[0, -1]), 2)          # below dead zone (band 0)

    risk = max(current_price - stop_loss, 0.01)
    reward = max(target_price - current_price, 0.01)
    risk_reward = round(reward / risk, 2) if risk > 0 else 0.0

    # Price change
    change_pct = 0.0
    if len(bars) >= 2 and bars[-2]["close"] > 0:
        change_pct = round(
            (bars[-1]["close"] - bars[-2]["close"]) / bars[-2]["close"] * 100, 2
        )

    result: dict[str, Any] = {
        "ticker": ticker,
        "price": round(current_price, 2),
        "change_pct": change_pct,
        "score": round(curr_score, 1),
        "zone": zone,
        "zone_color": zone_color,
        "signal": signal,
        "strength": strength,
        "center_price": center_price,
        "entry_zone_top": entry_zone_top,
        "target_price": target_price,
        "stop_loss": stop_loss,
        "risk_reward": risk_reward,
        "r_squared": round(reg["r_squared"], 4),
        "slope": round(reg["slope"], 6),
        "intercept": round(reg["intercept"], 4),
        "sigma": round(reg["sigma"], 6),
    }

    # ── Chart data (full arrays for frontend rendering) ──────
    if include_chart_data:
        # Build timestamps as YYYY-MM-DD strings
        chart_bars = bars[-eff:]
        timestamps = []
        for b in chart_bars:
            ts = b["timestamp"]
            dt = datetime.fromtimestamp(ts / 1000)
            timestamps.append(dt.strftime("%Y-%m-%d"))

        # OHLC arrays
        ohlc = {
            "open": [round(float(b["open"]), 2) for b in chart_bars],
            "high": [round(float(b["high"]), 2) for b in chart_bars],
            "low": [round(float(b["low"]), 2) for b in chart_bars],
            "close": [round(float(b["close"]), 2) for b in chart_bars],
        }

        # Volume
        volume = [int(b.get("volume", 0)) for b in chart_bars]

        # Bands as {band_0: [], band_1: [], ...}
        bands = {}
        for bi in range(10):
            bands[f"band_{bi}"] = [round(float(v), 2) for v in band_prices[bi]]

        # Center line
        center_line = [round(float(v), 2) for v in centers]

        # Score history
        score_history = [round(float(v), 1) for v in scores]

        # Detect buy/sell signals with cooldown
        buy_signals: list[int] = []
        sell_signals: list[int] = []
        last_buy = -SIGNAL_COOLDOWN - 1
        last_sell = -SIGNAL_COOLDOWN - 1

        for j in range(1, eff):
            prev_s = float(scores[j - 1])
            curr_s = float(scores[j])

            # Buy: score crosses below buy threshold
            if curr_s <= BUY_THRESHOLD and prev_s > BUY_THRESHOLD:
                if (j - last_buy) > SIGNAL_COOLDOWN:
                    buy_signals.append(j)
                    last_buy = j

            # Sell: score crosses above sell threshold
            if curr_s >= SELL_THRESHOLD and prev_s < SELL_THRESHOLD:
                if (j - last_sell) > SIGNAL_COOLDOWN:
                    sell_signals.append(j)
                    last_sell = j

        result["chart"] = {
            "timestamps": timestamps,
            "ohlc": ohlc,
            "volume": volume,
            "bands": bands,
            "center_line": center_line,
            "scores": score_history,
            "buy_signals": buy_signals,
            "sell_signals": sell_signals,
            "zone_colors": ZONE_COLORS,
            "zone_labels": ZONE_LABELS,
        }

    return result


# ── Multi-ticker Scan ─────────────────────────────────────────────

async def scan_rainbow(
    tickers: list[str],
    max_concurrent: int = 10,
) -> dict[str, Any]:
    """Scan multiple tickers for Rainbow Regression signals.

    Returns results sorted by score ascending (strongest BUY first),
    then by signal priority (BUY > HOLD > SELL).
    """
    start = time.time()
    tickers = [t.upper().strip() for t in tickers if t.strip()]
    if not tickers:
        return {"results": [], "scan_time_seconds": 0.0, "tickers_scanned": 0}

    sem = asyncio.Semaphore(max_concurrent)
    from_date = (datetime.now() - timedelta(days=730)).strftime("%Y-%m-%d")
    to_date = datetime.now().strftime("%Y-%m-%d")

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

    bar_tasks = [fetch_bars(t) for t in tickers]
    bar_results = await asyncio.gather(*bar_tasks, return_exceptions=True)

    # Compute in thread pool (regression is CPU-bound)
    def compute_all() -> tuple[list[dict], int]:
        _results: list[dict] = []
        _errors = 0
        for result in bar_results:
            if isinstance(result, Exception):
                _errors += 1
                continue
            ticker, bars = result
            if not bars:
                _errors += 1
                continue
            try:
                analysis = analyze_ticker(ticker, bars, include_chart_data=False)
                if analysis:
                    _results.append(analysis)
            except Exception as e:
                logger.debug("Error analyzing %s: %s", ticker, e)
                _errors += 1
        return _results, _errors

    results, errors = await asyncio.to_thread(compute_all)

    # Sort: BUY signals first (lowest score), then HOLD, then SELL
    signal_order = {"BUY": 0, "HOLD": 1, "SELL": 2}
    results.sort(key=lambda r: (signal_order.get(r["signal"], 1), r["score"]))

    elapsed = round(time.time() - start, 1)
    buy_count = sum(1 for r in results if r["signal"] == "BUY")
    sell_count = sum(1 for r in results if r["signal"] == "SELL")
    hold_count = sum(1 for r in results if r["signal"] == "HOLD")

    return {
        "results": results,
        "scan_time_seconds": elapsed,
        "tickers_scanned": len(tickers),
        "tickers_failed": errors,
        "buy_count": buy_count,
        "sell_count": sell_count,
        "hold_count": hold_count,
    }


# ── Single-Ticker Detail ─────────────────────────────────────────

async def get_ticker_rainbow(ticker: str) -> dict[str, Any]:
    """Detailed Rainbow Regression analysis for a single ticker.

    Includes full chart data (bands, OHLC, score history, signals)
    for frontend rendering.
    """
    cache_key = f"rainbow:detail:{ticker.upper()}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    from_date = (datetime.now() - timedelta(days=730)).strftime("%Y-%m-%d")
    to_date = datetime.now().strftime("%Y-%m-%d")
    try:
        bars = await asyncio.to_thread(
            massive.get_aggs, ticker.upper(), 1, "day", from_date, to_date, 5000
        )
        if not bars:
            return {"ticker": ticker.upper(), "error": "No bar data available"}
        result = analyze_ticker(
            ticker.upper(), bars,
            include_chart_data=True,
            lookback=DEFAULT_LOOKBACK,
        )
        if not result:
            return {"ticker": ticker.upper(), "error": "Insufficient data for Rainbow analysis"}
        cache.set(cache_key, result, ttl=120)
        return result
    except Exception as e:
        return {"ticker": ticker.upper(), "error": str(e)}
