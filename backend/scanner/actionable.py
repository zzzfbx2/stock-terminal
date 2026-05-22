"""Actionable scanner engine.

Scans NASDAQ-100 / DOW-30 stocks and produces trade plans with concrete
entry, stop-loss, targets, position sizing, and confluence scoring.
Reuses array-based signal functions from backtest/strategies.py.
"""

import asyncio
import time
from datetime import datetime, timedelta
from typing import Any

import numpy as np

from backtest.strategies import (
    _gann_levels,
    _sma,
    composite_signals,
    gann_signals,
    garch_signals,
    momentum_signals,
    rainbow_signals,
)
from core.cache import cache
from core.massive_client import massive
from scanner.universe import get_universe


# ─── Technical Helpers ───────────────────────────────────────────


def _atr(highs: np.ndarray, lows: np.ndarray, closes: np.ndarray, period: int = 14) -> np.ndarray:
    """Average True Range."""
    n = len(closes)
    tr = np.zeros(n)
    tr[0] = highs[0] - lows[0]
    for i in range(1, n):
        tr[i] = max(
            highs[i] - lows[i],
            abs(highs[i] - closes[i - 1]),
            abs(lows[i] - closes[i - 1]),
        )
    return _sma(tr, period)


def _swing_low(lows: np.ndarray, lookback: int = 10) -> float:
    """Lowest low in the last `lookback` bars."""
    if len(lows) < lookback:
        return float(np.min(lows))
    return float(np.min(lows[-lookback:]))


def _swing_high(highs: np.ndarray, lookback: int = 10) -> float:
    """Highest high in the last `lookback` bars."""
    if len(highs) < lookback:
        return float(np.max(highs))
    return float(np.max(highs[-lookback:]))


# ─── Confluence Scoring ──────────────────────────────────────────


def _confluence_score(
    rainbow_score: float,
    momentum_score: float,
    garch_score: float,
    gann_score: float,
    is_buy: bool,
) -> float:
    """Compute confluence score 0-10 based on strategy agreement.

    For BUY: positive scores contribute.  For SELL: negative scores contribute.
    """
    scores = [rainbow_score, momentum_score, garch_score, gann_score]
    total = 0.0
    for s in scores:
        if is_buy:
            total += 2.5 if s > 0 else (1.0 if s == 0 else 0.0)
        else:
            total += 2.5 if s < 0 else (1.0 if s == 0 else 0.0)
    return round(min(10.0, total), 1)


# ─── Trade Plan Builder ─────────────────────────────────────────


