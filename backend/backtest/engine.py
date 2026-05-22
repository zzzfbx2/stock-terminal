"""Backtest engine — trade simulation, metrics, and orchestration."""

from __future__ import annotations

import math
from datetime import datetime
from typing import Any

import numpy as np

from backtest.strategies import (
    composite_signals,
    gann_signals,
    garch_signals,
    momentum_signals,
    rainbow_signals,
)


# ─── Trade Simulation ─────────────────────────────────────────────


def simulate_trades(
    dates: list[str],
    closes: np.ndarray,
    scores: np.ndarray,
    entry_threshold: float,
    exit_threshold: float,
    initial_capital: float,
) -> tuple[list[dict], list[dict]]:
    """Long-only, one position at a time.

    BUY when score crosses above entry_threshold.
    SELL when score crosses below exit_threshold.
    Force-close at end of period.

    Returns (trades, equity_curve).
    """
    n = len(closes)
    trades: list[dict] = []
    equity_curve: list[dict] = []

    capital = initial_capital
    in_position = False
    entry_bar = 0
    entry_price = 0.0
    entry_score = 0.0
    peak = initial_capital

    for i in range(n):
        if not in_position:
            # Check for entry
            if scores[i] >= entry_threshold:
                in_position = True
                entry_bar = i
                entry_price = float(closes[i])
                entry_score = float(scores[i])

            equity = capital
        else:
            # In position — track equity
            equity = capital * (float(closes[i]) / entry_price)

            # Check for exit
            should_exit = scores[i] <= exit_threshold or i == n - 1
            if should_exit:
                exit_price = float(closes[i])
                ret_pct = (exit_price - entry_price) / entry_price * 100
                pnl = capital * (exit_price / entry_price - 1)
                capital += pnl
                equity = capital

                trades.append({
                    "entry_date": dates[entry_bar],
                    "entry_price": round(entry_price, 2),
                    "entry_score": round(entry_score, 1),
                    "exit_date": dates[i],
                    "exit_price": round(exit_price, 2),
                    "exit_score": round(float(scores[i]), 1),
                    "return_pct": round(ret_pct, 2),
                    "pnl": round(pnl, 2),
                    "holding_days": i - entry_bar,
                })
                in_position = False

        # Track peak for drawdown
        peak = max(peak, equity)
        dd = (equity - peak) / peak * 100 if peak > 0 else 0

        equity_curve.append({
            "date": dates[i],
            "equity": round(equity, 2),
            "drawdown_pct": round(dd, 2),
        })

    return trades, equity_curve


# ─── Performance Metrics ──────────────────────────────────────────


def calculate_metrics(
    trades: list[dict],
    equity_curve: list[dict],
    total_days: int,
    initial_capital: float,
) -> dict:
    """Compute performance statistics from trades and equity curve."""
    final_equity = equity_curve[-1]["equity"] if equity_curve else initial_capital
    total_return = (final_equity - initial_capital) / initial_capital * 100

    # Annualised return
    years = total_days / 252
    if years > 0 and final_equity > 0 and initial_capital > 0:
        ann_return = ((final_equity / initial_capital) ** (1 / years) - 1) * 100
    else:
        ann_return = 0.0

    # Max drawdown
    max_dd = min((e["drawdown_pct"] for e in equity_curve), default=0.0)

    # Sharpe ratio (from daily equity returns)
    if len(equity_curve) > 1:
        equities = np.array([e["equity"] for e in equity_curve])
        daily_returns = np.diff(equities) / equities[:-1]
        daily_returns = daily_returns[np.isfinite(daily_returns)]
        if len(daily_returns) > 0 and np.std(daily_returns) > 0:
            sharpe = (np.mean(daily_returns) / np.std(daily_returns)) * np.sqrt(252)
        else:
            sharpe = 0.0
    else:
        sharpe = 0.0

    # Trade stats
    n_trades = len(trades)
    if n_trades > 0:
        returns = [t["return_pct"] for t in trades]
        wins = [t for t in trades if t["return_pct"] > 0]
        losses = [t for t in trades if t["return_pct"] <= 0]

        win_rate = len(wins) / n_trades * 100
        avg_return = sum(returns) / n_trades
        avg_hold = sum(t["holding_days"] for t in trades) / n_trades
        best = max(returns)
        worst = min(returns)

        total_win_pnl = sum(t["pnl"] for t in wins) if wins else 0
        total_loss_pnl = abs(sum(t["pnl"] for t in losses)) if losses else 0
        profit_factor = (total_win_pnl / total_loss_pnl) if total_loss_pnl > 0 else (
            float("inf") if total_win_pnl > 0 else 0
        )
    else:
        win_rate = avg_return = avg_hold = best = worst = profit_factor = 0.0

    return {
        "total_return_pct": round(total_return, 2),
        "annualized_return_pct": round(ann_return, 2),
        "max_drawdown_pct": round(max_dd, 2),
        "sharpe_ratio": round(float(sharpe), 2),
        "win_rate_pct": round(win_rate, 1),
        "total_trades": n_trades,
        "avg_trade_return_pct": round(avg_return, 2),
        "avg_holding_days": round(avg_hold, 1),
        "profit_factor": round(min(float(profit_factor), 99.99), 2),
        "best_trade_pct": round(best, 2),
        "worst_trade_pct": round(worst, 2),
    }


