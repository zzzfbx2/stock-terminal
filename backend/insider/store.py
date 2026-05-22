"""SQLite storage for insider trading data."""

import asyncio
import logging
import sqlite3
from pathlib import Path

logger = logging.getLogger("insider.store")

DB_PATH = Path(__file__).parent.parent / "insider_data.db"


def _get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


def init_db():
    """Create tables if they don't exist."""
    conn = _get_conn()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS purchases (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ticker TEXT NOT NULL,
            company_name TEXT,
            cik TEXT,
            insider_name TEXT,
            insider_title TEXT,
            filing_date TEXT,
            transaction_date TEXT,
            shares REAL,
            price_per_share REAL,
            total_value REAL,
            sector TEXT,
            filing_url TEXT UNIQUE,
            forward_return REAL,
            is_win INTEGER,
            created_at TEXT DEFAULT (datetime('now'))
        );

        CREATE INDEX IF NOT EXISTS idx_purchases_ticker ON purchases(ticker);
        CREATE INDEX IF NOT EXISTS idx_purchases_sector ON purchases(sector);
        CREATE INDEX IF NOT EXISTS idx_purchases_filing_date ON purchases(filing_date);
        CREATE INDEX IF NOT EXISTS idx_purchases_filing_url ON purchases(filing_url);

        CREATE TABLE IF NOT EXISTS alpha_scores (
            ticker TEXT PRIMARY KEY,
            company_name TEXT,
            sector TEXT,
            alpha_score REAL DEFAULT 0,
            buy_count INTEGER DEFAULT 0,
            total_value REAL DEFAULT 0,
            win_rate REAL DEFAULT 0,
            avg_return REAL DEFAULT 0,
            last_buy_date TEXT,
            updated_at TEXT DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS fetch_progress (
            ticker TEXT PRIMARY KEY,
            status TEXT DEFAULT 'pending',
            filings_found INTEGER DEFAULT 0,
            purchases_found INTEGER DEFAULT 0,
            updated_at TEXT DEFAULT (datetime('now'))
        );
    """)

    # Migration: add conviction multiplier columns to alpha_scores
    conviction_columns = [
        ("conviction_score", "REAL DEFAULT 0"),
        ("cluster_multiplier", "REAL DEFAULT 1.0"),
        ("golden_cross_multiplier", "REAL DEFAULT 1.0"),
        ("has_cluster", "INTEGER DEFAULT 0"),
        ("has_golden_cross", "INTEGER DEFAULT 0"),
    ]
    for col_name, col_def in conviction_columns:
        try:
            conn.execute(f"ALTER TABLE alpha_scores ADD COLUMN {col_name} {col_def}")
        except sqlite3.OperationalError:
            pass  # Column already exists

    conn.commit()
    conn.close()
    logger.info("Database initialized at %s", DB_PATH)


async def insert_purchases(purchases: list[dict]) -> int:
    """Insert purchases, skipping duplicates. Returns count inserted."""
    def _insert():
        conn = _get_conn()
        inserted = 0
        for p in purchases:
            try:
                conn.execute("""
                    INSERT OR IGNORE INTO purchases
                    (ticker, company_name, cik, insider_name, insider_title,
                     filing_date, transaction_date, shares, price_per_share,
                     total_value, sector, filing_url)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    p["ticker"], p["company_name"], p["cik"],
                    p["insider_name"], p["insider_title"],
                    p["filing_date"], p["transaction_date"],
                    p["shares"], p["price_per_share"],
                    p["total_value"], p["sector"], p["filing_url"],
                ))
                inserted += conn.total_changes
            except sqlite3.IntegrityError:
                pass
        conn.commit()
        conn.close()
        return inserted
    return await asyncio.to_thread(_insert)