def compute_trade_plan(
    ticker: str,
    bars: list[dict],
    risk_per_trade: float = 500.0,
    snapshot: dict | None = None,
) -> dict | None:
    """Compute a full trade plan for a single ticker.

    Returns None if not enough data or no actionable signal.
    """
    if len(bars) < 65:  # Minimum for GARCH (60-bar warmup)
        return None

    # Extract numpy arrays
    closes = np.array([b["close"] for b in bars], dtype=float)
    highs = np.array([b["high"] for b in bars], dtype=float)
    lows = np.array([b["low"] for b in bars], dtype=float)

    # Current values
    price = float(closes[-1])
    if price <= 0:
        return None

    # ── Compute all signals (last bar) ──────────────────────────
    try:
        rb = rainbow_signals(closes)
        mom = momentum_signals(closes)
        gar = garch_signals(closes)
        gan = gann_signals(closes, highs, lows)
        comp = composite_signals(rb, mom, gar)
    except Exception:
        return None

    rb_score = float(rb[-1])
    mom_score = float(mom[-1])
    gar_score = float(gar[-1])
    gan_score = float(gan[-1])
    comp_score = float(comp[-1])

    # ── Determine action ────────────────────────────────────────
    if comp_score > 10:
        is_buy = True
        if comp_score >= 40:
            action = "STRONG_BUY"
        else:
            action = "BUY"
    elif comp_score < -10:
        is_buy = False
        if comp_score <= -40:
            action = "STRONG_SELL"
        else:
            action = "SELL"
    else:
        return None  # HOLD — not actionable

    # ── Confluence ──────────────────────────────────────────────
    confluence = _confluence_score(rb_score, mom_score, gar_score, gan_score, is_buy)

    # ── ATR for volatility-adaptive stops ───────────────────────
    atr_arr = _atr(highs, lows, closes, 14)
    atr_val = float(atr_arr[-1]) if not np.isnan(atr_arr[-1]) else float(price * 0.02)

    # ── Gann S/R levels ─────────────────────────────────────────
    window = min(126, len(closes) - 1)
    period_high = float(np.max(highs[-window:]))
    period_low = float(np.min(lows[-window:]))
    gann_lvls = _gann_levels(price, period_high, period_low)
    gann_supports = sorted([l for l in gann_lvls if l < price], reverse=True)
    gann_resistances = sorted([l for l in gann_lvls if l >= price])

    # ── Swing levels ────────────────────────────────────────────
    sw_low = _swing_low(lows, 10)
    sw_high = _swing_high(highs, 10)

    # ── Build stop / targets ────────────────────────────────────
    entry = price

    if is_buy:
        # Stop candidates
        atr_stop = price - 2.0 * atr_val
        gann_stop = gann_supports[0] if gann_supports else atr_stop
        swing_stop = sw_low

        candidates = [atr_stop, gann_stop, swing_stop]
        # Pick the tightest stop that's >= 1.5% away from entry
        min_stop = price * 0.985
        valid_stops = [s for s in candidates if s <= min_stop]
        if valid_stops:
            final_stop = max(valid_stops)  # tightest (closest to price but still far enough)
        else:
            # All too tight — use the lowest (widest)
            final_stop = min(candidates)

        # Describe stop basis
        stop_basis_parts = []
        if abs(final_stop - atr_stop) / price < 0.005:
            stop_basis_parts.append("ATR(14)")
        if gann_supports and abs(final_stop - gann_supports[0]) / price < 0.005:
            stop_basis_parts.append("Gann S1")
        if abs(final_stop - sw_low) / price < 0.005:
            stop_basis_parts.append("Swing Low")
        stop_basis = " + ".join(stop_basis_parts) if stop_basis_parts else "ATR(14)"

        risk = entry - final_stop
        if risk <= 0:
            risk = atr_val

        # Targets
        t1_price = gann_resistances[0] if gann_resistances else entry + 1.5 * risk
        t2_price = entry + 2.0 * risk
        t3_price = entry + 3.0 * risk

    else:
        # SHORT stops (above entry)
        atr_stop = price + 2.0 * atr_val
        gann_stop = gann_resistances[0] if gann_resistances else atr_stop
        swing_stop = sw_high

        candidates = [atr_stop, gann_stop, swing_stop]
        max_stop = price * 1.015
        valid_stops = [s for s in candidates if s >= max_stop]
        if valid_stops:
            final_stop = min(valid_stops)  # tightest above
        else:
            final_stop = max(candidates)

        stop_basis_parts = []
        if abs(final_stop - atr_stop) / price < 0.005:
            stop_basis_parts.append("ATR(14)")
        if gann_resistances and abs(final_stop - gann_resistances[0]) / price < 0.005:
            stop_basis_parts.append("Gann R1")
        if abs(final_stop - sw_high) / price < 0.005:
            stop_basis_parts.append("Swing High")
        stop_basis = " + ".join(stop_basis_parts) if stop_basis_parts else "ATR(14)"

        risk = final_stop - entry
        if risk <= 0:
            risk = atr_val

        # Targets (below entry for shorts)
        t1_price = gann_supports[0] if gann_supports else entry - 1.5 * risk
        t2_price = entry - 2.0 * risk
        t3_price = entry - 3.0 * risk

    # ── R:R and sizing ──────────────────────────────────────────
    stop_pct = round(abs(entry - final_stop) / entry * 100, 2)
    risk_per_share = abs(entry - final_stop)

    targets = []
    for i, tp in enumerate([t1_price, t2_price, t3_price], 1):
        pct = round((tp - entry) / entry * 100, 2) if is_buy else round((entry - tp) / entry * 100, 2)
        rr = round(abs(tp - entry) / risk, 1) if risk > 0 else 0.0
        targets.append({"label": f"T{i}", "price": round(tp, 2), "pct": pct, "rr": rr})

    shares = int(risk_per_trade / risk_per_share) if risk_per_share > 0 else 0

    # ── Snapshot data ───────────────────────────────────────────
    change_pct = snapshot.get("change_percent", 0.0) if snapshot else 0.0
    volume = snapshot.get("volume", 0) if snapshot else 0

    return {
        "ticker": ticker,
        "price": round(price, 2),
        "action": action,
        "confluence_score": confluence,
        "signals": {
            "rainbow": round(rb_score, 1),
            "momentum": round(mom_score, 1),
            "garch": round(gar_score, 1),
            "gann": round(gan_score, 1),
            "composite": round(comp_score, 1),
        },
        "entry": round(entry, 2),
        "stop_loss": round(final_stop, 2),
        "stop_pct": stop_pct,
        "stop_basis": stop_basis,
        "targets": targets,
        "shares": shares,
        "risk_per_share": round(risk_per_share, 2),
        "atr": round(atr_val, 2),
        "change_pct": round(change_pct, 2),
        "volume": volume,
    }


