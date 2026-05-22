"""Liquidity Void Detector — Volume Profile + GARCH Convergence Scanner.

Identifies high-probability mean reversion zones by combining:
1. Volume Profile analysis — finds where volume is absent (liquidity voids)
2. GARCH volatility regime — contracting vol = ideal for reversion

Key concepts:
  - POC (Point of Control): price with highest volume — "fair value" magnet
  - Value Area: 70% of total volume bracket (VAH + VAL)
  - HVN (High Volume Node): institutional walls, price consolidates here
  - LVN (Low Volume Node): liquidity voids, price tends to return
  - FVG (Fair Value Gap): candlestick structure gap — unfilled = magnet
"""

import asyncio
import math
import time
from datetime import datetime, timedelta
from typing import Any

import numpy as np

from core.cache import cache
from core.massive_client import massive
from scanner.universe import get_universe


# ─── Volume Profile Builder ──────────────────────────────────────


def build_volume_profile(
    bars: list[dict], num_bins: int = 20
) -> dict[str, Any]:
    """Build a volume profile from OHLCV bars.

    Distributes each bar's volume proportionally across the price bins
    its high-low range overlaps.

    Returns profile dict with bins[], poc, vah, val, etc.
    """
    if len(bars) < 10:
        return {}

    highs = np.array([b["high"] for b in bars], dtype=float)
    lows = np.array([b["low"] for b in bars], dtype=float)
    volumes = np.array([b["volume"] for b in bars], dtype=float)

    period_high = float(np.max(highs))
    period_low = float(np.min(lows))
    price_range = period_high - period_low

    if price_range <= 0:
        return {}

    bin_width = price_range / num_bins
    total_volume = float(np.sum(volumes))

    # Initialize bins
    bins: list[dict[str, Any]] = []
    for j in range(num_bins):
        bin_low = period_low + j * bin_width
        bin_high = bin_low + bin_width
        bins.append({
            "index": j,
            "price_low": round(bin_low, 2),
            "price_high": round(bin_high, 2),
            "price_mid": round((bin_low + bin_high) / 2, 2),
            "volume": 0.0,
        })

    # Distribute volume from each bar to overlapping bins
    for i in range(len(bars)):
        bar_low = float(lows[i])
        bar_high = float(highs[i])
        bar_vol = float(volumes[i])
        bar_range = bar_high - bar_low

        if bar_range <= 0 or bar_vol <= 0:
            continue

        for j in range(num_bins):
            b_low = bins[j]["price_low"]
            b_high = bins[j]["price_high"]

            # Compute overlap between bar range and bin range
            overlap_low = max(bar_low, b_low)
            overlap_high = min(bar_high, b_high)
            overlap = max(0.0, overlap_high - overlap_low)

            if overlap > 0:
                proportion = overlap / bar_range
                bins[j]["volume"] += bar_vol * proportion

    # Round volumes
    for b in bins:
        b["volume"] = round(b["volume"])

    # Find POC (max volume bin)
    max_vol = 0.0
    poc_idx = 0
    for j, b in enumerate(bins):
        if b["volume"] > max_vol:
            max_vol = b["volume"]
            poc_idx = j

    poc_price = bins[poc_idx]["price_mid"]

    # Value Area: 70% of total volume around POC
    va_volume_target = total_volume * 0.70
    va_volume = float(bins[poc_idx]["volume"])
    va_low_idx = poc_idx
    va_high_idx = poc_idx

    while va_volume < va_volume_target and (va_low_idx > 0 or va_high_idx < num_bins - 1):
        expand_low = bins[va_low_idx - 1]["volume"] if va_low_idx > 0 else 0
        expand_high = bins[va_high_idx + 1]["volume"] if va_high_idx < num_bins - 1 else 0

        if expand_low >= expand_high and va_low_idx > 0:
            va_low_idx -= 1
            va_volume += expand_low
        elif va_high_idx < num_bins - 1:
            va_high_idx += 1
            va_volume += expand_high
        else:
            va_low_idx -= 1
            va_volume += expand_low

    val_price = bins[va_low_idx]["price_low"]   # Value Area Low
    vah_price = bins[va_high_idx]["price_high"]  # Value Area High

    # Classify bins: HVN, LVN, normal
    vol_array = np.array([b["volume"] for b in bins], dtype=float)
    mean_vol = float(np.mean(vol_array))
    std_vol = float(np.std(vol_array))

    for j, b in enumerate(bins):
        v = b["volume"]
        if v >= mean_vol + 0.5 * std_vol:
            b["node_type"] = "HVN"
        elif v <= max(mean_vol - 0.5 * std_vol, 0):
            b["node_type"] = "LVN"
        else:
            b["node_type"] = "normal"

        b["is_poc"] = j == poc_idx
        b["in_value_area"] = va_low_idx <= j <= va_high_idx
        b["volume_pct"] = round(v / total_volume * 100, 1) if total_volume > 0 else 0

    return {
        "bins": bins,
        "poc": round(poc_price, 2),
        "poc_volume": round(max_vol),
        "vah": round(vah_price, 2),
        "val": round(val_price, 2),
        "total_volume": round(total_volume),
        "period_high": round(period_high, 2),
        "period_low": round(period_low, 2),
        "num_bins": num_bins,
        "bin_width": round(bin_width, 2),
        "mean_bin_volume": round(mean_vol),
        "std_bin_volume": round(std_vol),
    }


