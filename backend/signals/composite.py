"""Composite multi-factor signal aggregation."""

from config import settings
from signals.models import CompositeSignal, SignalResult, SignalType, score_to_signal


def compute_composite_signal(
    ticker: str,
    garch: SignalResult,
    rainbow: SignalResult,
    insider: SignalResult,
) -> CompositeSignal:
    """Combine all signal models into a single weighted composite score."""
    components = [garch, rainbow, insider]

    weighted_score = (
        garch.score * settings.GARCH_WEIGHT
        + rainbow.score * settings.RAINBOW_WEIGHT
        + insider.score * settings.INSIDER_WEIGHT
    )

    # Confidence = how much the models agree in direction
    directions = []
    for c in components:
        if c.score > 10:
            directions.append(1)
        elif c.score < -10:
            directions.append(-1)
        else:
            directions.append(0)

    agreeing = sum(1 for d in directions if d != 0 and d == (1 if weighted_score > 0 else -1))
    total_active = sum(1 for d in directions if d != 0)
    confidence = (agreeing / max(total_active, 1)) * 100

    # Boost/dampen score by confidence
    if confidence < 50:
        weighted_score *= 0.7  # Low agreement, reduce conviction

    weighted_score = max(-100, min(100, weighted_score))

    return CompositeSignal(
        ticker=ticker,
        score=weighted_score,
        signal=score_to_signal(weighted_score),
        confidence=confidence,
        components=components,
    )
