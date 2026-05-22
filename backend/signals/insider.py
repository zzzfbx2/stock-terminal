"""Insider Conviction signal from SEC EDGAR Form 4 data.

Reads pre-computed alpha scores from the insider pipeline (SQLite)
and converts them into a directional signal. Bullish-only: insider
buying is predictive, but absence of buying is not bearish.

Enhanced with short interest data for squeeze detection.
"""

import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from signals.models import SignalResult, SignalType, score_to_signal

DB_PATH = Path(__file__).parent.parent / "insider_data.db"


def compute_insider_signal(
    ticker: str,
    short_interest: dict | None = None,
    short_volume: list[dict] | None = None,
) -> SignalResult:
    """Generate signal from insider conviction data + short interest.

    Args:
        ticker: Stock ticker symbol (uppercase).
        short_interest: Latest short interest data (days_to_cover, etc.)
        short_volume: Recent daily short volume ratios.

    Returns:
        SignalResult with score in [-100, +100]. In practice this signal
        is 0 (neutral) when no data exists and positive when insiders
        are buying — it never goes negative.
    """
    try:
        conn = sqlite3.connect(str(DB_PATH))
        conn.row_factory = sqlite3.Row
    except Exception:
        return _neutral("database unavailable")

    try:
        row = conn.execute(
            "SELECT * FROM alpha_scores WHERE ticker = ?", (ticker,)
        ).fetchone()

        if not row:
            conn.close()
            return _neutral("no insider data")

        data = dict(row)
        conviction = data.get("conviction_score") or data.get("alpha_score") or 0
        win_rate = data.get("win_rate") or 0
        avg_return = data.get("avg_return") or 0
        buy_count = data.get("buy_count") or 0
        has_cluster = data.get("has_cluster") or 0
        last_buy_date = data.get("last_buy_date") or ""

        if buy_count == 0:
            conn.close()
            return _neutral("no insider purchases")

        # ── Base score from conviction (0-100 → mapped range) ──
        if conviction >= 70:
            score = 60.0
        elif conviction >= 40:
            score = 25.0
        else:
            score = 5.0 + (conviction / 40.0) * 15.0  # 5-20 range

        # ── Recency boost: last purchase within 30 days ──
        if last_buy_date:
            try:
                last_dt = datetime.strptime(last_buy_date[:10], "%Y-%m-%d")
                days_ago = (datetime.now() - last_dt).days
                if days_ago <= 30:
                    score += 15
                elif days_ago <= 90:
                    score += 5
            except ValueError:
                pass

        # ── Cluster boost: multiple insiders buying together ──
        if has_cluster:
            score += 10

        # ── Win rate boost ──
        if win_rate >= 70:
            score += 10
        elif win_rate >= 50:
            score += 5

        # ── Short squeeze boost: high SI + insider buying ──
        squeeze_bonus = 0
        si_data: dict[str, Any] = {}

        if short_interest:
            dtc = short_interest.get("days_to_cover") or 0
            si = short_interest.get("short_interest") or 0
            si_data["short_interest"] = si
            si_data["days_to_cover"] = dtc

            # High days-to-cover + active insider buying = squeeze potential
            if dtc > 5 and score > 10:
                squeeze_bonus += 15
            elif dtc > 3 and score > 10:
                squeeze_bonus += 8

        if short_volume:
            avg_ratio = sum(
                (sv.get("short_volume_ratio") or 0) for sv in short_volume
            ) / max(len(short_volume), 1)
            si_data["avg_short_volume_ratio"] = round(avg_ratio, 2)

            # Heavily shorted daily volume + bullish insider activity
            if avg_ratio > 50 and score > 10:
                squeeze_bonus += 10

        score += squeeze_bonus
        si_data["squeeze_bonus"] = squeeze_bonus

        score = max(-100, min(100, score))

        details: dict[str, Any] = {
            "conviction_score": round(conviction, 1),
            "alpha_score": round(data.get("alpha_score") or 0, 1),
            "buy_count": buy_count,
            "win_rate": round(win_rate, 1),
            "avg_return": round(avg_return, 2),
            "has_cluster": bool(has_cluster),
            "has_golden_cross": bool(data.get("has_golden_cross") or 0),
            "last_buy_date": last_buy_date,
        }
        if si_data:
            details["short_data"] = si_data

        conn.close()
        return SignalResult(
            name="Insider",
            score=score,
            signal=score_to_signal(score),
            details=details,
        )

    except Exception as e:
        conn.close()
        return _neutral(str(e))


def _neutral(reason: str) -> SignalResult:
    return SignalResult(
        name="Insider",
        score=0,
        signal=SignalType.NEUTRAL,
        details={"info": reason},
    )