# ─── Liquidity Void Detection ────────────────────────────────────


def detect_liquidity_voids(
    profile: dict, bars: list[dict], current_price: float
) -> list[dict]:
    """Find liquidity voids (LVN zones) in the volume profile.

    Merges adjacent LVN bins into contiguous void zones.
    Computes severity, proximity, age, and direction for each.
    """
    if not profile or "bins" not in profile:
        return []

    bins = profile["bins"]
    mean_vol = profile.get("mean_bin_volume", 0)

    if mean_vol <= 0:
        return []

    # Find LVN bins
    lvn_indices = [b["index"] for b in bins if b["node_type"] == "LVN"]

    if not lvn_indices:
        return []

    # Merge adjacent LVN bins into void zones
    voids: list[dict] = []
    current_zone_start = lvn_indices[0]
    current_zone_end = lvn_indices[0]

    for idx in lvn_indices[1:]:
        if idx == current_zone_end + 1:
            current_zone_end = idx
        else:
            # Close current zone, start new
            voids.append(_build_void(
                bins, current_zone_start, current_zone_end,
                mean_vol, current_price, bars, profile
            ))
            current_zone_start = idx
            current_zone_end = idx

    # Don't forget last zone
    voids.append(_build_void(
        bins, current_zone_start, current_zone_end,
        mean_vol, current_price, bars, profile
    ))

    # Sort by severity × proximity (descending)
    voids.sort(key=lambda v: v["raw_score"], reverse=True)
    return voids