async def update_forward_returns(updates: list[dict]):
    """Update forward_return and is_win for purchases."""
    def _update():
        conn = _get_conn()
        for u in updates:
            conn.execute("""
                UPDATE purchases
                SET forward_return = ?, is_win = ?
                WHERE id = ?
            """, (u["forward_return"], u["is_win"], u["id"]))
        conn.commit()
        conn.close()
    await asyncio.to_thread(_update)


async def upsert_alpha_score(score: dict):
    """Insert or update an alpha score with conviction multipliers."""
    def _upsert():
        conn = _get_conn()
        conn.execute("""
            INSERT INTO alpha_scores
            (ticker, company_name, sector, alpha_score, buy_count,
             total_value, win_rate, avg_return, last_buy_date,
             conviction_score, cluster_multiplier, golden_cross_multiplier,
             has_cluster, has_golden_cross, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(ticker) DO UPDATE SET
                company_name = excluded.company_name,
                sector = excluded.sector,
                alpha_score = excluded.alpha_score,
                buy_count = excluded.buy_count,
                total_value = excluded.total_value,
                win_rate = excluded.win_rate,
                avg_return = excluded.avg_return,
                last_buy_date = excluded.last_buy_date,
                conviction_score = excluded.conviction_score,
                cluster_multiplier = excluded.cluster_multiplier,
                golden_cross_multiplier = excluded.golden_cross_multiplier,
                has_cluster = excluded.has_cluster,
                has_golden_cross = excluded.has_golden_cross,
                updated_at = datetime('now')
        """, (
            score["ticker"], score["company_name"], score["sector"],
            score["alpha_score"], score["buy_count"],
            score["total_value"], score["win_rate"],
            score["avg_return"], score["last_buy_date"],
            score.get("conviction_score", score["alpha_score"]),
            score.get("cluster_multiplier", 1.0),
            score.get("golden_cross_multiplier", 1.0),
            score.get("has_cluster", 0),
            score.get("has_golden_cross", 0),
        ))
        conn.commit()
        conn.close()
    await asyncio.to_thread(_upsert)


async def update_fetch_progress(ticker: str, status: str, filings: int = 0, purchases: int = 0):
    def _update():
        conn = _get_conn()
        conn.execute("""
            INSERT INTO fetch_progress (ticker, status, filings_found, purchases_found, updated_at)
            VALUES (?, ?, ?, ?, datetime('now'))
            ON CONFLICT(ticker) DO UPDATE SET
                status = excluded.status,
                filings_found = excluded.filings_found,
                purchases_found = excluded.purchases_found,
                updated_at = datetime('now')
        """, (ticker, status, filings, purchases))
        conn.commit()
        conn.close()
    await asyncio.to_thread(_update)


async def get_leaderboard(sector: str | None = None, limit: int = 50) -> list[dict]:
    def _query():
        conn = _get_conn()
        # NULLIF handles transition: conviction_score=0 (not yet computed) falls back to alpha_score
        order_clause = "ORDER BY COALESCE(NULLIF(conviction_score, 0), alpha_score) DESC"
        if sector and sector != "All Sectors":
            rows = conn.execute(
                f"SELECT * FROM alpha_scores WHERE sector = ? {order_clause} LIMIT ?",
                (sector, limit)
            ).fetchall()
        else:
            rows = conn.execute(
                f"SELECT * FROM alpha_scores {order_clause} LIMIT ?",
                (limit,)
            ).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    return await asyncio.to_thread(_query)


async def get_recent_purchases(limit: int = 50, ticker: str | None = None) -> list[dict]:
    def _query():
        conn = _get_conn()
        if ticker:
            rows = conn.execute(
                "SELECT * FROM purchases WHERE ticker = ? ORDER BY filing_date DESC LIMIT ?",
                (ticker, limit)
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM purchases ORDER BY filing_date DESC LIMIT ?",
                (limit,)
            ).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    return await asyncio.to_thread(_query)


