"""Alpha Score calculation and background data pipeline.

Includes Conviction Weighted Score:
  - Cluster Multiplier (2.0×): multiple insiders buy same ticker within 7 days
  - Golden Cross Multiplier (1.5×): SMA(50) > SMA(200) on daily chart
  - Final: conviction_score = min(100, alpha_score × cluster × golden_cross)
"""

import asyncio
import logging
from datetime import datetime, timedelta

import numpy as np

from insider.edgar import edgar_client, Form4Transaction
from insider.sp500 import PRIORITY_TICKERS, SP500_TICKERS, TICKER_TO_SECTOR
from insider import store

logger = logging.getLogger("insider.analyzer")

# Fast-scan: check this many filings first per ticker
FAST_SCAN_LIMIT = 20
# If purchases found in fast scan, expand to this many
DEEP_SCAN_LIMIT = 200


def compute_alpha_score(
    buy_count: int,
    total_value: float,
    win_rate: float,
    avg_return: float,
    all_buy_counts: list[int],
    all_values: list[float],
    all_returns: list[float],
) -> float:
    """Compute composite Alpha Score (0-100)."""
    def _norm(val: float, values: list[float]) -> float:
        if not values:
            return 0
        mn, mx = min(values), max(values)
        if mx == mn:
            return 0.5
        return max(0, min(1, (val - mn) / (mx - mn)))

    freq_norm = _norm(buy_count, [float(x) for x in all_buy_counts])
    value_norm = _norm(total_value, all_values)
    wr_norm = win_rate / 100.0 if win_rate else 0
    ret_norm = _norm(avg_return, all_returns)

    score = (
        0.20 * freq_norm
        + 0.20 * value_norm
        + 0.35 * wr_norm
        + 0.25 * ret_norm
    ) * 100

    return round(max(0, min(100, score)), 1)