def _build_void(
    bins: list[dict],
    start_idx: int,
    end_idx: int,
    mean_vol: float,
    current_price: float,
    bars: list[dict],
    profile: dict,
) -> dict:
    """Build a void zone dict from a range of LVN bins."""
    zone_bins = bins[start_idx: end_idx + 1]
    zone_low = zone_bins[0]["price_low"]
    zone_high = zone_bins[-1]["price_high"]
    zone_mid = (zone_low + zone_high) / 2
    zone_vol = sum(b["volume"] for b in zone_bins)
    avg_zone_vol = zone_vol / len(zone_bins) if zone_bins else 0

    # Severity: how empty relative to mean (0-100)
    severity = max(0, (1 - avg_zone_vol / mean_vol) * 100) if mean_vol > 0 else 0

    # Proximity: distance from current price to void center (0-100)
    dist_pct = abs(current_price - zone_mid) / current_price * 100
    proximity = max(0, 100 - dist_pct * 20)  # 5% = score 0

    # Direction
    if current_price > zone_high:
        direction = "BELOW"  # void below price → bullish fill target
    elif current_price < zone_low:
        direction = "ABOVE"  # void above price → bearish fill target
    else:
        direction = "AT_VOID"  # price is inside the void

    # Age: estimate when void was created (last time price was in this zone)
    age_days = _estimate_void_age(bars, zone_low, zone_high)

    # POC gravity bonus
    poc_price = profile.get("poc", 0)
    poc_gravity = 0.0
    if direction == "BELOW" and zone_mid < current_price and zone_mid > poc_price:
        pass  # void between us and POC but POC is below void — no pull
    elif direction == "BELOW" and poc_price > zone_mid:
        poc_gravity = 20.0  # POC is above void, pulling price back through
    elif direction == "ABOVE" and poc_price < zone_mid:
        poc_gravity = 20.0  # POC is below void, pulling price back through

    raw_score = severity * 0.4 + proximity * 0.4 + poc_gravity * 0.2

    return {
        "zone_low": round(zone_low, 2),
        "zone_high": round(zone_high, 2),
        "zone_mid": round(zone_mid, 2),
        "zone_volume": round(zone_vol),
        "num_bins": len(zone_bins),
        "severity": round(severity, 1),
        "proximity": round(proximity, 1),
        "distance_pct": round(dist_pct, 2),
        "direction": direction,
        "age_days": age_days,
        "poc_gravity": round(poc_gravity, 1),
        "raw_score": round(raw_score, 1),
    }


def _estimate_void_age(
    bars: list[dict], zone_low: float, zone_high: float
) -> int:
    """Estimate how many trading days since price last visited this zone."""
    for i in range(len(bars) - 1, -1, -1):
        bar_low = bars[i]["low"]
        bar_high = bars[i]["high"]
        # Check if bar overlaps with zone
        if bar_low <= zone_high and bar_high >= zone_low:
            return len(bars) - 1 - i
    return len(bars)


# ─── Fair Value Gap Detection ─────────────────────────────────────


def detect_fair_value_gaps(bars: list[dict], lookback: int = 60) -> list[dict]:
    """Detect unfilled Fair Value Gaps in candlestick structure.

    Bullish FVG: bars[i-1].high < bars[i+1].low  (gap up, void below)
    Bearish FVG: bars[i-1].low > bars[i+1].high  (gap down, void above)
    """
    if len(bars) < 3:
        return []

    start_idx = max(0, len(bars) - lookback)
    fvgs: list[dict] = []
    current_price = bars[-1]["close"]

    for i in range(start_idx + 1, len(bars) - 1):
        prev_high = bars[i - 1]["high"]
        prev_low = bars[i - 1]["low"]
        next_high = bars[i + 1]["high"]
        next_low = bars[i + 1]["low"]

        # Bullish FVG: gap up (void below current move)
        if prev_high < next_low:
            gap_low = prev_high
            gap_high = next_low
            gap_mid = (gap_low + gap_high) / 2

            # Check if filled: did price return to this zone after creation?
            filled = False
            for j in range(i + 2, len(bars)):
                if bars[j]["low"] <= gap_high:
                    filled = True
                    break

            if not filled:
                age_days = len(bars) - 1 - i
                dist_pct = abs(current_price - gap_mid) / current_price * 100
                fvgs.append({
                    "gap_low": round(gap_low, 2),
                    "gap_high": round(gap_high, 2),
                    "gap_mid": round(gap_mid, 2),
                    "gap_size_pct": round((gap_high - gap_low) / gap_mid * 100, 2),
                    "direction": "BULLISH",
                    "age_days": age_days,
                    "distance_pct": round(dist_pct, 2),
                    "filled": False,
                })

        # Bearish FVG: gap down (void above current move)
        if prev_low > next_high:
            gap_low = next_high
            gap_high = prev_low
            gap_mid = (gap_low + gap_high) / 2

            # Check if filled
            filled = False
            for j in range(i + 2, len(bars)):
                if bars[j]["high"] >= gap_low:
                    filled = True
                    break

            if not filled:
                age_days = len(bars) - 1 - i
                dist_pct = abs(current_price - gap_mid) / current_price * 100
                fvgs.append({
                    "gap_low": round(gap_low, 2),
                    "gap_high": round(gap_high, 2),
                    "gap_mid": round(gap_mid, 2),
                    "gap_size_pct": round((gap_high - gap_low) / gap_mid * 100, 2),
                    "direction": "BEARISH",
                    "age_days": age_days,
                    "distance_pct": round(dist_pct, 2),
                    "filled": False,
                })

    # Sort by distance (closest first)
    fvgs.sort(key=lambda f: f["distance_pct"])
    return fvgs


