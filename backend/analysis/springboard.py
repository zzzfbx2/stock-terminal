"""Springboard Scanner — Month-low bounce + week-high breakout detector.

BUY signal: stock's recent low is within 2% of the previous calendar month's
low AND the latest close is above the previous week's high.

SELL signal (mirror): stock's recent high is within 2% of the previous calendar
month's high AND the latest close is below the previous week's low.

Scoring (0-100):
  - Bounce proximity  (33 pts): closer to monthly level = higher
  - Breakout strength (33 pts): further past weekly level = higher
  - Volume ratio      (34 pts): above-average volume = higher
"""

import asyncio
import logging
import time
from datetime import datetime, timedelta
from typing import Any

import numpy as np

from core.cache import cache
from core.massive_client import massive
from scanner.universe import get_universe

logger = logging.getLogger("analysis.springboard")

# ── Proximity threshold (%) ──────────────────────────────────────
BOUNCE_THRESHOLD_PCT = 2.0
# Number of recent bars to look for the bounce
RECENT_BARS = 3


# ── Helpers ──────────────────────────────────────────────────────

def _bar_date(bar: dict) -> datetime:
    """Convert a bar's timestamp (epoch ms) to a date."""
    return datetime.fromtimestamp(bar["timestamp"] / 1000)


def _prev_month_range(ref: datetime) -> tuple[int, int]:
    """Return (year, month) for the calendar month before *ref*."""
    if ref.month == 1:
        return ref.year - 1, 12
    return ref.year, ref.month - 1


def _prev_iso_week(ref: datetime) -> tuple[int, int]:
    """Return (iso_year, iso_week) for the week before *ref*'s week."""
    iso_year, iso_week, _ = ref.isocalendar()
    if iso_week == 1:
        # Go to last week of previous year
        prev = ref - timedelta(days=7)
        return prev.isocalendar()[:2]
    return iso_year, iso_week - 1


def _filter_prev_month_bars(bars: list[dict], ref: datetime) -> list[dict]:
    """Return bars whose date falls in the previous calendar month."""
    py, pm = _prev_month_range(ref)
    result = []
    for b in bars:
        d = _bar_date(b)
        if d.year == py and d.month == pm:
            result.append(b)
    return result


def _filter_prev_week_bars(bars: list[dict], ref: datetime) -> list[dict]:
    """Return bars whose date falls in the previous ISO week."""
    py, pw = _prev_iso_week(ref)
    result = []
    for b in bars:
        d = _bar_date(b)
        iy, iw, _ = d.isocalendar()
        if iy == py and iw == pw:
            result.append(b)
    return result


def _volume_ratio(bars: list[dict], lookback: int = 20) -> float:
    """Current bar volume / average volume over last *lookback* bars."""
    if len(bars) < lookback:
        return 1.0
    volumes = [b["volume"] for b in bars[-lookback:]]
    avg_vol = float(np.mean(volumes))
    if avg_vol <= 0:
        return 1.0
    return float(bars[-1]["volume"] / avg_vol)


# ── Per-ticker Analysis ──────────────────────────────────────────