# ─── Universe Scanner (Orchestrator) ────────────────────────────


async def scan_universe(
    universe: str = "all",
    risk_per_trade: float = 500.0,
    max_concurrent: int = 10,
) -> dict[str, Any]:
    """Scan the entire universe and return actionable trade plans."""

    cache_key = f"actionable:{universe}:{risk_per_trade}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    start = time.time()
    tickers = get_universe(universe)

    # Step 1: Fetch all snapshots (1 API call) for current price / change / volume
    snapshot_map: dict[str, dict] = {}
    try:
        all_snaps = await asyncio.to_thread(massive.get_all_snapshots)
        for s in all_snaps:
            t = s.get("ticker", "")
            if t in tickers:
                snapshot_map[t] = s
    except Exception:
        pass

    # Step 2: Fetch 6-month bars for each ticker (batched with semaphore)
    sem = asyncio.Semaphore(max_concurrent)
    from_date = (datetime.now() - timedelta(days=365)).strftime("%Y-%m-%d")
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

    # Fetch all bars concurrently
    bar_tasks = [fetch_bars(t) for t in tickers]
    bar_results = await asyncio.gather(*bar_tasks, return_exceptions=True)

    # Step 3: Compute trade plans (CPU-bound, run in thread pool)
    plans: list[dict] = []
    errors = 0

    def compute_all() -> tuple[list[dict], int]:
        _plans: list[dict] = []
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
                plan = compute_trade_plan(
                    ticker, bars, risk_per_trade, snapshot_map.get(ticker)
                )
                if plan:
                    _plans.append(plan)
            except Exception:
                _errors += 1
        return _plans, _errors

    plans, errors = await asyncio.to_thread(compute_all)

    # Sort by confluence score descending, then by absolute composite score
    plans.sort(key=lambda p: (p["confluence_score"], abs(p["signals"]["composite"])), reverse=True)

    elapsed = round(time.time() - start, 1)

    buy_count = sum(1 for p in plans if p["action"] in ("BUY", "STRONG_BUY"))
    sell_count = sum(1 for p in plans if p["action"] in ("SELL", "STRONG_SELL"))

    response = {
        "results": plans,
        "scan_time_seconds": elapsed,
        "tickers_scanned": len(tickers),
        "tickers_with_signal": len(plans),
        "tickers_failed": errors,
        "buy_count": buy_count,
        "sell_count": sell_count,
        "universe": universe,
        "risk_per_trade": risk_per_trade,
    }

    cache.set(cache_key, response, ttl=300)
    return response