async def recalculate_all_scores(massive_client=None):
    """Recalculate alpha scores with conviction multipliers.

    Computes base alpha score, then applies:
      - Cluster Multiplier (2.0×) if 2+ distinct insiders bought within 7 days
      - Golden Cross Multiplier (1.5×) if SMA(50) > SMA(200) on daily chart
      - conviction_score = min(100, alpha_score × cluster × golden_cross)
    """
    import sqlite3
    from insider.store import DB_PATH

    def _compute():
        conn = sqlite3.connect(str(DB_PATH))
        conn.row_factory = sqlite3.Row

        rows = conn.execute("""
            SELECT ticker, company_name, sector,
                   COUNT(*) as buy_count,
                   SUM(total_value) as total_value,
                   MAX(filing_date) as last_buy_date,
                   AVG(CASE WHEN forward_return IS NOT NULL THEN forward_return END) as avg_return,
                   SUM(CASE WHEN is_win = 1 THEN 1 ELSE 0 END) as wins,
                   SUM(CASE WHEN is_win IS NOT NULL THEN 1 ELSE 0 END) as return_count
            FROM purchases
            GROUP BY ticker
            HAVING buy_count > 0
        """).fetchall()

        if not rows:
            conn.close()
            return []

        stats = [dict(r) for r in rows]
        all_buy_counts = [s["buy_count"] for s in stats]
        all_values = [s["total_value"] or 0 for s in stats]
        all_returns = [s["avg_return"] or 0 for s in stats]

        results = []
        for s in stats:
            return_count = s["return_count"] or 0
            win_rate = (s["wins"] / return_count * 100) if return_count > 0 else 0
            avg_ret = s["avg_return"] or 0

            score = compute_alpha_score(
                s["buy_count"], s["total_value"] or 0,
                win_rate, avg_ret,
                all_buy_counts, all_values, all_returns,
            )

            # ── Cluster detection: 2+ distinct insiders within 7 days ──
            cluster_row = conn.execute("""
                SELECT COUNT(DISTINCT insider_name) as distinct_insiders
                FROM purchases
                WHERE ticker = ?
                  AND filing_date >= date('now', '-7 days')
            """, (s["ticker"],)).fetchone()

            distinct_insiders = dict(cluster_row)["distinct_insiders"] if cluster_row else 0
            has_cluster = 1 if distinct_insiders >= 2 else 0
            cluster_mult = 2.0 if has_cluster else 1.0

            results.append({
                "ticker": s["ticker"],
                "company_name": s["company_name"],
                "sector": s["sector"],
                "alpha_score": score,
                "buy_count": s["buy_count"],
                "total_value": round(s["total_value"] or 0, 2),
                "win_rate": round(win_rate, 1),
                "avg_return": round(avg_ret, 2),
                "last_buy_date": s["last_buy_date"],
                "has_cluster": has_cluster,
                "cluster_multiplier": cluster_mult,
            })

        conn.close()
        return results

    scores = await asyncio.to_thread(_compute)

    # ── Golden Cross detection (async, from price bars) ──
    if massive_client and scores:
        from backtest.strategies import _sma
        from core.cache import cache

        sem = asyncio.Semaphore(5)

        async def check_golden_cross(ticker: str) -> tuple[str, bool]:
            """Check if SMA(50) > SMA(200) for a ticker."""
            bars_cache_key = f"bars:6m:{ticker}"
            bars = cache.get(bars_cache_key)

            if not bars:
                try:
                    async with sem:
                        from_date = (datetime.now() - timedelta(days=365 * 2)).strftime("%Y-%m-%d")
                        to_date = datetime.now().strftime("%Y-%m-%d")
                        bars = await asyncio.to_thread(
                            massive_client.get_aggs,
                            ticker, 1, "day", from_date, to_date, 5000,
                        )
                        if bars:
                            cache.set(bars_cache_key, bars, ttl=300)
                except Exception as e:
                    logger.debug("Golden cross check failed for %s: %s", ticker, e)
                    return ticker, False

            if not bars or len(bars) < 200:
                return ticker, False

            closes = np.array([b["close"] for b in bars], dtype=float)
            sma50 = _sma(closes, 50)
            sma200 = _sma(closes, 200)

            if not np.isnan(sma50[-1]) and not np.isnan(sma200[-1]):
                return ticker, float(sma50[-1]) > float(sma200[-1])
            return ticker, False

        gc_tasks = [check_golden_cross(s["ticker"]) for s in scores]
        gc_results = await asyncio.gather(*gc_tasks, return_exceptions=True)

        gc_map: dict[str, bool] = {}
        for result in gc_results:
            if isinstance(result, tuple):
                gc_map[result[0]] = result[1]

        for s in scores:
            has_gc = gc_map.get(s["ticker"], False)
            s["has_golden_cross"] = 1 if has_gc else 0
            s["golden_cross_multiplier"] = 1.5 if has_gc else 1.0
            s["conviction_score"] = round(
                min(100.0, s["alpha_score"] * s["cluster_multiplier"] * s["golden_cross_multiplier"]),
                1,
            )
    else:
        # No massive_client — skip golden cross, conviction = base × cluster
        for s in scores:
            s["has_golden_cross"] = 0
            s["golden_cross_multiplier"] = 1.0
            s["conviction_score"] = round(
                min(100.0, s["alpha_score"] * s["cluster_multiplier"]),
                1,
            )

    for s in scores:
        await store.upsert_alpha_score(s)
    logger.info("Recalculated %d alpha scores with conviction multipliers", len(scores))


async def calculate_forward_returns(massive_client):
    """Calculate forward returns using Polygon price data.

    Also caches fetched bars under ``bars:6m:{ticker}`` so that
    golden-cross detection in ``recalculate_all_scores`` can reuse them.
    """
    from core.cache import cache

    purchases = await store.get_purchases_needing_returns()
    if not purchases:
        return

    by_ticker: dict[str, list[dict]] = {}
    for p in purchases:
        by_ticker.setdefault(p["ticker"], []).append(p)

    updates = []
    for ticker, ticker_purchases in by_ticker.items():
        try:
            # Wrap sync Polygon call in thread to avoid blocking
            aggs = await asyncio.to_thread(
                massive_client.get_aggs,
                ticker,  # positional arg
                1,       # multiplier
                "day",   # timespan
                (datetime.now() - timedelta(days=365 * 6)).strftime("%Y-%m-%d"),
                datetime.now().strftime("%Y-%m-%d"),
                5000,    # limit
            )
            if not aggs:
                continue

            # Cache bars for golden-cross detection reuse
            cache.set(f"bars:6m:{ticker}", aggs, ttl=300)

            current_price = aggs[-1].get("close", 0) if aggs else 0

            for p in ticker_purchases:
                buy_price = p["price_per_share"]
                if not buy_price or buy_price <= 0:
                    continue
                if current_price > 0:
                    fwd_return = ((current_price - buy_price) / buy_price) * 100
                    is_win = 1 if fwd_return > 0 else 0
                    updates.append({
                        "id": p["id"],
                        "forward_return": round(fwd_return, 2),
                        "is_win": is_win,
                    })
        except Exception as e:
            logger.error("Failed to calculate returns for %s: %s", ticker, e)
            continue

    if updates:
        await store.update_forward_returns(updates)
        logger.info("Updated forward returns for %d purchases", len(updates))


