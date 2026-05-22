"""Stock Terminal Backend — FastAPI application."""

import asyncio
import json
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from config import settings
from core.ws_manager import manager
from core.cache import cache
from api.routes_signals import router as signals_router
from api.routes_scanner import router as scanner_router
from api.routes_benzinga import router as benzinga_router
from api.routes_macro import router as macro_router
from api.routes_chart import router as chart_router
from api.routes_settings import router as settings_router
from api.routes_insider import router as insider_router
from api.routes_gann import router as gann_router
from api.routes_backtest import router as backtest_router
from api.routes_actionable import router as actionable_router
from api.routes_pairs import router as pairs_router
from api.routes_volume import router as volume_router
from api.routes_springboard import router as springboard_router
from api.routes_rainbow import router as rainbow_router
from api.routes_montecarlo import router as montecarlo_router
from api.routes_regime_mc import router as regime_mc_router
from api.routes_box import router as box_router
from api.routes_alerts import router as alerts_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    print("Starting Stock Terminal Backend...")
    print(f"API Key configured: {bool(settings.MASSIVE_API_KEY)}")

    # Initialize insider data pipeline
    from insider.store import init_db
    init_db()

    # Launch background SEC EDGAR data fetch
    async def _run_pipeline():
        try:
            from insider.analyzer import run_data_pipeline
            from core.massive_client import massive
            await run_data_pipeline(massive)
        except Exception as e:
            print(f"Insider pipeline error: {e}")

    asyncio.create_task(_run_pipeline())

    # Launch background alert checker (every 30s)
    async def _alert_checker():
        from core.alert_engine import alert_engine
        await asyncio.sleep(10)  # Wait for startup
        while True:
            try:
                fired = await alert_engine.check_all()
                for payload in fired:
                    await manager.broadcast({"type": "alert", "data": payload})
            except Exception as e:
                print(f"Alert checker error: {e}")
            await asyncio.sleep(30)

    asyncio.create_task(_alert_checker())

    yield
    # Shutdown
    from core.massive_client import massive
    from insider.edgar import edgar_client
    await massive.close()
    await edgar_client.close()
    cache.clear()
    print("Stock Terminal Backend stopped.")


app = FastAPI(
    title="Stock Terminal API",
    description="Bloomberg-like terminal with GARCH, Rainbow, and Insider Conviction signals",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers
app.include_router(signals_router)
app.include_router(scanner_router)
app.include_router(benzinga_router)
app.include_router(macro_router)
app.include_router(chart_router)
app.include_router(settings_router)
app.include_router(insider_router)
app.include_router(gann_router)
app.include_router(backtest_router)
app.include_router(actionable_router)
app.include_router(pairs_router)
app.include_router(volume_router)
app.include_router(springboard_router)
app.include_router(rainbow_router)
app.include_router(montecarlo_router)
app.include_router(regime_mc_router)
app.include_router(box_router)
app.include_router(alerts_router)


@app.get("/api/health")
async def health():
    return {"status": "ok", "version": "1.0.0"}


@app.get("/api/market/overview")
async def market_overview():
    """Quick market overview — major indices and watchlist."""
    from core.massive_client import massive

    cache_key = "market:overview"
    cached = cache.get(cache_key)
    if cached:
        return cached

    watchlist_data = []
    for ticker in settings.DEFAULT_WATCHLIST:
        snap = massive.get_snapshot(ticker)
        if snap:
            watchlist_data.append(snap)

    result = {"watchlist": watchlist_data}
    cache.set(cache_key, result, ttl=10)
    return result


@app.get("/api/market/news")
async def market_news(ticker: str | None = None, limit: int = 20):
    """Get latest market news."""
    from core.massive_client import massive
    return await massive.get_news(ticker, limit)


@app.get("/api/ticker/{ticker}/details")
async def ticker_details(ticker: str):
    """Get ticker details and company info."""
    from core.massive_client import massive
    return await massive.get_ticker_details(ticker.upper())


# ── WebSocket for real-time updates ──────────────────────────────
@app.websocket("/ws")
async def websocket_endpoint(ws: WebSocket):
    await manager.connect(ws)
    try:
        while True:
            data = await ws.receive_text()
            msg = json.loads(data)
            action = msg.get("action")

            if action == "subscribe":
                tickers = msg.get("tickers", [])
                # Send initial snapshots
                from core.massive_client import massive
                for ticker in tickers:
                    snap = massive.get_snapshot(ticker)
                    if snap:
                        await manager.send_personal(ws, {
                            "type": "snapshot",
                            "data": snap,
                        })

            elif action == "get_signal":
                ticker = msg.get("ticker", "").upper()
                if ticker:
                    # Import here to avoid circular
                    from api.routes_signals import get_signals
                    signal = await get_signals(ticker)
                    await manager.send_personal(ws, {
                        "type": "signal",
                        "data": signal,
                    })

    except WebSocketDisconnect:
        manager.disconnect(ws)
    except Exception:
        manager.disconnect(ws)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