async def get_cluster_buys(days: int = 14, min_insiders: int = 2) -> list[dict]:
    """Find stocks with multiple insider purchases within N days."""
    def _query():
        conn = _get_conn()
        rows = conn.execute("""
            SELECT ticker, company_name, sector,
                   COUNT(*) as insider_count,
                   SUM(total_value) as cluster_value,
                   MIN(filing_date) as first_buy,
                   MAX(filing_date) as last_buy,
                   GROUP_CONCAT(DISTINCT insider_name) as insiders
            FROM purchases
            WHERE filing_date >= date('now', ? || ' days')
            GROUP BY ticker
            HAVING COUNT(DISTINCT insider_name) >= ?
            ORDER BY insider_count DESC, cluster_value DESC
        """, (f"-{days}", min_insiders)).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    return await asyncio.to_thread(_query)


async def get_top_conviction(limit: int = 20) -> list[dict]:
    """Get largest individual insider purchases."""
    def _query():
        conn = _get_conn()
        rows = conn.execute(
            "SELECT * FROM purchases ORDER BY total_value DESC LIMIT ?",
            (limit,)
        ).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    return await asyncio.to_thread(_query)


async def get_sector_stats() -> list[dict]:
    """Get aggregated stats per sector."""
    def _query():
        conn = _get_conn()
        rows = conn.execute("""
            SELECT sector,
                   COUNT(*) as purchase_count,
                   COUNT(DISTINCT ticker) as stock_count,
                   SUM(total_value) as total_value,
                   AVG(CASE WHEN forward_return IS NOT NULL THEN forward_return END) as avg_return,
                   AVG(CASE WHEN is_win IS NOT NULL THEN CAST(is_win AS FLOAT) END) * 100 as win_rate
            FROM purchases
            WHERE sector != ''
            GROUP BY sector
            ORDER BY purchase_count DESC
        """).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    return await asyncio.to_thread(_query)


async def get_overall_stats() -> dict:
    def _query():
        conn = _get_conn()
        row = conn.execute("""
            SELECT
                COUNT(*) as total_purchases,
                COUNT(DISTINCT ticker) as total_stocks,
                SUM(total_value) as total_value,
                AVG(CASE WHEN forward_return IS NOT NULL THEN forward_return END) as avg_return,
                AVG(CASE WHEN is_win IS NOT NULL THEN CAST(is_win AS FLOAT) END) * 100 as overall_win_rate
            FROM purchases
        """).fetchone()
        progress = conn.execute("""
            SELECT
                COUNT(CASE WHEN status = 'done' THEN 1 END) as done,
                COUNT(*) as total
            FROM fetch_progress
        """).fetchone()
        conn.close()
        return {
            "total_purchases": dict(row)["total_purchases"],
            "total_stocks": dict(row)["total_stocks"],
            "total_value": dict(row)["total_value"] or 0,
            "avg_return": round(dict(row)["avg_return"] or 0, 2),
            "overall_win_rate": round(dict(row)["overall_win_rate"] or 0, 1),
            "fetch_done": dict(progress)["done"],
            "fetch_total": dict(progress)["total"],
        }
    return await asyncio.to_thread(_query)


async def get_purchases_for_ticker(ticker: str) -> list[dict]:
    """Get all purchases for a specific ticker with forward returns."""
    def _query():
        conn = _get_conn()
        rows = conn.execute(
            "SELECT * FROM purchases WHERE ticker = ? ORDER BY filing_date DESC",
            (ticker,)
        ).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    return await asyncio.to_thread(_query)


async def get_purchases_needing_returns() -> list[dict]:
    """Get purchases that need forward return calculation."""
    def _query():
        conn = _get_conn()
        rows = conn.execute(
            "SELECT id, ticker, transaction_date, price_per_share FROM purchases WHERE forward_return IS NULL LIMIT 500"
        ).fetchall()
        conn.close()
        return [dict(r) for r in rows]
    return await asyncio.to_thread(_query)
