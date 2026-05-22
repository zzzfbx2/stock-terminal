"""Alert Engine — In-memory alert rule management and evaluation.

Supports alert types:
  - signal_threshold: Composite signal score crosses a threshold
  - price_level: Price crosses above/below a level

Rules are checked periodically by a background task and
fired alerts are broadcast via WebSocket.
"""

import time
import uuid
from dataclasses import dataclass, field, asdict
from typing import Any


@dataclass
class AlertRule:
    id: str
    ticker: str
    alert_type: str          # 'signal_threshold' | 'price_level'
    condition: str           # 'above' | 'below'
    threshold: float
    message: str
    created_at: float
    fired: bool = False
    fired_at: float | None = None
    one_shot: bool = True

    def to_dict(self) -> dict:
        return asdict(self)


class AlertEngine:
    """Manages alert rules and checks them against live data."""

    def __init__(self):
        self._rules: dict[str, AlertRule] = {}
        self._history: list[dict] = []
        self._max_history = 100

    def add_rule(
        self,
        ticker: str,
        alert_type: str,
        condition: str,
        threshold: float,
        message: str = "",
        one_shot: bool = True,
    ) -> AlertRule:
        rule = AlertRule(
            id=uuid.uuid4().hex[:12],
            ticker=ticker.upper(),
            alert_type=alert_type,
            condition=condition,
            threshold=threshold,
            message=message or f"{ticker.upper()} {alert_type} {condition} {threshold}",
            created_at=time.time(),
            one_shot=one_shot,
        )
        self._rules[rule.id] = rule
        return rule

    def remove_rule(self, rule_id: str) -> bool:
        return self._rules.pop(rule_id, None) is not None

    def list_rules(self) -> list[dict]:
        return [r.to_dict() for r in self._rules.values()]

    def get_history(self, limit: int = 50) -> list[dict]:
        return self._history[-limit:]

    def clear_history(self) -> None:
        self._history.clear()

    async def check_all(self) -> list[dict]:
        """Check all active rules against current data.

        Returns list of newly fired alert payloads.
        """
        if not self._rules:
            return []

        # Group active rules by ticker
        active_rules: dict[str, list[AlertRule]] = {}
        for rule in self._rules.values():
            if rule.fired and rule.one_shot:
                continue
            active_rules.setdefault(rule.ticker, []).append(rule)

        if not active_rules:
            return []

        fired_alerts: list[dict] = []

        for ticker, rules in active_rules.items():
            try:
                data = await self._fetch_data_for_ticker(ticker, rules)
            except Exception:
                continue

            for rule in rules:
                try:
                    triggered = self._evaluate_rule(rule, data)
                except Exception:
                    continue

                if triggered:
                    rule.fired = True
                    rule.fired_at = time.time()

                    value = data.get(rule.alert_type, 0)
                    severity = "HIGH" if abs(value) > 60 or rule.alert_type == "price_level" else "MEDIUM"

                    payload = {
                        "id": rule.id,
                        "ticker": rule.ticker,
                        "type": rule.alert_type,
                        "message": rule.message,
                        "severity": severity,
                        "value": round(value, 2),
                        "threshold": rule.threshold,
                        "timestamp": rule.fired_at,
                    }
                    fired_alerts.append(payload)
                    self._history.append(payload)

        # Trim history
        if len(self._history) > self._max_history:
            self._history = self._history[-self._max_history:]

        return fired_alerts

    async def _fetch_data_for_ticker(
        self, ticker: str, rules: list[AlertRule]
    ) -> dict[str, Any]:
        """Fetch the minimum data needed for the given rules."""
        from core.cache import cache

        data: dict[str, Any] = {"ticker": ticker}
        needs_signal = any(r.alert_type == "signal_threshold" for r in rules)
        needs_price = any(r.alert_type == "price_level" for r in rules)

        if needs_signal:
            # Try cache first (signals are cached for 30s)
            cached = cache.get(f"signal:{ticker}")
            if cached:
                data["signal_threshold"] = cached.get("score", 0)
            else:
                # Fetch fresh signal
                try:
                    from api.routes_signals import get_signals
                    signal = await get_signals(ticker)
                    data["signal_threshold"] = signal.get("score", 0)
                except Exception:
                    data["signal_threshold"] = 0

        if needs_price:
            cached = cache.get(f"market:overview")
            price = None
            if cached:
                for snap in cached.get("watchlist", []):
                    if snap.get("ticker") == ticker:
                        price = snap.get("close") or snap.get("price")
                        break

            if price is None:
                try:
                    from core.massive_client import massive
                    snap = massive.get_snapshot(ticker)
                    if snap:
                        price = snap.get("close") or snap.get("price", 0)
                except Exception:
                    price = 0

            data["price_level"] = price or 0

        return data

    def _evaluate_rule(self, rule: AlertRule, data: dict) -> bool:
        """Evaluate a single rule against fetched data."""
        value = data.get(rule.alert_type)
        if value is None:
            return False

        if rule.condition == "above":
            return value > rule.threshold
        elif rule.condition == "below":
            return value < rule.threshold
        return False


# Singleton
alert_engine = AlertEngine()
