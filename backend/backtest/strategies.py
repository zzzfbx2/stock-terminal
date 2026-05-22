"""Array-based signal generators for backtesting.

Each function takes full OHLCV numpy arrays and returns a score array
[-100, +100] for every bar. Adapted from the live signal modules in
signals/ but optimised for historical batch computation (no API calls).
"""

import numpy as np


# ─── Technical Indicator Helpers ──────────────────────────────────


def _sma(data: np.ndarray, period: int) -> np.ndarray:
    """Simple moving average (matches signals/rainbow.py)."""
    result = np.full_like(data, np.nan, dtype=float)
    for i in range(period - 1, len(data)):
        result[i] = np.mean(data[i - period + 1 : i + 1])
    return result


def _ema(data: np.ndarray, period: int) -> np.ndarray:
    """Exponential moving average."""
    result = np.full_like(data, np.nan, dtype=float)
    k = 2.0 / (period + 1)
    # Seed with SMA
    first_valid = period - 1
    result[first_valid] = np.mean(data[:period])
    for i in range(first_valid + 1, len(data)):
        result[i] = data[i] * k + result[i - 1] * (1 - k)
    return result


def _rsi(closes: np.ndarray, period: int = 14) -> np.ndarray:
    """RSI using Wilder smoothing."""
    result = np.full(len(closes), np.nan)
    deltas = np.diff(closes)
    gains = np.where(deltas > 0, deltas, 0.0)
    losses = np.where(deltas < 0, -deltas, 0.0)

    if len(gains) < period:
        return result

    avg_gain = np.mean(gains[:period])
    avg_loss = np.mean(losses[:period])

    if avg_loss == 0:
        result[period] = 100.0
    else:
        rs = avg_gain / avg_loss
        result[period] = 100.0 - (100.0 / (1.0 + rs))

    for i in range(period, len(deltas)):
        avg_gain = (avg_gain * (period - 1) + gains[i]) / period
        avg_loss = (avg_loss * (period - 1) + losses[i]) / period
        if avg_loss == 0:
            result[i + 1] = 100.0
        else:
            rs = avg_gain / avg_loss
            result[i + 1] = 100.0 - (100.0 / (1.0 + rs))

    return result


