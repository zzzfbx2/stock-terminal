"""Box Breakout (PDH/PDL) Assessment API routes."""

import asyncio
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from core.massive_client import massive
from core.cache import cache
from analysis.box_breakout import assess as box_assess
from analysis.hurst import hurst_exponent
from analysis.ou_engine import generate_signal as ou_generate_signal

router = APIRouter(prefix="/api/box", tags=["box-breakout"])


class BoxAssessRequest(BaseModel):
    ticker: str
    is_fno: bool = Field(default=False, description="Whether stock is F&O eligible")


@router.post("/assess")
async def assess_breakout(req: BoxAssessRequest):
    """Assess PDH/PDL breakout vs fakeout for a ticker.

    Orchestrates data fetching and all engine calls:
      1. Fetch daily OHLCV (>= 20 bars)
      2. Fetch live LTP (snapshot)
      3. Fetch 5-min intraday candles
      4. Run OU engine
      5. Compute Hurst exponent
      6. Run box assessment with all factors
    """
    ticker = req.ticker.upper()
    cache_key = f"box:{ticker}:{req.is_fno}"

    cached = cache.get(cache_key)
    if cached:
        return cached

    # ── Parallel data fetch ──────────────────────────────────
    from_date = (datetime.now() - timedelta(days=400)).strftime("%Y-%m-%d")
    to_date = datetime.now().strftime("%Y-%m-%d")
    from_5d = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")

    async def fetch_daily():
        return await asyncio.to_thread(
            massive.get_aggs, ticker, 1, "day", from_date, to_date, 500
        )

    async def fetch_snapshot():
        return massive.get_snapshot(ticker)

    async def fetch_intraday():
        try:
            return await asyncio.to_thread(
                massive.get_aggs, ticker, 5, "minute", from_5d, to_date, 5000
            )
        except Exception:
            return None

    try:
        daily_bars, snapshot, intraday_bars = await asyncio.gather(
            fetch_daily(), fetch_snapshot(), fetch_intraday(),
            return_exceptions=True,
        )
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Data fetch failed: {e}")

    # Handle exceptions from gather
    if isinstance(daily_bars, Exception):
        raise HTTPException(status_code=502, detail=f"Daily data fetch failed: {daily_bars}")
    if isinstance(snapshot, Exception):
        snapshot = None
    if isinstance(intraday_bars, Exception):
        intraday_bars = None

    if not daily_bars or len(daily_bars) < 20:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient daily data for {ticker}: need >= 20 bars, got {len(daily_bars or [])}",
        )

    # ── LTP from snapshot or last close ──────────────────────
    ltp = None
    if snapshot and isinstance(snapshot, dict):
        # Polygon snapshot structure
        ltp = snapshot.get("lastTrade", {}).get("p") or snapshot.get("prevDay", {}).get("c")
    if ltp is None:
        ltp = daily_bars[-1]["close"]

    # ── Run engines in thread pool ───────────────────────────
    closes = [b["close"] for b in daily_bars]
    closes_np = __import__("numpy").array(closes, dtype=float)

    # OU signal (needs >= 252 bars)
    ou_signal = None
    if len(closes) >= 252:
        try:
            ou_signal = await asyncio.to_thread(ou_generate_signal, closes_np)
        except Exception:
            pass

    # Hurst exponent (needs >= 60 bars)
    hurst_value = None
    if len(closes) >= 60:
        try:
            hurst_value = await asyncio.to_thread(hurst_exponent, closes_np)
        except Exception:
            pass

    # ── Build intraday OHLCV list ────────────────────────────
    intraday_ohlcv = None
    if intraday_bars and isinstance(intraday_bars, list) and len(intraday_bars) > 0:
        intraday_ohlcv = intraday_bars

    # ── Run box assessment ───────────────────────────────────
    try:
        assessment = await asyncio.to_thread(
            box_assess,
            daily_bars,
            ltp,
            intraday_ohlcv,
            req.is_fno,
            ou_signal,
            hurst_value,
            None,  # vrp_data (not available in this project)
            None,  # markov_forecast (not available in this project)
            None,  # gex_profile (would need options data)
            None,  # options_signal (would need options data)
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Assessment failed: {e}")

    # ── Resolve symbol display name ──────────────────────────
    result = {
        "ticker": ticker,
        "ltp": round(ltp, 2),
        "assessment": assessment,
    }

    cache.set(cache_key, result, ttl=30)
    return result
