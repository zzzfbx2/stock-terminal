"""Data models for signals."""

from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum


class SignalType(str, Enum):
    STRONG_BUY = "STRONG BUY"
    BUY = "BUY"
    NEUTRAL = "NEUTRAL"
    SELL = "SELL"
    STRONG_SELL = "STRONG SELL"


@dataclass
class SignalResult:
    name: str
    score: float  # -100 to +100
    signal: SignalType
    details: dict = field(default_factory=dict)
    timestamp: str = field(default_factory=lambda: datetime.now().isoformat())

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "score": round(self.score, 2),
            "signal": self.signal.value,
            "details": self.details,
            "timestamp": self.timestamp,
        }


@dataclass
class CompositeSignal:
    ticker: str
    score: float
    signal: SignalType
    confidence: float  # 0-100
    components: list[SignalResult]
    timestamp: str = field(default_factory=lambda: datetime.now().isoformat())

    def to_dict(self) -> dict:
        return {
            "ticker": self.ticker,
            "score": round(self.score, 2),
            "signal": self.signal.value,
            "confidence": round(self.confidence, 2),
            "components": [c.to_dict() for c in self.components],
            "timestamp": self.timestamp,
        }


def score_to_signal(score: float) -> SignalType:
    if score >= 60:
        return SignalType.STRONG_BUY
    if score >= 20:
        return SignalType.BUY
    if score > -20:
        return SignalType.NEUTRAL
    if score > -60:
        return SignalType.SELL
    return SignalType.STRONG_SELL