# ─── GARCH Volatility Regime ─────────────────────────────────────


def compute_volatility_regime(closes: np.ndarray) -> dict[str, Any]:
    """Compute GARCH-style volatility regime from closing prices.

    Reuses the simplified 20d/60d rolling realized vol concept from
    backtest/strategies.py garch_signals(). Returns regime classification
    and trend direction.
    """
    n = len(closes)
    if n < 61:
        return {
            "vol_20d": 0, "vol_60d": 0, "ratio": 1.0,
            "regime": "unknown", "trend": "unknown", "garch_score": 0,
        }

    log_returns = np.diff(np.log(closes))

    vol_20 = float(np.std(log_returns[-20:])) * math.sqrt(252)
    vol_60 = float(np.std(log_returns[-60:])) * math.sqrt(252)

    ratio = vol_20 / vol_60 if vol_60 > 0 else 1.0

    if ratio < 0.8:
        regime = "contracting"
    elif ratio > 1.2:
        regime = "expanding"
    else:
        regime = "normal"

    # Vol trend: compare current 20d vol to previous 20d vol
    prev_vol_20 = float(np.std(log_returns[-40:-20])) * math.sqrt(252) if n > 80 else vol_20
    trend = "decreasing" if vol_20 < prev_vol_20 else "increasing"

    # Score (same logic as garch_signals)
    score = 0.0
    if ratio < 0.8:
        score += 30  # calm = bullish
    elif ratio > 1.2:
        score -= 30  # fear = bearish
    if vol_20 < prev_vol_20:
        score += 20  # contracting
    else:
        score -= 20  # expanding

    return {
        "vol_20d": round(vol_20 * 100, 1),   # as percentage
        "vol_60d": round(vol_60 * 100, 1),
        "ratio": round(ratio, 3),
        "regime": regime,
        "trend": trend,
        "garch_score": round(max(-100, min(100, score)), 1),
    }


# ─── Probability Scorer ──────────────────────────────────────────


def score_void(void: dict, garch: dict) -> dict:
    """Score a void zone with GARCH multiplier and age decay.

    Returns the void dict updated with final_score and classification.
    """
    raw = void["raw_score"]

    # GARCH multiplier
    regime = garch.get("regime", "normal")
    if regime == "contracting":
        garch_mult = 1.5
    elif regime == "expanding":
        garch_mult = 0.6
    else:
        garch_mult = 1.0

    # Age multiplier
    age = void.get("age_days", 30)
    if age <= 10:
        age_mult = 1.2
    elif age <= 30:
        age_mult = 1.0
    else:
        age_mult = 0.8

    final_score = min(100, raw * garch_mult * age_mult)

    # Classify
    if final_score >= 70:
        classification = "HIGH_PROBABILITY"
    elif final_score >= 50:
        classification = "MODERATE"
    else:
        classification = "LOW"

    void["final_score"] = round(final_score, 1)
    void["classification"] = classification
    void["garch_multiplier"] = round(garch_mult, 2)
    void["age_multiplier"] = round(age_mult, 2)
    return void


