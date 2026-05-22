"""Wrapper around the Massive/Polygon REST + WebSocket client."""

import asyncio
from datetime import datetime, timedelta
from typing import Any

import httpx
from polygon import RESTClient
from polygon.websocket import WebSocketClient as PolygonWS

from config import settings


class MassiveREST:
    """REST API wrapper for Massive (Polygon-compatible) endpoints."""

    def __init__(self, api_key: str | None = None):
        self._key = api_key or settings.MASSIVE_API_KEY
        self._client = RESTClient(api_key=self._key)
        self._http = httpx.AsyncClient(
            base_url="https://api.polygon.io",
            headers={"Authorization": f"Bearer {self._key}"},
            timeout=30.0,
        )

    # ── Aggregates ────────────────────────────────────────────────
    def get_aggs(
        self,
        ticker: str,
        multiplier: int = 1,
        timespan: str = "day",
        from_date: str | None = None,
        to_date: str | None = None,
        limit: int = 5000,
    ) -> list[dict]:
        if not from_date:
            from_date = (datetime.now() - timedelta(days=365)).strftime("%Y-%m-%d")
        if not to_date:
            to_date = datetime.now().strftime("%Y-%m-%d")

        aggs = self._client.get_aggs(
            ticker=ticker,
            multiplier=multiplier,
            timespan=timespan,
            from_=from_date,
            to=to_date,
            limit=limit,
        )
        return [
            {
                "timestamp": a.timestamp,
                "open": a.open,
                "high": a.high,
                "low": a.low,
                "close": a.close,
                "volume": a.volume,
                "vwap": a.vwap,
                "transactions": a.transactions,
            }
            for a in (aggs or [])
        ]

    # ── Snapshot ──────────────────────────────────────────────────
    def get_snapshot(self, ticker: str) -> dict | None:
        try:
            snap = self._client.get_snapshot_ticker("stocks", ticker)
            return _snapshot_to_dict(snap)
        except Exception:
            return None

    def get_all_snapshots(self) -> list[dict]:
        try:
            snaps = self._client.get_snapshot_all("stocks")
            return [_snapshot_to_dict(s) for s in (snaps or [])]
        except Exception:
            return []

    def get_gainers_losers(self, direction: str = "gainers") -> list[dict]:
        try:
            snaps = self._client.get_snapshot_direction("stocks", direction)
            return [_snapshot_to_dict(s) for s in (snaps or [])]
        except Exception:
            return []

    # ── Options Chain ─────────────────────────────────────────────
    async def get_options_chain(
        self,
        ticker: str,
        expiration_date: str | None = None,
        strike_price: float | None = None,
        contract_type: str | None = None,
        limit: int = 250,
    ) -> list[dict]:
        # First try the snapshot endpoint (requires higher-tier plan)
        params: dict[str, Any] = {"limit": limit}
        if expiration_date:
            params["expiration_date"] = expiration_date
        if strike_price:
            params["strike_price"] = strike_price
        if contract_type:
            params["contract_type"] = contract_type

        resp = await self._http.get(
            f"/v3/snapshot/options/{ticker}", params=params
        )
        if resp.status_code == 200:
            data = resp.json()
            results = data.get("results", [])
            if results:
                return self._parse_snapshot_chain(results)

        # Fallback: use contracts reference + prev day aggs (free tier)
        return await self._build_chain_from_contracts(ticker, expiration_date, contract_type, limit)

    async def _build_chain_from_contracts(
        self,
        ticker: str,
        expiration_date: str | None = None,
        contract_type: str | None = None,
        limit: int = 250,
    ) -> list[dict]:
        """Build options chain from contracts reference + previous day aggs."""
        # If no specific type, fetch calls and puts separately to ensure both
        if not contract_type:
            import asyncio
            calls_task = self._fetch_contracts(ticker, expiration_date, "call", limit // 2)
            puts_task = self._fetch_contracts(ticker, expiration_date, "put", limit // 2)
            calls, puts = await asyncio.gather(calls_task, puts_task)
            return calls + puts

        return await self._fetch_contracts(ticker, expiration_date, contract_type, limit)

    async def _fetch_contracts(
        self,
        ticker: str,
        expiration_date: str | None,
        contract_type: str | None,
        limit: int,
    ) -> list[dict]:
        """Fetch contracts of a specific type with prev day pricing."""
        params: dict[str, Any] = {
            "underlying_ticker": ticker,
            "expired": "false",
            "limit": min(limit, 250),
            "order": "asc",
            "sort": "strike_price",
        }
        if expiration_date:
            params["expiration_date"] = expiration_date
        if contract_type:
            params["contract_type"] = contract_type

        resp = await self._http.get("/v3/reference/options/contracts", params=params)
        if resp.status_code != 200:
            return []

        contracts = resp.json().get("results", [])
        if not contracts:
            return []

        # Fetch prev day aggs for each contract in parallel (batch)
        import asyncio
        chain = []

        async def fetch_prev(contract: dict) -> dict | None:
            oticker = contract.get("ticker", "")
            try:
                r = await self._http.get(f"/v2/aggs/ticker/{oticker}/prev")
                if r.status_code == 200:
                    agg_results = r.json().get("results", [])
                    agg = agg_results[0] if agg_results else {}
                else:
                    agg = {}
            except Exception:
                agg = {}

            return {
                "ticker": oticker,
                "strike_price": contract.get("strike_price"),
                "expiration_date": contract.get("expiration_date"),
                "contract_type": contract.get("contract_type"),
                "exercise_style": contract.get("exercise_style"),
                "break_even_price": None,
                "open_interest": None,
                "implied_volatility": None,
                "delta": None,
                "gamma": None,
                "theta": None,
                "vega": None,
                "day_open": agg.get("o"),
                "day_high": agg.get("h"),
                "day_low": agg.get("l"),
                "day_close": agg.get("c"),
                "day_volume": agg.get("v", 0),
                "day_vwap": agg.get("vw"),
                "change": None,
                "change_percent": None,
                "bid": None,
                "ask": None,
                "bid_size": None,
                "ask_size": None,
                "midpoint": agg.get("c"),  # Use close as proxy
                "underlying_price": None,
            }

        tasks = [fetch_prev(c) for c in contracts[:limit]]
        results = await asyncio.gather(*tasks, return_exceptions=True)
        for r in results:
            if isinstance(r, dict):
                chain.append(r)

        return chain

    def _parse_snapshot_chain(self, results: list) -> list[dict]:
        """Parse the snapshot options chain response (higher-tier plans)."""
        chain = []
        for r in results:
            greeks = r.get("greeks", {})
            day = r.get("day", {})
            details = r.get("details", {})
            last_quote = r.get("last_quote", {})

            chain.append({
                "ticker": details.get("ticker", ""),
                "strike_price": details.get("strike_price"),
                "expiration_date": details.get("expiration_date"),
                "contract_type": details.get("contract_type"),
                "exercise_style": details.get("exercise_style"),
                "break_even_price": r.get("break_even_price"),
                "open_interest": r.get("open_interest", 0),
                "implied_volatility": r.get("implied_volatility"),
                "delta": greeks.get("delta"),
                "gamma": greeks.get("gamma"),
                "theta": greeks.get("theta"),
                "vega": greeks.get("vega"),
                "day_open": day.get("open"),
                "day_high": day.get("high"),
                "day_low": day.get("low"),
                "day_close": day.get("close"),
                "day_volume": day.get("volume", 0),
                "day_vwap": day.get("vwap"),
                "change": day.get("change"),
                "change_percent": day.get("change_percent"),
                "bid": last_quote.get("bid"),
                "ask": last_quote.get("ask"),
                "bid_size": last_quote.get("bid_size"),
                "ask_size": last_quote.get("ask_size"),
                "midpoint": last_quote.get("midpoint"),
                "underlying_price": r.get("underlying_asset", {}).get("price"),
            })
        return chain

    # ── Technical Indicators ──────────────────────────────────────
    async def get_sma(self, ticker: str, window: int = 20, timespan: str = "day", limit: int = 200) -> list[dict]:
        resp = await self._http.get(
            f"/v1/indicators/sma/{ticker}",
            params={"timespan": timespan, "window": window, "limit": limit, "order": "desc"},
        )
        data = resp.json()
        return [
            {"timestamp": v.get("timestamp"), "value": v.get("value")}
            for v in data.get("results", {}).get("values", [])
        ]

    async def get_ema(self, ticker: str, window: int = 20, timespan: str = "day", limit: int = 200) -> list[dict]:
        resp = await self._http.get(
            f"/v1/indicators/ema/{ticker}",
            params={"timespan": timespan, "window": window, "limit": limit, "order": "desc"},
        )
        data = resp.json()
        return [
            {"timestamp": v.get("timestamp"), "value": v.get("value")}
            for v in data.get("results", {}).get("values", [])
        ]

    async def get_rsi(self, ticker: str, window: int = 14, timespan: str = "day", limit: int = 200) -> list[dict]:
        resp = await self._http.get(
            f"/v1/indicators/rsi/{ticker}",
            params={"timespan": timespan, "window": window, "limit": limit, "order": "desc"},
        )
        data = resp.json()
        return [
            {"timestamp": v.get("timestamp"), "value": v.get("value")}
            for v in data.get("results", {}).get("values", [])
        ]

    async def get_macd(self, ticker: str, timespan: str = "day", limit: int = 200) -> list[dict]:
        resp = await self._http.get(
            f"/v1/indicators/macd/{ticker}",
            params={"timespan": timespan, "limit": limit, "order": "desc"},
        )
        data = resp.json()
        return [
            {
                "timestamp": v.get("timestamp"),
                "value": v.get("value"),
                "signal": v.get("signal"),
                "histogram": v.get("histogram"),
            }
            for v in data.get("results", {}).get("values", [])
        ]

    # ── Ticker Info ───────────────────────────────────────────────
    async def get_ticker_details(self, ticker: str) -> dict:
        resp = await self._http.get(f"/v3/reference/tickers/{ticker}")
        data = resp.json()
        r = data.get("results", {})
        return {
            "ticker": r.get("ticker"),
            "name": r.get("name"),
            "market_cap": r.get("market_cap"),
            "description": r.get("description"),
            "homepage_url": r.get("homepage_url"),
            "total_employees": r.get("total_employees"),
            "list_date": r.get("list_date"),
            "sic_description": r.get("sic_description"),
            "icon_url": r.get("branding", {}).get("icon_url"),
        }

    # ── News ──────────────────────────────────────────────────────
    async def get_news(self, ticker: str | None = None, limit: int = 20) -> list[dict]:
        params: dict[str, Any] = {"limit": limit, "order": "desc"}
        if ticker:
            params["ticker"] = ticker
        resp = await self._http.get("/v2/reference/news", params=params)
        data = resp.json()
        return [
            {
                "id": n.get("id"),
                "title": n.get("title"),
                "author": n.get("author"),
                "published_utc": n.get("published_utc"),
                "article_url": n.get("article_url"),
                "tickers": n.get("tickers", []),
                "description": n.get("description"),
                "image_url": n.get("image_url"),
                "publisher": n.get("publisher", {}).get("name"),
            }
            for n in data.get("results", [])
        ]

    # ── Short Interest / Short Volume ─────────────────────────────
    async def get_short_interest(self, ticker: str) -> dict | None:
        """Get latest short interest data for a ticker."""
        resp = await self._http.get(
            "/stocks/v1/short-interest",
            params={"ticker": ticker, "limit": 1, "order": "desc", "sort": "settlement_date"},
        )
        if resp.status_code != 200:
            return None
        results = resp.json().get("results", [])
        if not results:
            return None
        r = results[0]
        return {
            "short_interest": r.get("short_interest"),
            "settlement_date": r.get("settlement_date"),
            "avg_daily_volume": r.get("avg_daily_volume"),
            "days_to_cover": r.get("days_to_cover"),
        }

    async def get_short_volume(self, ticker: str, limit: int = 5) -> list[dict]:
        """Get recent daily short volume ratios."""
        resp = await self._http.get(
            "/stocks/v1/short-volume",
            params={"ticker": ticker, "limit": limit, "order": "desc", "sort": "date"},
        )
        if resp.status_code != 200:
            return []
        return [
            {
                "short_volume": r.get("short_volume"),
                "total_volume": r.get("total_volume"),
                "short_volume_ratio": r.get("short_volume_ratio"),
                "date": r.get("date"),
            }
            for r in resp.json().get("results", [])
        ]

    # ── Benzinga (Partner API) ─────────────────────────────────────
    async def get_consensus_ratings(self, ticker: str) -> dict | None:
        """Get Benzinga consensus analyst ratings."""
        resp = await self._http.get(f"/benzinga/v1/consensus-ratings/{ticker}")
        if resp.status_code != 200:
            return None
        data = resp.json()
        results = data.get("results", data)
        r = results[0] if isinstance(results, list) and results else results
        if not r or not isinstance(r, dict):
            return None
        return {
            "ticker": ticker,
            "consensus_rating": r.get("consensus_rating"),
            "consensus_rating_value": r.get("consensus_rating_value"),
            "consensus_price_target": r.get("consensus_price_target"),
            "buy_ratings": r.get("buy_ratings", 0),
            "hold_ratings": r.get("hold_ratings", 0),
            "sell_ratings": r.get("sell_ratings", 0),
            "strong_buy_ratings": r.get("strong_buy_ratings", 0),
            "high_price_target": r.get("high_price_target"),
            "low_price_target": r.get("low_price_target"),
        }

    async def get_earnings(self, ticker: str, limit: int = 4) -> list[dict]:
        """Get recent earnings data from Benzinga."""
        resp = await self._http.get(
            "/benzinga/v1/earnings",
            params={"ticker": ticker, "limit": limit, "sort": "date", "order": "desc"},
        )
        if resp.status_code != 200:
            return []
        return [
            {
                "actual_eps": r.get("actual_eps"),
                "estimated_eps": r.get("estimated_eps"),
                "eps_surprise": r.get("eps_surprise"),
                "eps_surprise_percent": r.get("eps_surprise_percent"),
                "actual_revenue": r.get("actual_revenue"),
                "estimated_revenue": r.get("estimated_revenue"),
                "revenue_surprise_percent": r.get("revenue_surprise_percent"),
                "date": r.get("date"),
                "fiscal_period": r.get("fiscal_period"),
                "fiscal_year": r.get("fiscal_year"),
            }
            for r in resp.json().get("results", [])
        ]

    async def get_analyst_ratings(self, ticker: str, limit: int = 10) -> list[dict]:
        """Get recent analyst upgrades/downgrades from Benzinga."""
        resp = await self._http.get(
            "/benzinga/v1/ratings",
            params={"ticker": ticker, "limit": limit, "sort": "date", "order": "desc"},
        )
        if resp.status_code != 200:
            return []
        return [
            {
                "analyst": r.get("analyst"),
                "firm": r.get("firm"),
                "rating": r.get("rating"),
                "rating_action": r.get("rating_action"),
                "price_target": r.get("price_target"),
                "previous_rating": r.get("previous_rating"),
                "date": r.get("date"),
            }
            for r in resp.json().get("results", [])
        ]

    # ── Fed / Economy Data ─────────────────────────────────────────
    async def get_treasury_yields(self, limit: int = 30) -> list[dict]:
        """Get recent treasury yield curve data (most recent first)."""
        # Fed API returns chronologically from oldest; use date filter for recent data
        from datetime import datetime, timedelta
        start = (datetime.now() - timedelta(days=90)).strftime("%Y-%m-%d")
        resp = await self._http.get(
            "/fed/v1/treasury-yields",
            params={"limit": min(limit, 250), "date.gte": start},
        )
        if resp.status_code != 200:
            return []
        results = [
            {
                "yield_1_month": r.get("yield_1_month"),
                "yield_3_month": r.get("yield_3_month"),
                "yield_6_month": r.get("yield_6_month"),
                "yield_1_year": r.get("yield_1_year"),
                "yield_2_year": r.get("yield_2_year"),
                "yield_5_year": r.get("yield_5_year"),
                "yield_10_year": r.get("yield_10_year"),
                "yield_30_year": r.get("yield_30_year"),
                "date": r.get("date"),
            }
            for r in resp.json().get("results", [])
        ]
        # Reverse so most recent is first (API returns chronological)
        results.reverse()
        return results[:limit]

    async def get_inflation(self, limit: int = 12) -> list[dict]:
        """Get recent inflation data (CPI, PCE) — most recent first."""
        from datetime import datetime, timedelta
        start = (datetime.now() - timedelta(days=730)).strftime("%Y-%m-%d")
        resp = await self._http.get(
            "/fed/v1/inflation",
            params={"limit": min(limit, 250), "date.gte": start},
        )
        if resp.status_code != 200:
            return []
        results = [
            {
                "cpi": r.get("cpi"),
                "cpi_core": r.get("cpi_core"),
                "cpi_year_over_year": r.get("cpi_year_over_year"),
                "pce": r.get("pce"),
                "pce_core": r.get("pce_core"),
                "pce_spending": r.get("pce_spending"),
                "date": r.get("date"),
            }
            for r in resp.json().get("results", [])
        ]
        # Reverse so most recent is first (API returns chronological)
        results.reverse()
        return results[:limit]

    async def close(self):
        await self._http.aclose()


def _snapshot_to_dict(snap: Any) -> dict:
    """Convert a Polygon snapshot object to a plain dict."""
    day = snap.day or type("", (), {})()
    prev = snap.prev_day or type("", (), {})()
    return {
        "ticker": getattr(snap, "ticker", ""),
        "price": getattr(snap, "updated", None) and getattr(snap.day, "close", None),
        "change": getattr(day, "close", 0) and getattr(prev, "close", 0) and (getattr(day, "close", 0) - getattr(prev, "close", 0)),
        "change_percent": getattr(snap, "todays_change_percent", 0),
        "volume": getattr(day, "volume", 0),
        "open": getattr(day, "open", 0),
        "high": getattr(day, "high", 0),
        "low": getattr(day, "low", 0),
        "close": getattr(day, "close", 0),
        "vwap": getattr(day, "vwap", 0),
        "prev_close": getattr(prev, "close", 0),
        "updated": getattr(snap, "updated", None),
    }


# Singleton
massive = MassiveREST()