def analyze_ticker(ticker: str, bars: list[dict]) -> dict | None:
    """Analyze a single ticker for springboard setups.

    Returns a result dict if a BUY or SELL signal is found, else None.
    """
    if len(bars) < 45:
        return None

    # Reference date from the last bar (handles weekends/holidays)
    ref = _bar_date(bars[-1])

    # ── Previous month levels ─────────────────────────────────
    pm_bars = _filter_prev_month_bars(bars, ref)
    if not pm_bars:
        return None
    prev_month_low = min(b["low"] for b in pm_bars)
    prev_month_high = max(b["high"] for b in pm_bars)

    # ── Previous week levels ──────────────────────────────────
    pw_bars = _filter_prev_week_bars(bars, ref)
    if not pw_bars:
        return None
    prev_week_high = max(b["high"] for b in pw_bars)
    prev_week_low = min(b["low"] for b in pw_bars)

    # ── Current state ─────────────────────────────────────────
    current_close = bars[-1]["close"]
    recent = bars[-RECENT_BARS:]
    recent_low = min(b["low"] for b in recent)
    recent_high = max(b["high"] for b in recent)

    # ── BUY check ─────────────────────────────────────────────
    buy_bounce_pct = (
        (recent_low - prev_month_low) / prev_month_low * 100
        if prev_month_low > 0 else 999.0
    )
    buy_bounce_hit = buy_bounce_pct <= BOUNCE_THRESHOLD_PCT
    buy_breakout = current_close > prev_week_high
    buy_breakout_pct = (
        (current_close - prev_week_high) / prev_week_high * 100
        if prev_week_high > 0 else 0.0
    )
    is_buy = buy_bounce_hit and buy_breakout

    # ── SELL check ────────────────────────────────────────────
    sell_bounce_pct = (
        (prev_month_high - recent_high) / prev_month_high * 100
        if prev_month_high > 0 else 999.0
    )
    sell_bounce_hit = sell_bounce_pct <= BOUNCE_THRESHOLD_PCT
    sell_breakdown = current_close < prev_week_low
    sell_breakdown_pct = (
        (prev_week_low - current_close) / prev_week_low * 100
        if prev_week_low > 0 else 0.0
    )
    is_sell = sell_bounce_hit and sell_breakdown

    if not is_buy and not is_sell:
        return None

    # ── Scoring ───────────────────────────────────────────────
    vol_ratio = _volume_ratio(bars)

    if is_buy:
        signal = "BUY"
        bounce_proximity = max(0.0, buy_bounce_pct)
        breakout_strength = max(0.0, buy_breakout_pct)
    else:
        signal = "SELL"
        bounce_proximity = max(0.0, sell_bounce_pct)
        breakout_strength = max(0.0, sell_breakdown_pct)

    # Bounce component: 0% dist → 33 pts, 2% dist → 0 pts
    bounce_score = max(0.0, 33.0 * (1.0 - bounce_proximity / BOUNCE_THRESHOLD_PCT))

    # Breakout component: 0% → 0 pts, 3%+ → 33 pts
    breakout_score = min(33.0, breakout_strength * 11.0)

    # Volume component: 1.0× → 0 pts, 2.0×+ → 34 pts
    vol_score = min(34.0, max(0.0, (vol_ratio - 1.0) * 34.0))

    springboard_score = round(
        min(100.0, max(0.0, bounce_score + breakout_score + vol_score)),
        1,
    )

    # Quality grade
    if springboard_score >= 80:
        setup_quality = "A+"
    elif springboard_score >= 60:
        setup_quality = "A"
    elif springboard_score >= 40:
        setup_quality = "B"
    else:
        setup_quality = "C"

    return {
        "ticker": ticker,
        "signal": signal,
        "current_close": round(current_close, 2),
        "prev_month_low": round(prev_month_low, 2),
        "prev_month_high": round(prev_month_high, 2),
        "prev_week_high": round(prev_week_high, 2),
        "prev_week_low": round(prev_week_low, 2),
        "bounce_proximity": round(bounce_proximity, 2),
        "breakout_strength": round(breakout_strength, 2),
        "volume_ratio": round(vol_ratio, 2),
        "springboard_score": springboard_score,
        "setup_quality": setup_quality,
    }


# ── Universe Scan Orchestrator ───────────────────────────────────

async def scan_springboard(
    universe: str = "all",
    max_concurrent: int = 10,
) -> dict[str, Any]:
    """Scan the full universe for springboard setups.

    Returns results sorted by springboard_score descending.
    """
    cache_key = f"springboard:{universe}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    start = time.time()
    tickers = get_universe(universe)

    sem = asyncio.Semaphore(max_concurrent)
    from_date = (datetime.now() - timedelta(days=180)).strftime("%Y-%m-%d")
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

    # Compute in thread pool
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
                analysis = analyze_ticker(ticker, bars)
                if analysis:
                    _results.append(analysis)
            except Exception as e:
                logger.debug("Error analyzing %s: %s", ticker, e)
                _errors += 1
        return _results, _errors

    results, errors = await asyncio.to_thread(compute_all)

    # Sort by score descending
    results.sort(key=lambda r: r["springboard_score"], reverse=True)

    elapsed = round(time.time() - start, 1)
    buy_count = sum(1 for r in results if r["signal"] == "BUY")
    sell_count = sum(1 for r in results if r["signal"] == "SELL")

    response = {
        "results": results,
        "scan_time_seconds": elapsed,
        "tickers_scanned": len(tickers),
        "tickers_with_signal": len(results),
        "tickers_failed": errors,
        "buy_count": buy_count,
        "sell_count": sell_count,
        "universe": universe,
    }

    cache.set(cache_key, response, ttl=300)
    return response


# ── Single-Ticker Detail ─────────────────────────────────────────

async def get_ticker_springboard(ticker: str) -> dict[str, Any]:
    """Analyze a single ticker for springboard setup."""
    from_date = (datetime.now() - timedelta(days=180)).strftime("%Y-%m-%d")
    to_date = datetime.now().strftime("%Y-%m-%d")
    try:
        bars = await asyncio.to_thread(
            massive.get_aggs, ticker.upper(), 1, "day", from_date, to_date, 5000
        )
        if not bars:
            return {"ticker": ticker.upper(), "error": "No bar data available"}
        result = analyze_ticker(ticker.upper(), bars)
        if not result:
            return {"ticker": ticker.upper(), "error": "No springboard signal detected"}
        return result
    except Exception as e:
        return {"ticker": ticker.upper(), "error": str(e)}