# ─── Per-Ticker Analysis ─────────────────────────────────────────


def analyze_ticker(
    ticker: str, bars: list[dict], include_bins: bool = False
) -> dict[str, Any] | None:
    """Full volume profile + liquidity void analysis for a single ticker.

    Returns analysis dict or None if not enough data.
    """
    if len(bars) < 65:
        return None

    closes = np.array([b["close"] for b in bars], dtype=float)
    current_price = float(closes[-1])

    if current_price <= 0:
        return None

    # Use last 60 trading days for profile (or all if less)
    profile_bars = bars[-60:] if len(bars) > 60 else bars

    # 1. Build volume profile
    profile = build_volume_profile(profile_bars, num_bins=20)
    if not profile:
        return None

    # 2. Detect liquidity voids
    voids = detect_liquidity_voids(profile, profile_bars, current_price)

    # 3. Detect fair value gaps
    fvgs = detect_fair_value_gaps(profile_bars, lookback=60)

    # 4. GARCH regime
    garch = compute_volatility_regime(closes)

    # 5. Score all voids with GARCH multiplier
    for v in voids:
        score_void(v, garch)

    # Re-sort by final_score
    voids.sort(key=lambda v: v.get("final_score", 0), reverse=True)

    # 6. Generate trade setups from top voids
    trade_setups = _generate_trade_setups(voids, profile, current_price)

    # Top void score for scanning
    top_score = voids[0]["final_score"] if voids else 0.0

    result: dict[str, Any] = {
        "ticker": ticker,
        "price": round(current_price, 2),
        "poc": profile["poc"],
        "vah": profile["vah"],
        "val": profile["val"],
        "total_volume": profile["total_volume"],
        "void_count": len(voids),
        "fvg_count": len(fvgs),
        "top_void_score": round(top_score, 1),
        "top_void_direction": voids[0]["direction"] if voids else "NONE",
        "garch_regime": garch["regime"],
        "garch_trend": garch["trend"],
        "garch_score": garch["garch_score"],
        "vol_20d": garch["vol_20d"],
        "vol_60d": garch["vol_60d"],
        "vol_ratio": garch["ratio"],
        "voids": voids,
        "fvgs": fvgs,
        "trade_setups": trade_setups,
    }

    if include_bins:
        result["profile_bins"] = profile["bins"]
        result["period_high"] = profile["period_high"]
        result["period_low"] = profile["period_low"]
        result["bin_width"] = profile["bin_width"]

    return result


def _generate_trade_setups(
    voids: list[dict], profile: dict, current_price: float
) -> list[dict]:
    """Generate trade setups from scored voids."""
    setups: list[dict] = []
    poc = profile.get("poc", current_price)

    for v in voids[:3]:  # Top 3 voids max
        if v.get("final_score", 0) < 30:
            continue

        direction = v["direction"]
        zone_mid = v["zone_mid"]
        zone_low = v["zone_low"]
        zone_high = v["zone_high"]

        if direction == "BELOW":
            # Void below price → LONG entry at void zone
            entry = zone_mid
            stop = zone_low - (zone_high - zone_low) * 0.5  # half zone below
            target = poc if poc > entry else current_price
            side = "LONG"
        elif direction == "ABOVE":
            # Void above price → SHORT entry at void zone
            entry = zone_mid
            stop = zone_high + (zone_high - zone_low) * 0.5  # half zone above
            target = poc if poc < entry else current_price
            side = "SHORT"
        else:
            # Price is at void — direction depends on POC
            if poc > current_price:
                side = "LONG"
                entry = current_price
                stop = zone_low - (zone_high - zone_low) * 0.5
                target = poc
            else:
                side = "SHORT"
                entry = current_price
                stop = zone_high + (zone_high - zone_low) * 0.5
                target = poc

        risk = abs(entry - stop)
        reward = abs(target - entry)
        rr = round(reward / risk, 1) if risk > 0 else 0

        setups.append({
            "side": side,
            "entry": round(entry, 2),
            "stop": round(stop, 2),
            "target": round(target, 2),
            "risk": round(risk, 2),
            "reward": round(reward, 2),
            "rr_ratio": rr,
            "void_score": v.get("final_score", 0),
            "classification": v.get("classification", "LOW"),
            "basis": f"Void ${v['zone_low']:.0f}-${v['zone_high']:.0f} → POC ${poc:.0f}",
        })

    return setups