def _macd(
    closes: np.ndarray, fast: int = 12, slow: int = 26, signal: int = 9
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """MACD line, signal line, histogram."""
    ema_fast = _ema(closes, fast)
    ema_slow = _ema(closes, slow)
    macd_line = ema_fast - ema_slow
    signal_line = _ema(np.nan_to_num(macd_line, nan=0.0), signal)
    histogram = macd_line - signal_line
    return macd_line, signal_line, histogram


# ─── Strategy: Rainbow Regression ────────────────────────────────


def rainbow_signals(closes: np.ndarray) -> np.ndarray:
    """Rainbow Regression scores for every bar.

    Uses rolling-window power-law log-regression with sigma-based bands.
    Matches the same math as signals/rainbow.py and analysis/rainbow_scanner.py.

    For each bar with enough history, fits: ln(price) = slope × ln(index) + intercept
    Computes 10 bands at center ± offset × (σ × band_width / 5)
    Score 0-100 = position within bands, converted to [-100, +100]:
        compat_score = -(regression_score - 50) × 2

    Warmup: 50 bars. Rolling window: min(300, available bars).
    """
    from scipy import stats as sp_stats

    n = len(closes)
    scores = np.zeros(n, dtype=float)
    prices = closes.astype(float)

    lookback = 300
    band_width = 2.0
    min_bars = 50

    for i in range(min_bars - 1, n):
        # Use up to `lookback` bars ending at bar i
        eff = min(lookback, i + 1)
        window = prices[i - eff + 1 : i + 1]

        # Guard against non-positive prices
        if window[-1] <= 0 or np.any(window <= 0):
            continue

        seq = np.arange(1, eff + 1, dtype=float)
        X = np.log(seq)
        Y = np.log(np.maximum(window, 1e-10))

        # OLS regression
        slope, intercept, _, _, _ = sp_stats.linregress(X, Y)

        # Predicted log-prices and residual sigma
        predicted = slope * X + intercept
        sigma = float(np.std(Y - predicted, ddof=2))
        band_step = sigma * band_width / 5.0

        if band_step == 0:
            continue

        # Score = position of current bar within lowest to highest band
        # Lowest band (offset=-5) at current bar:
        pred_last = predicted[-1]
        log_lo = pred_last + (-5) * band_step
        log_hi = pred_last + 4 * band_step
        denom = log_hi - log_lo

        if denom == 0:
            continue

        reg_score = (Y[-1] - log_lo) / denom * 100.0
        reg_score = max(0.0, min(100.0, reg_score))

        # Convert to composite-compatible score (-100 to +100)
        # Low regression score (undervalued) → positive (bullish)
        # High regression score (overvalued) → negative (bearish)
        compat = -(reg_score - 50.0) * 2.0
        scores[i] = max(-100.0, min(100.0, compat))

    return scores


# ─── Strategy: Momentum (RSI + MACD + EMA) ───────────────────────


def momentum_signals(closes: np.ndarray) -> np.ndarray:
    """Momentum scores for every bar.

    Adapted from signals/momentum.py compute_momentum_signal().
    RSI(14) + MACD(12,26,9) + EMA(12) vs EMA(26). Warmup: ~26 bars.
    """
    n = len(closes)
    scores = np.zeros(n)

    rsi = _rsi(closes, 14)
    macd_line, signal_line, histogram = _macd(closes, 12, 26, 9)
    ema12 = _ema(closes, 12)
    ema26 = _ema(closes, 26)

    for i in range(26, n):
        score = 0.0

        # ── RSI ──
        if not np.isnan(rsi[i]):
            r = float(rsi[i])
            if r < 30:
                score += 25
            elif r < 40:
                score += 10
            elif r > 70:
                score -= 25
            elif r > 60:
                score -= 10

            # RSI momentum
            if i > 0 and not np.isnan(rsi[i - 1]):
                score += 5 if r > float(rsi[i - 1]) else -5

        # ── MACD ──
        if not np.isnan(macd_line[i]) and not np.isnan(signal_line[i]):
            m = float(macd_line[i])
            s = float(signal_line[i])
            h = float(histogram[i])

            # Crossover
            if i > 0 and not np.isnan(macd_line[i - 1]) and not np.isnan(signal_line[i - 1]):
                prev_m = float(macd_line[i - 1])
                prev_s = float(signal_line[i - 1])
                if m > s and prev_m <= prev_s:
                    score += 20  # bullish crossover
                elif m < s and prev_m >= prev_s:
                    score -= 20  # bearish crossover

            # Histogram momentum
            if i > 0 and not np.isnan(histogram[i - 1]):
                score += 5 if h > float(histogram[i - 1]) else -5

        # ── EMA crossover ──
        if not np.isnan(ema12[i]) and not np.isnan(ema26[i]):
            short_now = float(ema12[i])
            long_now = float(ema26[i])

            if short_now > long_now:
                score += 10
            else:
                score -= 10

            # Golden / Death cross
            if i > 0 and not np.isnan(ema12[i - 1]) and not np.isnan(ema26[i - 1]):
                short_prev = float(ema12[i - 1])
                long_prev = float(ema26[i - 1])
                if short_now > long_now and short_prev <= long_prev:
                    score += 15  # golden cross
                elif short_now < long_now and short_prev >= long_prev:
                    score -= 15  # death cross

        scores[i] = max(-100, min(100, score))

    return scores


# ─── Strategy: Volatility Regime (simplified GARCH) ──────────────


def garch_signals(closes: np.ndarray) -> np.ndarray:
    """Simplified volatility regime scores for every bar.

    Uses rolling realized volatility comparison instead of expensive
    arch_model fitting. Captures the same vol-regime concept from
    signals/garch.py but in O(n) time.
    Warmup: 60 bars.
    """
    n = len(closes)
    scores = np.zeros(n)

    # Log returns
    log_returns = np.diff(np.log(closes))
    log_returns = np.insert(log_returns, 0, 0.0)

    for i in range(60, n):
        # Rolling realized vol (annualised)
        vol_20 = float(np.std(log_returns[i - 19 : i + 1])) * np.sqrt(252)
        vol_60 = float(np.std(log_returns[i - 59 : i + 1])) * np.sqrt(252)

        if vol_60 == 0:
            continue

        score = 0.0

        # Volatility regime
        ratio = vol_20 / vol_60
        if ratio < 0.8:
            score += 30  # low vol = calm = bullish
        elif ratio > 1.2:
            score -= 30  # high vol = fear = bearish

        # Vol trend (expanding vs contracting)
        if i > 0:
            prev_vol_20 = float(np.std(log_returns[i - 20 : i])) * np.sqrt(252)
            if vol_20 > prev_vol_20:
                score -= 20  # vol expanding
            else:
                score += 20  # vol contracting

        scores[i] = max(-100, min(100, score))

    return scores


# ─── Strategy: Gann S/R Proximity ────────────────────────────────


def _gann_levels(price: float, high: float, low: float, step: float = 2.0) -> list[float]:
    """Compute Gann Sq9 level prices. Ported from gann.ts calcAllLevels()."""
    if price <= 0:
        return []

    sqrt_p = np.sqrt(price)
    levels: list[float] = []

    # Degree levels: 360, 720, 1080
    for deg in [360, 720, 1080]:
        offset = (deg / 360.0) * step
        levels.append((sqrt_p + offset) ** 2)
        val = (max(0, sqrt_p - offset)) ** 2
        if val > 0:
            levels.append(val)

    # Multiplier levels: 0.5, 1.0, 1.5
    for mult in [0.5, 1.0, 1.5]:
        levels.append((sqrt_p + mult) ** 2)
        val = (max(0, sqrt_p - mult)) ** 2
        if val > 0:
            levels.append(val)

    # Percentage retracements
    if high > low > 0:
        rng = high - low
        for pct in [25, 37.5, 50, 62.5, 75]:
            levels.append(high - rng * (pct / 100.0))

    return levels


def gann_signals(
    closes: np.ndarray, highs: np.ndarray, lows: np.ndarray
) -> np.ndarray:
    """Gann S/R proximity scores for every bar.

    At each bar, compute Gann levels from rolling 126-bar high/low,
    score based on proximity to nearest support/resistance.
    Warmup: 126 bars.
    """
    n = len(closes)
    scores = np.zeros(n)
    window = 126  # ~6 months

    for i in range(window, n):
        price = float(closes[i])
        period_high = float(np.max(highs[i - window : i + 1]))
        period_low = float(np.min(lows[i - window : i + 1]))

        levels = _gann_levels(price, period_high, period_low)
        if not levels:
            continue

        # Find nearest support and resistance
        supports = [l for l in levels if l < price]
        resistances = [l for l in levels if l >= price]

        sup_dist = ((price - max(supports)) / price * 100) if supports else 100
        res_dist = ((min(resistances) - price) / price * 100) if resistances else 100

        closest_dist = min(sup_dist, res_dist)

        # Proximity strength 0-100
        strength = max(0, min(100, round((1 - closest_dist / 5) * 100)))

        # Score: near support = bullish, near resistance = bearish
        score = 0.0
        if sup_dist < 1.5 and sup_dist < res_dist:
            score = strength * 0.5  # bullish (near support)
        elif res_dist < 1.5 and res_dist < sup_dist:
            score = -strength * 0.5  # bearish (near resistance)

        # Confluence: multiple levels within 1.5% of each other near price
        nearby = [l for l in levels if abs(l - price) / price < 0.05]
        for lev in nearby:
            clustered = [o for o in nearby if o != lev and abs(o - lev) / price < 0.015]
            if len(clustered) >= 1:
                score *= 1.4  # amplify at confluence
                break

        scores[i] = max(-100, min(100, score))

    return scores


# ─── Strategy: Composite ─────────────────────────────────────────


def composite_signals(
    rainbow: np.ndarray, momentum: np.ndarray, garch: np.ndarray
) -> np.ndarray:
    """Weighted average of available strategies.

    Re-weighted since Options Flow is excluded:
    Rainbow 35%, Momentum 35%, GARCH 30%.
    """
    return np.clip(
        rainbow * 0.35 + momentum * 0.35 + garch * 0.30,
        -100,
        100,
    )
