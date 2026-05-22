# CLAUDE.md — Stock Terminal Technical Manifest

> Bloomberg-like US equity swing-trading terminal. Python FastAPI backend (port 8000)
> with Next.js frontend (port 3003). Uses Polygon.io (via "Massive API") for market data
> and SEC EDGAR for insider trading analysis.

---

## Table of Contents

1. [Build & Run Commands](#1-build--run-commands)
2. [File Tree](#2-file-tree)
3. [Tech Stack](#3-tech-stack)
4. [System Architecture](#4-system-architecture)
5. [Environment Variables](#5-environment-variables)
6. [Massive API Integration — Data Flow](#6-massive-api-integration--data-flow)
7. [External API Endpoint Map (Polygon.io)](#7-external-api-endpoint-map-polygonio)
8. [Internal API Endpoint Map](#8-internal-api-endpoint-map)
9. [Signal Engine Reference](#9-signal-engine-reference)
10. [Backtest Engine Reference](#10-backtest-engine-reference)
11. [Actionable Scanner Reference](#11-actionable-scanner-reference)
12. [Insider Pipeline Reference](#12-insider-pipeline-reference)
13. [Gann Square of 9 Reference](#13-gann-square-of-9-reference)
14. [Caching Strategy](#14-caching-strategy)
15. [Rate Limiting & Concurrency](#15-rate-limiting--concurrency)
16. [Error Handling Patterns](#16-error-handling-patterns)
17. [Code Conventions](#17-code-conventions)
18. [Key Technical Decisions](#18-key-technical-decisions)
19. [Database Schema](#19-database-schema)
20. [Unfinished Tasks & Planned Features](#20-unfinished-tasks--planned-features)

---

## 1. Build & Run Commands

### Prerequisites

- Python 3.11+
- Node.js 18+
- Polygon.io API key

### Quick Start

```bash
# 1. Configure environment
cp backend/.env.example backend/.env
# Edit backend/.env → set MASSIVE_API_KEY=your_polygon_key

# 2. Backend (terminal 1)
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# 3. Frontend (terminal 2)
cd frontend
npm install
npm run dev        # Runs on port 3003 with Turbopack
```

### Combined Launcher

```bash
chmod +x start.sh && ./start.sh
```

### URLs

| Service | URL |
|---------|-----|
| Frontend | http://localhost:3003 |
| Backend | http://localhost:8000 |
| API Docs (Swagger) | http://localhost:8000/docs |

### Frontend Scripts

```bash
npm run dev        # Dev server (Turbopack, port 3003)
npm run build      # Production build
npm run start      # Production server (port 3003)
```

---

## 2. File Tree

```
stock-terminal/
├── .gitignore
├── start.sh                              # Launch both servers
├── CLAUDE.md                             # This file
├── .claude/
│   └── launch.json                       # Claude Code dev server config
│
├── backend/
│   ├── .env                              # Environment secrets (git-ignored)
│   ├── .env.example                      # Template for env vars
│   ├── config.py                         # Settings class (loads .env)
│   ├── main.py                           # FastAPI app entry, CORS, routers, WS, lifespan
│   ├── requirements.txt                  # Python dependencies (pinned)
│   ├── insider_data.db                   # SQLite DB (SEC insider data, auto-created)
│   │
│   ├── api/                              # ── API Route Modules ──
│   │   ├── __init__.py
│   │   ├── routes_actionable.py          # POST /api/scanner/actionable
│   │   ├── routes_backtest.py            # POST /api/backtest/run
│   │   ├── routes_chart.py               # GET  /api/chart/aggs|snapshot|indicators
│   │   ├── routes_gann.py                # GET  /api/gann/price-range/{ticker}
│   │   ├── routes_insider.py             # GET  /api/insider/leaderboard|feed|clusters|...
│   │   ├── routes_options.py             # GET  /api/options/chain|expirations
│   │   ├── routes_scanner.py             # GET  /api/scanner/presets|run/{type}
│   │   ├── routes_settings.py            # GET/PUT /api/settings/api-keys|watchlist|...
│   │   └── routes_signals.py             # GET  /api/signals/{ticker}
│   │
│   ├── backtest/                         # ── Backtesting Engine ──
│   │   ├── __init__.py
│   │   ├── engine.py                     # Trade simulator, metrics calculator, orchestrator
│   │   └── strategies.py                 # Array-based signal generators (5 strategies)
│   │
│   ├── core/                             # ── Core Infrastructure ──
│   │   ├── __init__.py
│   │   ├── cache.py                      # In-memory TTL cache (MemoryCache)
│   │   ├── massive_client.py             # Polygon.io REST + httpx wrapper (MassiveREST)
│   │   └── ws_manager.py                 # WebSocket ConnectionManager
│   │
│   ├── data/
│   │   └── __init__.py
│   │
│   ├── insider/                          # ── SEC EDGAR Insider Pipeline ──
│   │   ├── __init__.py
│   │   ├── analyzer.py                   # Alpha score computation + data pipeline runner
│   │   ├── edgar.py                      # SEC EDGAR Form 4 fetcher + XML parser
│   │   ├── sp500.py                      # S&P 500 tickers, sectors, priority list
│   │   └── store.py                      # SQLite CRUD (purchases, alpha_scores, progress)
│   │
│   ├── scanner/                          # ── Market Scanners ──
│   │   ├── __init__.py
│   │   ├── actionable.py                 # Universe scan engine (ATR stops, Gann targets, sizing)
│   │   ├── screener.py                   # Preset scans (gainers, losers, volume, gaps)
│   │   └── universe.py                   # DOW30 + NASDAQ100 ticker definitions
│   │
│   └── signals/                          # ── Live Signal Models ──
│       ├── __init__.py
│       ├── composite.py                  # Weighted signal aggregation (4 models → 1 score)
│       ├── garch.py                      # GARCH(1,1) volatility model (arch library)
│       ├── models.py                     # SignalType enum, SignalResult, CompositeSignal
│       ├── momentum.py                   # RSI(14) + MACD(12,26,9) + EMA crossover
│       ├── options_flow.py               # P/C ratio, IV skew, max pain, unusual activity
│       └── rainbow.py                    # 10-level recursive SMA oscillator
│
└── frontend/
    ├── package.json                      # Node dependencies + scripts
    ├── tsconfig.json                     # TypeScript config
    ├── next.config.ts                    # API proxy rewrites → localhost:8000
    ├── postcss.config.mjs                # PostCSS + Tailwind
    ├── next-env.d.ts                     # Next.js type declarations
    │
    └── src/
        ├── app/
        │   ├── layout.tsx                # Root layout
        │   ├── page.tsx                  # Entry page (renders TopBar + Dashboard)
        │   └── globals.css               # Global styles + Tailwind imports
        │
        ├── components/
        │   ├── backtest/
        │   │   └── BacktestTerminal.tsx  # Equity curves, strategy cards, trade log
        │   ├── chart/
        │   │   └── PriceChart.tsx        # Candlestick/line chart (lightweight-charts v5)
        │   ├── gann/
        │   │   └── GannTerminal.tsx      # Gann Square of 9 interactive visualization
        │   ├── insider/
        │   │   └── InsiderTerminal.tsx   # Leaderboard, feed, clusters, sector stats
        │   ├── market/
        │   │   ├── NewsPanel.tsx         # Market news feed with article links
        │   │   └── Watchlist.tsx         # Ticker watchlist with live price updates
        │   ├── options/
        │   │   └── OptionsChain.tsx      # Options chain table with Greeks
        │   ├── scanner/
        │   │   ├── ActionableScanner.tsx # Alpha Scanner (trade plan cards with signals)
        │   │   └── ScannerPanel.tsx      # Basic preset scanner (gainers, gaps, volume)
        │   ├── settings/
        │   │   └── SettingsPanel.tsx     # API keys, watchlist, signal weight config
        │   ├── signals/
        │   │   └── SignalPanel.tsx       # Composite gauge, component bars, Gann S/R
        │   ├── terminal/
        │   │   ├── Dashboard.tsx         # Main layout engine (12-col grid + panel routing)
        │   │   └── TopBar.tsx            # Navigation, search, ticker, connection status
        │   └── ui/
        │       ├── GlowCard.tsx          # Dark themed container with glow border
        │       ├── ScoreGauge.tsx         # Circular signal gauge (-100 to +100)
        │       └── SignalBadge.tsx        # BUY/SELL/NEUTRAL badge with text glow
        │
        ├── hooks/
        │   ├── useSignals.ts             # Auto-fetch composite signal (30s polling)
        │   └── useWebSocket.ts           # WebSocket connection + reconnect manager
        │
        └── lib/
            ├── api.ts                    # Typed API client + all TypeScript interfaces
            ├── gann.ts                   # Gann Square of 9 math + signal generation
            ├── store.ts                  # Zustand global state (ticker, panel, watchlist)
            └── theme.ts                  # Theme color utilities
```

---

## 3. Tech Stack

### Backend

| Package | Version | Purpose |
|---------|---------|---------|
| fastapi | 0.115.6 | Web framework (async, auto-docs) |
| uvicorn[standard] | 0.34.0 | ASGI server |
| polygon-api-client | 1.14.2 | Polygon.io SDK (REST + WebSocket) |
| httpx | 0.28.1 | Async HTTP client (options, indicators) |
| numpy | 2.2.1 | Numerical computation (signals, backtest) |
| pandas | 2.2.3 | Data manipulation (insider pipeline) |
| arch | 7.2.0 | GARCH(1,1) volatility modeling |
| scipy | 1.15.0 | Statistical functions |
| pydantic | 2.10.4 | Request/response validation |
| python-dotenv | 1.0.1 | Environment variable loading |
| boto3 | 1.36.2 | AWS S3 client (flat file storage) |
| apscheduler | 3.10.4 | Background task scheduling |

### Frontend

| Package | Version | Purpose |
|---------|---------|---------|
| next | 16.1.6 | React framework (Turbopack dev) |
| react / react-dom | 19.2.4 | UI library |
| typescript | 5.9.3 | Type safety |
| tailwindcss | 4.2.1 | Utility-first CSS |
| lightweight-charts | 5.1.0 | TradingView chart library |
| zustand | 5.0.11 | Lightweight state management |
| postcss | 8.5.6 | CSS processing |

---

## 4. System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  BROWSER  (localhost:3003)                                   │
│  Next.js 16 + React 19 + Tailwind 4                        │
│                                                              │
│  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐      │
│  │Dashboard │ │Backtest  │ │Alpha     │ │Insider   │ ...    │
│  │(12-col   │ │Terminal  │ │Scanner   │ │Terminal  │        │
│  │ grid)    │ │(equity   │ │(trade    │ │(SEC      │        │
│  │          │ │ curves)  │ │ plans)   │ │ Form 4)  │        │
│  └────┬─────┘ └────┬─────┘ └────┬─────┘ └────┬─────┘      │
│       │             │            │             │             │
│  ┌────┴─────────────┴────────────┴─────────────┴──────┐     │
│  │  lib/api.ts — Typed fetch client                    │     │
│  │  lib/store.ts — Zustand (ticker, panel, watchlist)  │     │
│  │  lib/gann.ts — Client-side Gann Square of 9 math   │     │
│  └────────────────────┬───────────────────────────────┘     │
└───────────────────────│─────────────────────────────────────┘
                        │ next.config.ts rewrites
                        │ /api/* → localhost:8000/api/*
                        ▼
┌─────────────────────────────────────────────────────────────┐
│  BACKEND  (localhost:8000)                                   │
│  FastAPI + Uvicorn                                          │
│                                                              │
│  ┌─────────────────────────────────────────────────────┐    │
│  │  API Layer (10 route modules)                        │    │
│  │  signals · chart · options · scanner · insider       │    │
│  │  gann · backtest · actionable · settings             │    │
│  └──────────┬──────────────────────────────────────────┘    │
│             │                                                │
│  ┌──────────┴──────────────────────────────────────────┐    │
│  │  Business Logic                                      │    │
│  │  signals/  → 4 models (GARCH, Rainbow, Options, Mom) │    │
│  │  backtest/ → 5 array strategies + trade simulator    │    │
│  │  scanner/  → Universe scan + trade plan builder      │    │
│  │  insider/  → SEC EDGAR pipeline + alpha scoring      │    │
│  └──────────┬──────────────────────────────────────────┘    │
│             │                                                │
│  ┌──────────┴──────────────────────────────────────────┐    │
│  │  Core Infrastructure                                 │    │
│  │  massive_client.py → Polygon.io REST + HTTP wrapper  │    │
│  │  cache.py          → In-memory TTL cache             │    │
│  │  ws_manager.py     → WebSocket broadcast             │    │
│  │  config.py         → .env settings + defaults        │    │
│  └──────────┬──────────────────────────────────────────┘    │
└─────────────│───────────────────────────────────────────────┘
              │
              ▼
┌─────────────────────────────┐  ┌────────────────────────────┐
│  Polygon.io (Massive API)   │  │  SEC EDGAR                  │
│  api.polygon.io             │  │  efts.sec.gov               │
│  ─ Aggregates (OHLCV bars)  │  │  ─ Form 4 filings (insider) │
│  ─ Snapshots (live prices)  │  │  ─ CIK ticker mapping       │
│  ─ Options chains + Greeks  │  │  ─ Rate: 3 concurrent,      │
│  ─ Technical indicators     │  │    0.25s gap, retry w/       │
│  ─ News + Ticker details    │  │    exponential backoff       │
└─────────────────────────────┘  └────────────────────────────┘
```

### Frontend Panel Routing

`store.activePanel` drives what Dashboard.tsx renders:

| Panel Key | Component | Layout |
|-----------|-----------|--------|
| `dashboard` | 12-col grid: Watchlist + Chart + Signals + Scanner + News | Multi-widget |
| `options` | Watchlist + OptionsChain | Split |
| `scanner` | Watchlist + Chart + ScannerPanel | Split |
| `insider` | InsiderTerminal | Full-screen |
| `gann` | GannTerminal | Full-screen |
| `backtest` | BacktestTerminal | Full-screen |
| `alpha-scanner` | ActionableScanner | Full-screen |
| `settings` | SettingsPanel | Full-screen |

---

## 5. Environment Variables

```env
# ── Required ──────────────────────────────────────
MASSIVE_API_KEY=              # Polygon.io API key (market data access)

# ── Optional (S3 flat file storage) ───────────────
MASSIVE_S3_ACCESS_KEY_ID=
MASSIVE_S3_SECRET_ACCESS_KEY=
MASSIVE_S3_ENDPOINT=https://files.massive.com
MASSIVE_S3_BUCKET=flatfiles
```

### Application Constants (config.py, not env vars)

| Setting | Default | Description |
|---------|---------|-------------|
| `CORS_ORIGINS` | `["http://localhost:3003", "http://127.0.0.1:3000"]` | Allowed origins |
| `DEFAULT_WATCHLIST` | `["AAPL","MSFT","GOOGL","TSLA","NVDA","AMZN","META","SPY","QQQ","AMD"]` | Initial watchlist |
| `GARCH_WEIGHT` | 0.30 | Composite signal weight |
| `RAINBOW_WEIGHT` | 0.30 | Composite signal weight |
| `OPTIONS_WEIGHT` | 0.25 | Composite signal weight |
| `MOMENTUM_WEIGHT` | 0.15 | Composite signal weight |

---

## 6. Massive API Integration — Data Flow

### Signal Computation Flow (per ticker)

```
User loads dashboard for AAPL
        │
        ▼
Frontend fires 4 parallel requests:
  GET /api/chart/aggs/AAPL?timespan=day
  GET /api/signals/AAPL
  GET /api/chart/snapshot/AAPL
  GET /api/gann/price-range/AAPL?days=180
        │
        ▼
Backend checks in-memory cache (TTL 15-60s)
  HIT  → return immediately
  MISS → fetch from Polygon.io
        │
        ▼
6 parallel Polygon API calls (asyncio.gather):
  1. massive.get_aggs()      → 365 days OHLCV
  2. massive.get_options_chain() → calls + puts + Greeks
  3. massive.get_rsi(14)     → RSI values
  4. massive.get_macd()      → MACD line + signal + histogram
  5. massive.get_ema(12)     → Short EMA
  6. massive.get_ema(26)     → Long EMA
        │
        ▼
Signal computation (in-process, no external calls):
  ┌─────────────────────────────────────────┐
  │ GARCH(1,1)    arch library fitting  30% │
  │ Rainbow Osc   10-level SMA bands    30% │
  │ Options Flow  P/C, IV skew, pain    25% │
  │ Momentum      RSI+MACD+EMA cross    15% │
  └──────────────┬──────────────────────────┘
                 ▼
  Composite: weighted_sum → clamp [-100,+100]
  Confidence: % of models agreeing on direction
  Action: STRONG_BUY | BUY | NEUTRAL | SELL | STRONG_SELL
        │
        ▼
Response cached (TTL 30s) → returned to frontend
```

### Actionable Scanner Flow (122 stocks)

```
POST /api/scanner/actionable { universe: "all", risk_per_trade: 500 }
        │
        ▼
Step 1: massive.get_all_snapshots()     ← 1 API call for all prices
        │
        ▼
Step 2: For each of 122 tickers (Semaphore(10)):
        massive.get_aggs(ticker, 1, "day", 365d)
        ← 122 API calls batched with concurrency limit
        ← Each result cached 300s
        │
        ▼
Step 3: For each ticker (in thread pool):
        Compute rainbow_signals(closes)     ← numpy array
        Compute momentum_signals(closes)    ← numpy array
        Compute garch_signals(closes)       ← numpy array
        Compute gann_signals(closes,h,l)    ← numpy array
        Compute composite = 35%R + 35%M + 30%G
        │
        ▼
Step 4: Build trade plan:
        Entry  = current price
        Stop   = tightest of (ATR×2, Gann S1, Swing Low) ≥1.5% away
        T1     = Gann R1 or 1.5×risk
        T2     = 2×risk
        T3     = 3×risk
        Shares = risk_per_trade / (entry - stop)
        │
        ▼
Step 5: Filter (composite > ±10), sort by confluence
        Return { results: TradePlan[], scan_time, buy_count, sell_count }
        ← Cached 300s
```

---

## 7. External API Endpoint Map (Polygon.io)

| Polygon Endpoint | Used By | Parameters | Key Fields Returned |
|------------------|---------|------------|---------------------|
| `SDK: get_aggs()` | Chart, Signals, Backtest, Scanner, Gann | ticker, multiplier, timespan, from, to, limit(5000) | `timestamp, open, high, low, close, volume, vwap, transactions` |
| `SDK: get_snapshot_ticker()` | Chart snapshot, Watchlist | ticker | `ticker, price, change, change_percent, volume, open, high, low, close, vwap, prev_close` |
| `SDK: get_snapshot_all()` | Scanner (preset + actionable) | — | Full snapshot for every US stock |
| `SDK: get_snapshot_direction()` | Scanner (gainers/losers) | direction | Top movers by % change |
| `GET /v3/snapshot/options/{t}` | Options chain (paid tier) | expiration_date, strike_price, contract_type, limit | `strike, expiry, type, greeks(d,g,t,v), OI, IV, bid/ask, break_even, underlying_price` |
| `GET /v3/reference/options/contracts` | Options chain (free fallback) | underlying_ticker, expired, contract_type | `ticker, strike_price, expiration_date, contract_type` |
| `GET /v2/aggs/ticker/{opt}/prev` | Options pricing (free fallback) | — | `o, h, l, c, v, vw` per option contract |
| `GET /v1/indicators/sma/{t}` | Technical indicators | window(20,50), timespan, limit | `timestamp, value` |
| `GET /v1/indicators/ema/{t}` | Technical indicators, Signals | window(12,26), timespan, limit | `timestamp, value` |
| `GET /v1/indicators/rsi/{t}` | Technical indicators, Signals | window(14), timespan, limit | `timestamp, value` |
| `GET /v1/indicators/macd/{t}` | Technical indicators, Signals | timespan, limit | `timestamp, value, signal, histogram` |
| `GET /v3/reference/tickers/{t}` | Ticker details | — | `ticker, name, market_cap, description, homepage_url, employees, list_date, sic_description` |
| `GET /v2/reference/news` | News feed | ticker(optional), limit | `id, title, author, published_utc, article_url, tickers[], description, image_url, publisher` |

---

## 8. Internal API Endpoint Map

### Global (main.py)

| Method | Path | Cache | Description |
|--------|------|-------|-------------|
| GET | `/api/health` | — | `{status: "ok", version: "1.0.0"}` |
| GET | `/api/market/overview` | 10s | Watchlist snapshots for default tickers |
| GET | `/api/market/news` | — | News articles (optional ticker filter) |
| GET | `/api/ticker/{t}/details` | — | Company name, market cap, description |
| WS | `/ws` | — | Real-time: subscribe (snapshots), get_signal |

### Signals (`/api/signals`)

| Method | Path | Cache | Description |
|--------|------|-------|-------------|
| GET | `/{ticker}` | 30s | Composite signal (all 4 models + confidence) |
| GET | `/{ticker}/garch` | 30s | GARCH volatility signal only |
| GET | `/{ticker}/rainbow` | 30s | Rainbow Oscillator signal only |

### Chart (`/api/chart`)

| Method | Path | Cache | Description |
|--------|------|-------|-------------|
| GET | `/aggs/{ticker}` | 15s | OHLCV bars (day/hour/minute/week/month) |
| GET | `/snapshot/{ticker}` | — | Current price snapshot |
| GET | `/indicators/{ticker}` | 15s | SMA(20,50), EMA(12,26), RSI(14), MACD |

### Options (`/api/options`)

| Method | Path | Cache | Description |
|--------|------|-------|-------------|
| GET | `/chain/{ticker}` | 30s | Full chain with Greeks (calls + puts + summary) |
| GET | `/expirations/{ticker}` | 120s | Available expiration dates |

### Scanner (`/api/scanner`)

| Method | Path | Cache | Description |
|--------|------|-------|-------------|
| GET | `/presets` | — | List 9 available scan types |
| GET | `/run/{scan_type}` | 30s | Run preset scan (gainers, losers, volume, gaps) |
| POST | `/actionable` | 300s | Universe scan → trade plans (entry/stop/targets/sizing) |

### Backtest (`/api/backtest`)

| Method | Path | Cache | Description |
|--------|------|-------|-------------|
| POST | `/run` | 300s | Run all 5 strategies on historical data for a ticker |

### Gann (`/api/gann`)

| Method | Path | Cache | Description |
|--------|------|-------|-------------|
| GET | `/price-range/{ticker}` | 60s | Period high, low, dates for Gann level computation |

### Insider (`/api/insider`)

| Method | Path | Cache | Description |
|--------|------|-------|-------------|
| GET | `/leaderboard` | — | Alpha score rankings (filterable by sector) |
| GET | `/feed` | — | Recent insider purchases (filterable by ticker) |
| GET | `/clusters` | — | Multi-insider cluster buys within N days |
| GET | `/conviction` | — | Top purchases by total dollar value |
| GET | `/sectors` | — | Sector-level statistics |
| GET | `/stats` | — | Overall stats (total purchases, avg return, win rate) |
| GET | `/ticker/{ticker}` | — | All insider purchases for a specific stock |

### Settings (`/api/settings`)

| Method | Path | Description |
|--------|------|-------------|
| GET/PUT | `/api-keys` | API key configuration (masked on GET) |
| GET/PUT | `/watchlist` | Default watchlist tickers |
| GET/PUT | `/signal-weights` | Signal model weights (GARCH, Rainbow, Options, Momentum) |
| GET | `/status` | API connectivity + S3 configuration status |

---

## 9. Signal Engine Reference

### Models (signals/ directory)

| Model | File | Warmup | Weight | Score Range | Key Logic |
|-------|------|--------|--------|-------------|-----------|
| **GARCH** | garch.py | 60 bars | 30% | [-100, +100] | GARCH(1,1) predicted vol vs implied vol. Low IV = bullish, high IV = bearish. Falls back to vol regime if no IV. |
| **Rainbow** | rainbow.py | 30 bars | 30% | [-100, +100] | 10-level recursive SMA(2) bands → oscillator = 100×(close-avg)/(hi-lo). Crossover ±30, expansion ×1.2, extremes capped ±40. |
| **Options** | options_flow.py | N/A | 25% | [-100, +100] | Put/Call ratio (contrarian), unusual activity (smart money), IV skew (fear gauge), max pain distance. |
| **Momentum** | momentum.py | 26 bars | 15% | [-100, +100] | RSI(14): oversold +25 / overbought -25. MACD crossover ±20. EMA(12) vs EMA(26) position ±10, golden/death cross ±15. |

### Composite Scoring (composite.py)

```python
weighted_score = garch×0.30 + rainbow×0.30 + options×0.25 + momentum×0.15
confidence = agreement_ratio (how many models agree on direction)
if agreement < 50%: score *= 0.7  # dampened
final = clamp(weighted_score, -100, +100)
```

### Signal-to-Action Mapping (models.py)

```
score >= 60  → STRONG_BUY
score >= 20  → BUY
score >  -20 → NEUTRAL
score >  -60 → SELL
score <= -60 → STRONG_SELL
```

---

## 10. Backtest Engine Reference

### Array-Based Strategies (backtest/strategies.py)

Adapted from live signal modules for batch computation. No API calls — pure numpy.

| Strategy | Function | Warmup | Weight in Composite |
|----------|----------|--------|---------------------|
| Rainbow Oscillator | `rainbow_signals(closes)` | 30 bars | 35% |
| Momentum (RSI+MACD+EMA) | `momentum_signals(closes)` | 26 bars | 35% |
| Volatility (simplified GARCH) | `garch_signals(closes)` | 60 bars | 30% |
| Gann S/R Proximity | `gann_signals(closes, highs, lows)` | 126 bars | — (standalone) |
| Composite | `composite_signals(rb, mom, gar)` | — | Weighted sum |

**Note:** Options Flow excluded from backtest (no historical options chain data). GARCH simplified to rolling 20d vs 60d realized vol comparison (O(n) instead of expensive arch fitting).

### Helper Functions

| Function | Description |
|----------|-------------|
| `_sma(data, period)` | Simple moving average |
| `_ema(data, period)` | Exponential moving average (seeded with SMA) |
| `_rsi(closes, 14)` | RSI via Wilder smoothing |
| `_macd(closes, 12, 26, 9)` | MACD line + signal + histogram |
| `_gann_levels(price, high, low)` | Gann Sq9 level prices (ported from gann.ts) |

### Trade Simulator (backtest/engine.py)

- **Long-only**, one position at a time
- **Entry**: score crosses above `entry_threshold` (default 30)
- **Exit**: score crosses below `exit_threshold` (default -10) or end-of-period
- **Equity tracking**: `capital × (close[i] / entry_price)` while in position

### Performance Metrics

| Metric | Description |
|--------|-------------|
| `total_return_pct` | (final - initial) / initial × 100 |
| `annualized_return_pct` | ((final/initial)^(1/years) - 1) × 100 |
| `max_drawdown_pct` | Max peak-to-trough decline |
| `sharpe_ratio` | (mean(daily_returns) / std(daily_returns)) × sqrt(252) |
| `win_rate_pct` | Winning trades / total trades × 100 |
| `profit_factor` | Total win PnL / abs(total loss PnL) |
| `avg_trade_return_pct` | Mean return per trade |
| `avg_holding_days` | Mean days held per trade |
| `best_trade_pct` / `worst_trade_pct` | Max / min individual trade return |

---

## 11. Actionable Scanner Reference

### Universe (scanner/universe.py)

- **DOW 30**: 30 Dow Jones Industrial Average components
- **NASDAQ 100**: 100 NASDAQ-100 components
- **Combined**: 122 unique tickers (8 overlap)

### Trade Plan Computation (scanner/actionable.py)

**For each ticker with composite score > ±10:**

1. **Action**: BUY if composite > 10 (STRONG if > 40), SELL if < -10 (STRONG if < -40)
2. **Confluence Score** (0-10): Each of 4 strategies agreeing adds +2.5 points
3. **Stop-Loss** (for longs): `max(ATR_stop, Gann_S1, Swing_Low)` where each must be ≥1.5% from entry
   - ATR stop = price - 2×ATR(14)
   - Gann stop = nearest Gann support level below price
   - Swing stop = lowest low of last 10 bars
4. **Targets**:
   - T1 = nearest Gann resistance above price (or entry + 1.5×risk)
   - T2 = entry + 2×risk
   - T3 = entry + 3×risk
5. **Position Size** = risk_per_trade / (entry - stop)
6. **R:R Ratio** = |target - entry| / risk

### Stop Basis Documentation

Each trade plan includes a `stop_basis` string explaining which method determined the stop:
- `"ATR(14)"` — volatility-adaptive stop
- `"Gann S1"` — structural support level
- `"Swing Low"` — recent price action
- `"ATR(14) + Gann S1"` — multiple methods converged

---

## 12. Insider Pipeline Reference

### SEC EDGAR Integration (insider/edgar.py)

- **Data Source**: SEC EDGAR XBRL filings (`efts.sec.gov`)
- **Filing Type**: Form 4 (insider transaction reports)
- **Filter**: Only purchases (transaction code "P", acquisition "A", non-derivative)
- **Rate Limiting**: Semaphore(3), 0.25s gap, 3 retries with exponential backoff

### Alpha Score Computation (insider/analyzer.py)

```
Alpha Score = (Frequency × 0.20) + (Total Value × 0.20) +
              (Win Rate × 0.35) + (Avg Return × 0.25)
```

Each component is min-max normalized 0-1 across all tickers. Final score: 0-100.

### Pipeline Execution

1. Load CIK map from SEC
2. Fetch priority tickers first (FAANG, SPY, etc.)
3. For each ticker: fast-scan 20 filings → if purchases found → deep-scan 200
4. Every 5 tickers: calculate forward returns + update alpha scores
5. Forward returns: current price vs purchase price (from OHLCV history)

---

## 13. Gann Square of 9 Reference

### Computation (frontend: lib/gann.ts, backend: backtest/strategies.py)

**Gann levels from a price P, period high H, and period low L:**

1. **Degree levels**: `(sqrt(P) ± (deg/360) × step)^2` for deg = 360, 720, 1080
2. **Multiplier levels**: `(sqrt(P) ± mult)^2` for mult = 0.5, 1.0, 1.5
3. **Retracements**: `H - (H-L) × pct` for pct = 25%, 37.5%, 50%, 62.5%, 75%

### Signal Generation

- **Near support** (<1.5% below price): Bullish → "Watch for bounce"
- **Near resistance** (<1.5% above price): Bearish → "Watch for rejection"
- **At confluence** (2+ levels within 1.5% of each other): Amplified signal
- **Between levels**: Neutral → "Let price come to you"

### Color Scheme

| Level Type | Color |
|------------|-------|
| Degree resistance | Magenta #d946ef |
| Degree support | Cyan #00e5ff |
| Multiplier up | Green #00e5a0 |
| Multiplier down | Red #ff3b5c |
| Retracement | Orange #ffb347 |

---

## 14. Caching Strategy

**Implementation**: In-memory TTL cache (`core/cache.py`). Simple `dict[str, (value, expires_at)]`.

| Data | Cache Key Pattern | TTL | Rationale |
|------|-------------------|-----|-----------|
| Market overview | `market:overview` | 10s | Near real-time watchlist |
| Chart bars | `aggs:{ticker}:{timespan}:{mult}:{from}:{to}` | 15s | Responsive to intraday changes |
| Signals | `signal:{ticker}` | 30s | Balance freshness vs API cost |
| Scanner presets | `scan:{type}:{filters}` | 30s | Market movers change frequently |
| Options chain | `options:{ticker}:{exp}:{type}` | 30s | Active trading data |
| Options expirations | `expirations:{ticker}` | 120s | Rarely changes |
| Gann price range | `gann:range:{ticker}:{days}` | 60s | Period high/low changes slowly |
| Backtest results | `backtest:{ticker}:{dates}:{thresholds}` | 300s | Historical data — stable |
| Actionable scan | `actionable:{universe}:{risk}` | 300s | Expensive (122 API calls) |
| Ticker bars (scanner) | `bars:6m:{ticker}` | 300s | Reused across scans |

**Invalidation**: TTL-based only. `cache.clear()` called on server shutdown.

---

## 15. Rate Limiting & Concurrency

### Polygon.io (Market Data)

- **No explicit rate limiter** — relies on API tier limits
- **Mitigated by**: Aggressive caching (15-300s TTL)
- **Actionable Scanner**: `asyncio.Semaphore(10)` limits concurrent calls

### SEC EDGAR (Insider Data)

```python
MAX_CONCURRENT = 3         # Semaphore limit
REQ_GAP = 0.25             # 250ms between requests
RETRY_ATTEMPTS = 3          # With exponential backoff
BACKOFF = 10 * attempt      # 10s, 20s, 30s on HTTP 429
```

### Parallel Data Fetching Pattern

```python
# Routes use asyncio.gather with return_exceptions=True
aggs, options, rsi, macd, ema12, ema26 = await asyncio.gather(
    asyncio.to_thread(massive.get_aggs, ...),  # Sync → thread
    massive.get_options_chain(...),             # Already async
    massive.get_rsi(...),
    massive.get_macd(...),
    massive.get_ema(..., 12),
    massive.get_ema(..., 26),
    return_exceptions=True,                    # Graceful degradation
)
```

---

## 16. Error Handling Patterns

| Pattern | Used In | Behavior |
|---------|---------|----------|
| **HTTPException** | routes_backtest.py | Raise 400 with message if insufficient data |
| **Graceful fallback** | routes_signals.py | `return_exceptions=True` — failed fetches become empty arrays |
| **Signal fallback** | garch.py | If arch model fails → fall back to vol-regime scoring |
| **Options fallback** | massive_client.py | Try paid snapshot → fall back to free contracts+prev-day |
| **Silent skip** | actionable.py | If any signal throws → `return None` (skip ticker, don't crash) |
| **Retry + backoff** | edgar.py | 3 attempts, exponential wait on 429 |
| **Empty state** | All frontend components | Loading spinner → error message → retry button |

---

## 17. Code Conventions

### Backend (Python)

- **Naming**: snake_case for variables/functions, PascalCase for classes
- **Route files**: `api/routes_{feature}.py` with `APIRouter(prefix="/api/{feature}")`
- **Signal scores**: Always [-100, +100] range, `np.clip()` or `max(-100, min(100, x))`
- **Blocking calls**: Always wrap in `asyncio.to_thread()` (Polygon SDK is synchronous)
- **Cache pattern**: Check cache first → fetch → compute → cache → return
- **Composite weights**: From `config.py`, adjustable via settings API

### Frontend (TypeScript/React)

- **Naming**: camelCase variables, PascalCase components
- **API client**: All methods on `api` object in `lib/api.ts`, typed with interfaces
- **State**: Zustand store (`lib/store.ts`) for global state (ticker, panel, watchlist)
- **Panel routing**: `store.activePanel` → conditional rendering in `Dashboard.tsx`
- **Component folders**: Feature-based (`chart/`, `scanner/`, `signals/`, etc.)
- **UI primitives**: `GlowCard`, `SignalBadge`, `ScoreGauge` in `components/ui/`

### Styling

- **Framework**: Tailwind CSS 4 (utility classes)
- **Theme**: Custom dark "glowy" — no CSS-in-JS, inline hex colors
- **Color palette**:
  - Background: `#0a0a0f` (deepest), `#12121a` (card), `#1e1e2e` (border)
  - Text: `#e2e2e8` (primary), `#8888a0` (secondary), `#55556a` (muted)
  - Primary: `#4d7cff` (blue glow)
  - Success: `#00e5a0` (green)
  - Danger: `#ff3b5c` (red)
  - Warning: `#ffb347` (orange)
  - Accent: `#d946ef` (magenta), `#00e5ff` (cyan)

### API Response Convention

- All responses use snake_case (matching Python model names)
- Errors use FastAPI HTTPException with `detail` message
- Lists wrapped in `{ results: [...] }` for extensibility

---

## 18. Key Technical Decisions

| Decision | Rationale |
|----------|-----------|
| **No external cache (Redis)** | Single-server deployment. In-memory TTL cache is sufficient. |
| **No ORM** | SQLite + raw SQL for insider data. Simple, fast, zero config. |
| **Simplified GARCH in backtest** | Rolling vol comparison instead of `arch` fitting at every bar. O(n) vs O(n^2). |
| **Array-based strategies** | Backtest/Scanner compute signals for ALL bars in one numpy pass. No API calls. |
| **Options chain fallback** | Paid tier → snapshot endpoint (rich data). Free tier → contracts ref + prev-day. |
| **Gann math on both sides** | Python computes period high/low. TypeScript computes Sq9 levels + signals for instant UI. |
| **API proxy via Next.js** | `next.config.ts` rewrites `/api/*` → `:8000`. No CORS issues, clean URLs. |
| **Zustand over Redux** | Minimal boilerplate. 6 state fields, 8 actions. No middleware needed. |
| **lightweight-charts** | TradingView's open-source library. Supports candles, lines, price lines, multi-series. |
| **No authentication** | Single-user local terminal. Add auth layer if deploying to cloud. |

---

## 19. Database Schema

**File**: `backend/insider_data.db` (SQLite, auto-created on startup)

### purchases

```sql
CREATE TABLE purchases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticker TEXT NOT NULL,
    company_name TEXT,
    cik TEXT,
    insider_name TEXT NOT NULL,
    insider_title TEXT,
    filing_date TEXT NOT NULL,
    transaction_date TEXT,
    shares REAL NOT NULL,
    price_per_share REAL NOT NULL,
    total_value REAL NOT NULL,
    sector TEXT,
    filing_url TEXT UNIQUE,
    forward_return REAL,
    is_win INTEGER
);
-- Indices: ticker, sector, filing_date, filing_url
```

### alpha_scores

```sql
CREATE TABLE alpha_scores (
    ticker TEXT PRIMARY KEY,
    company_name TEXT,
    sector TEXT,
    alpha_score REAL NOT NULL,
    buy_count INTEGER,
    total_value REAL,
    win_rate REAL,
    avg_return REAL,
    last_buy_date TEXT
);
```

### fetch_progress

```sql
CREATE TABLE fetch_progress (
    ticker TEXT PRIMARY KEY,
    status TEXT,
    filings_found INTEGER,
    purchases_found INTEGER
);
```

---

## 20. Unfinished Tasks & Planned Features

- [ ] **WebSocket live data streaming** — `ws_manager.py` exists but only handles subscribe/get_signal. No continuous price push.
- [ ] **Short selling in backtest** — Engine is long-only. Add short positions when score < exit threshold.
- [ ] **Parameter optimization** — Backtest uses fixed thresholds (entry=30, exit=-10). Add grid search or Bayesian optimization.
- [ ] **Persistent watchlist** — Currently resets on refresh (Zustand in-memory). Persist to localStorage or backend.
- [ ] **Alert engine** — Trigger notifications on signal changes, price levels, or insider activity.
- [ ] **Performance attribution** — Backtest shows total metrics but doesn't attribute P&L to specific signal components.
- [ ] **Mobile responsive** — Desktop-first design. Needs responsive breakpoints for tablet/mobile.
- [ ] **Authentication** — No auth layer. Required if deploying beyond localhost.
- [ ] **Options in backtest** — Options Flow excluded (no historical options chain data via free tier).
- [ ] **Multi-timeframe analysis** — Signals use daily bars only. Add intraday (1H, 4H) confirmation.
- [ ] **EGARCH / GJR-GARCH** — Asymmetric volatility models for capturing leverage effect (see GARCH Ecosystem doc).
- [ ] **DCC-GARCH multivariate** — Cross-asset correlation modeling for pairs trading.
- [ ] **Sentiment integration** — Market fear indices (VIX proxy) as additional signal input.