# ─── Universe Scanner (Orchestrator) ─────────────────────────────


async def scan_voids(
    universe: str = "all",
    min_score: float = 40.0,
    max_concurrent: int = 10,
) -> dict[str, Any]:
    """Scan the universe for tickers with high-probability liquidity voids.

    Fetches bars, runs volume profile + GARCH analysis on each ticker,
    filters by min_score threshold, returns sorted by top void score.
    Cached for 300s.
    """
    cache_key = f"voids:scan:{universe}:{min_score}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    start = time.time()
    tickers = get_universe(universe)

    # Fetch bars for all tickers (reuse bars:6m cache)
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

    bar_tasks = [fetch_bars(t) for t in tickers]
    bar_results = await asyncio.gather(*bar_tasks, return_exceptions=True)

    # Analyze all tickers in thread pool
    bars_map: dict[str, list[dict]] = {}
    for result in bar_results:
        if isinstance(result, tuple):
            ticker, bars = result
            if bars:
                bars_map[ticker] = bars

    def analyze_all() -> list[dict]:
        results: list[dict] = []
        for ticker, bars in bars_map.items():
            try:
                analysis = analyze_ticker(ticker, bars, include_bins=False)
                if analysis and analysis["top_void_score"] >= min_score:
                    results.append(analysis)
            except Exception:
                continue
        return results

    all_analyses = await asyncio.to_thread(analyze_all)

    # Sort by top void score descending
    all_analyses.sort(key=lambda a: a["top_void_score"], reverse=True)

    elapsed = round(time.time() - start, 1)
    high_prob_count = sum(
        1 for a in all_analyses
        if any(v.get("classification") == "HIGH_PROBABILITY" for v in a.get("voids", []))
    )

    response = {
        "tickers": all_analyses,
        "scan_time_seconds": elapsed,
        "tickers_scanned": len(tickers),
        "tickers_with_voids": len(all_analyses),
        "high_prob_count": high_prob_count,
        "universe": universe,
        "min_score": min_score,
    }

    cache.set(cache_key, response, ttl=300)
    return response


async def get_ticker_detail(ticker: str) -> dict[str, Any]:
    """Get full volume profile + void analysis for a single ticker.

    Includes profile_bins[] for chart rendering. Cached 300s.
    """
    cache_key = f"voids:detail:{ticker}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    start = time.time()

    # Fetch bars
    bars_cache_key = f"bars:6m:{ticker}"
    bars = cache.get(bars_cache_key)
    if not bars:
        from_date = (datetime.now() - timedelta(days=365)).strftime("%Y-%m-%d")
        to_date = datetime.now().strftime("%Y-%m-%d")
        try:
            bars = await asyncio.to_thread(
                massive.get_aggs, ticker, 1, "day", from_date, to_date, 5000
            )
            if bars:
                cache.set(bars_cache_key, bars, ttl=300)
        except Exception:
            bars = []

    if not bars:
        return {"error": f"No data for {ticker}", "ticker": ticker}

    analysis = await asyncio.to_thread(
        analyze_ticker, ticker, bars, True
    )

    if not analysis:
        return {
            "error": "Not enough data (need >= 65 bars)",
            "ticker": ticker,
        }

    elapsed = round(time.time() - start, 1)
    analysis["analysis_time_seconds"] = elapsed

    cache.set(cache_key, analysis, ttl=300)
    return analysis
