"""GARCH(1,1) volatility model for signal generation.

Compares GARCH-predicted realized volatility against current implied volatility
from the options chain to generate buy/sell signals.
"""

import numpy as np
import pandas as pd
from arch import arch_model

from signals.models import SignalResult, SignalType, score_to_signal


def compute_garch_signal(
    closes: list[float],
    current_iv: float | None = None,
    window: int = 252,
) -> SignalResult:
    """Generate a GARCH-based signal.

    Args:
        closes: Historical closing prices (newest last), minimum 60 data points.
        current_iv: Current implied volatility from options (annualized, 0-1 scale).
        window: Lookback window for the model.
    """
    if len(closes) < 60:
        return SignalResult(
            name="GARCH",
            score=0,
            signal=SignalType.NEUTRAL,
            details={"error": "insufficient data"},
        )

    prices = pd.Series(closes[-window:])
    returns = prices.pct_change().dropna() * 100  # percentage returns

    try:
        model = arch_model(returns, vol="Garch", p=1, q=1, dist="normal")
        result = model.fit(disp="off", show_warning=False)

        # Forecast 1-step ahead volatility
        forecast = result.forecast(horizon=1)
        predicted_var = forecast.variance.iloc[-1, 0]
        predicted_daily_vol = np.sqrt(predicted_var) / 100
        predicted_annual_vol = predicted_daily_vol * np.sqrt(252)

        # Current realized vol (20-day rolling)
        recent_returns = returns.iloc[-20:] / 100
        realized_vol = recent_returns.std() * np.sqrt(252)

        # Volatility regime
        long_vol = (returns / 100).std() * np.sqrt(252)
        vol_regime = "high" if predicted_annual_vol > long_vol * 1.2 else (
            "low" if predicted_annual_vol < long_vol * 0.8 else "normal"
        )

        details = {
            "predicted_annual_vol": round(float(predicted_annual_vol), 4),
            "realized_vol_20d": round(float(realized_vol), 4),
            "long_term_vol": round(float(long_vol), 4),
            "vol_regime": vol_regime,
            "model_params": {
                "omega": round(float(result.params.get("omega", 0)), 6),
                "alpha": round(float(result.params.get("alpha[1]", 0)), 4),
                "beta": round(float(result.params.get("beta[1]", 0)), 4),
            },
        }

        # Score calculation
        score = 0.0

        if current_iv is not None and current_iv > 0:
            iv_vs_garch = (current_iv - predicted_annual_vol) / predicted_annual_vol
            details["current_iv"] = round(current_iv, 4)
            details["iv_vs_garch_ratio"] = round(float(iv_vs_garch), 4)

            # IV below GARCH prediction = options cheap = bullish
            # IV above GARCH prediction = options expensive = bearish
            score = float(-iv_vs_garch * 100)
            score = max(-100, min(100, score))
        else:
            # Without IV, use vol regime and trend
            if vol_regime == "low":
                score = 30  # low vol = calm = mild bullish
            elif vol_regime == "high":
                score = -30  # high vol = fear = mild bearish

            # Add momentum check: is vol expanding or contracting?
            vol_trend = predicted_annual_vol - realized_vol
            if vol_trend > 0:
                score -= 20  # vol expanding = uncertainty
            else:
                score += 20  # vol contracting = stabilizing

            score = max(-100, min(100, score))

        return SignalResult(
            name="GARCH",
            score=score,
            signal=score_to_signal(score),
            details=details,
        )

    except Exception as e:
        return SignalResult(
            name="GARCH",
            score=0,
            signal=SignalType.NEUTRAL,
            details={"error": str(e)},
        )