async def _parse_filings_sequential(filings: list[dict], sector: str) -> list[dict]:
    """Parse filings one by one (respects rate limits)."""
    all_purchases = []
    for f in filings:
        try:
            txns = await edgar_client.parse_form4_xml(f)
            for txn in txns:
                txn.sector = sector
                all_purchases.append({
                    "ticker": txn.ticker,
                    "company_name": txn.company_name,
                    "cik": txn.cik,
                    "insider_name": txn.insider_name,
                    "insider_title": txn.insider_title,
                    "filing_date": txn.filing_date,
                    "transaction_date": txn.transaction_date,
                    "shares": txn.shares,
                    "price_per_share": txn.price_per_share,
                    "total_value": txn.total_value,
                    "sector": sector,
                    "filing_url": txn.filing_url,
                })
        except Exception:
            pass
    return all_purchases


async def fetch_ticker_data(ticker: str):
    """Fetch Form 4 data with fast-scan optimization.

    1) Fast-scan first 20 filings
    2) If any purchases found → deep-scan up to 200
    3) If zero purchases → skip immediately (saves hundreds of requests)
    """
    cik = edgar_client.get_cik(ticker)
    if not cik:
        await store.update_fetch_progress(ticker, "no_cik")
        return 0

    sector = TICKER_TO_SECTOR.get(ticker, "")
    await store.update_fetch_progress(ticker, "fetching")

    filings = await edgar_client.fetch_form4_filings(ticker, cik, lookback_years=5)
    if not filings:
        await store.update_fetch_progress(ticker, "done", 0, 0)
        return 0

    # FAST SCAN: parse first N filings
    fast_batch = filings[:FAST_SCAN_LIMIT]
    purchases = await _parse_filings_sequential(fast_batch, sector)

    if purchases and len(filings) > FAST_SCAN_LIMIT:
        # Purchases found → deep scan remaining filings
        remaining = filings[FAST_SCAN_LIMIT:DEEP_SCAN_LIMIT]
        deep_purchases = await _parse_filings_sequential(remaining, sector)
        purchases.extend(deep_purchases)
    elif not purchases:
        # No purchases in fast scan → skip
        await store.update_fetch_progress(ticker, "done", len(filings), 0)
        logger.info("%s: %d filings, 0 purchases (fast scan)", ticker, len(filings))
        return 0

    if purchases:
        await store.insert_purchases(purchases)

    await store.update_fetch_progress(ticker, "done", len(filings), len(purchases))
    logger.info("%s: %d filings -> %d purchases", ticker, len(filings), len(purchases))
    return len(purchases)


async def run_data_pipeline(massive_client):
    """Main background pipeline: fetch SEC data, calculate returns, compute scores."""
    logger.info("Starting insider data pipeline...")

    # Step 1: Load CIK map
    await edgar_client.load_cik_map()

    # Step 2: Fetch priority tickers first, then rest
    priority = [t for t in PRIORITY_TICKERS if t in SP500_TICKERS]
    remaining = [t for t in SP500_TICKERS if t not in set(priority)]
    all_tickers = priority + remaining
    total = len(all_tickers)

    for idx, ticker in enumerate(all_tickers):
        try:
            await fetch_ticker_data(ticker)
        except Exception as e:
            logger.error("Pipeline error for %s: %s", ticker, e)

        # Every 5 tickers: calculate returns and recalculate scores
        if (idx + 1) % 5 == 0 or idx == len(priority) - 1:
            try:
                await calculate_forward_returns(massive_client)
                await recalculate_all_scores(massive_client)
                logger.info("Pipeline progress: %d/%d tickers", idx + 1, total)
            except Exception as e:
                logger.error("Score recalc error: %s", e)

    # Final pass
    await calculate_forward_returns(massive_client)
    await recalculate_all_scores(massive_client)
    logger.info("Insider data pipeline complete: %d tickers processed", total)