# ─── Orchestrator ─────────────────────────────────────────────────


STRATEGY_DEFS = [
    ("Rainbow", "rainbow"),
    ("Momentum", "momentum"),
    ("Volatility", "garch"),
    ("Gann", "gann"),
    ("Composite", "composite"),
]


def run_backtest(
    ticker: str,
    bars: list[dict],
    entry_threshold: float,
    exit_threshold: float,
    initial_capital: float,
) -> dict:
    """Run all strategies on historical bars and return comparative results."""

    # Extract numpy arrays
    dates = [
        datetime.fromtimestamp(b["timestamp"] / 1000).strftime("%Y-%m-%d")
        for b in bars
    ]
    closes = np.array([b["close"] for b in bars], dtype=float)
    highs = np.array([b["high"] for b in bars], dtype=float)
    lows = np.array([b["low"] for b in bars], dtype=float)
    n = len(closes)

    # Compute signal arrays
    sig_rainbow = rainbow_signals(closes)
    sig_momentum = momentum_signals(closes)
    sig_garch = garch_signals(closes)
    sig_gann = gann_signals(closes, highs, lows)
    sig_composite = composite_signals(sig_rainbow, sig_momentum, sig_garch)

    signal_map = {
        "rainbow": sig_rainbow,
        "momentum": sig_momentum,
        "garch": sig_garch,
        "gann": sig_gann,
        "composite": sig_composite,
    }

    # Run each strategy
    strategies: list[dict] = []
    best_name = ""
    best_return = -float("inf")

    for name, key in STRATEGY_DEFS:
        score_arr = signal_map[key]
        trades, equity_curve = simulate_trades(
            dates, closes, score_arr,
            entry_threshold, exit_threshold, initial_capital,
        )
        metrics = calculate_metrics(trades, equity_curve, n, initial_capital)

        # Sparse daily signals (only include changes > 5 pts for payload size)
        daily_signals = []
        prev_score = 0.0
        for i in range(n):
            s = float(score_arr[i])
            if abs(s - prev_score) > 5 or i == 0 or i == n - 1:
                daily_signals.append({"date": dates[i], "score": round(s, 1)})
                prev_score = s

        strategies.append({
            "strategy_name": name,
            "metrics": metrics,
            "trades": trades,
            "equity_curve": equity_curve,
            "daily_signals": daily_signals,
        })

        if metrics["total_return_pct"] > best_return:
            best_return = metrics["total_return_pct"]
            best_name = name

    # Buy and hold benchmark
    if n > 0 and closes[0] > 0:
        bh_return = (float(closes[-1]) - float(closes[0])) / float(closes[0]) * 100
    else:
        bh_return = 0.0

    return {
        "ticker": ticker,
        "from_date": dates[0] if dates else "",
        "to_date": dates[-1] if dates else "",
        "bar_count": n,
        "entry_threshold": entry_threshold,
        "exit_threshold": exit_threshold,
        "strategies": strategies,
        "best_strategy": best_name,
        "buy_and_hold_return_pct": round(bh_return, 2),
    }
