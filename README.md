# Stock Terminal

> A Bloomberg-style swing-trading terminal for US equities. FastAPI + Next.js, with a quantitative signal engine, Monte Carlo path simulation, Gann Square of 9 levels, an SEC EDGAR insider-purchase pipeline, and a multi-strategy backtester.

Built solo over a few months as a working tool for my own trading and as a place to put quantitative finance ideas into runnable code. Most of the code in this repo was iterated on with **Claude (Sonnet/Opus via Claude Code)** as a pair-programmer — the architecture decisions, math, and trade-offs are mine; Claude accelerated implementation and helped me catch mistakes.

---

## Why this exists

I wanted a single screen that combined the parts of trading I actually care about:

1. **Composite signals** — not "one indicator," but four models voting (GARCH volatility, a Rainbow Oscillator built from log-linear regression, options flow, and momentum)
2. **Realistic backtests** — array-based strategies that compute over thousands of bars without round-tripping APIs
3. **Risk-first trade planning** — every "Buy" suggestion comes with an entry, stop (the tightest of ATR / Gann S1 / swing low), three targets, and a position size based on a fixed risk-per-trade
4. **Monte Carlo simulation** — GBM + Merton jump-diffusion paths with antithetic variates and stratified sampling, so I can ask "what's the probability AAPL closes above $X by date Y?"
5. **Insider conviction** — SEC EDGAR Form 4 ingestion, alpha-scored by win rate × frequency × dollar value

---

## Stack

**Backend** — Python 3.11, FastAPI, NumPy, SciPy, `arch` (GARCH), Polygon.io SDK, SQLite. Port 8000.
**Frontend** — Next.js 16 (Turbopack), React 19, TypeScript, Tailwind 4, lightweight-charts v5, Zustand. Port 3003.
**Data** — Polygon.io (market data) + SEC EDGAR (insider filings).

Full tech inventory: see [CLAUDE.md](CLAUDE.md). Section-by-section feature docs: [SKILLS.md](SKILLS.md).

---

## Panels

13 full-screen panels, each backed by its own analysis module + API route + terminal component:

| Panel | What it does |
|-------|--------------|
| **Dashboard** | 12-col grid: watchlist, candlestick chart, composite signal gauge, news, preset scanner |
| **Alpha Scanner** | Universe scan (122 tickers across DOW30 + NASDAQ100) → ranked trade plans with confluence score, stop basis, R:R |
| **Backtest** | 5 strategies (Rainbow, Momentum, GARCH-lite, Gann, Composite) — equity curves, Sharpe, drawdown, win rate, trade log |
| **Monte Carlo** | GBM + Merton jump-diffusion simulation with probability cone, VaR/CVaR, target-hit probability, distribution histogram |
| **Gann** | Interactive Square of 9 visualization with degree/multiplier/retracement levels and live S/R proximity signals |
| **Insider** | Leaderboard, recent feed, cluster buys, sector stats — driven by a Form 4 pipeline with alpha scoring |
| **Options** | Live chain with Greeks (or paid-tier fallback), P/C ratio, IV skew, max pain |
| **Pairs** | Cointegration-based pair analysis |
| **Rainbow** | Standalone Rainbow Oscillator panel (log-regression variant) |
| **Springboard / Box / Volume** | Pattern/structure scanners |
| **Settings** | API keys, signal weights, watchlist |

---

## Screenshots

### Alpha Scanner — ranked trade plans
Universe scan across DOW30 + NASDAQ100, each row a ready-to-execute plan with entry, multi-method stop, three targets, position size, and confluence score.

![Alpha Scanner](docs/screenshots/alpha-scanner.png)

### Monte Carlo — probability cone & target analysis
GBM + Merton jump-diffusion paths with antithetic variates and stratified sampling. Outputs a probability cone, distribution histogram, VaR/CVaR at user-chosen confidence, and target-hit probability by date.

![Monte Carlo](docs/screenshots/monte-carlo.png)

---

## A few of the things I'm proud of

### Composite signal engine
Four independent models, each producing a score in `[-100, +100]`:

```
final = 0.30·GARCH + 0.30·Rainbow + 0.25·Options + 0.15·Momentum
```

If models disagree on direction, the composite is **dampened by 30%** rather than blindly averaging — so a confident contradiction reads as `NEUTRAL`, not as a noisy in-between score. Confidence is reported separately as the fraction of models agreeing.

### Rainbow Oscillator (log-regression variant)
The textbook Rainbow uses a recursive cascade of SMA(2)s, which is essentially a low-pass filter and lags badly. I replaced it with a power-law log-linear regression:

```
ln(price) = slope · ln(index) + intercept
```

This gives a clean trend baseline and a residual oscillator that tracks short-term dislocation without phase lag. The same formulation is used in both the live signal (`signals/rainbow.py`) and the array-based backtest (`backtest/strategies.py`) so live and historical scores are directly comparable.

### Monte Carlo with variance reduction
`asyncio.to_thread` wraps a NumPy core that runs **stratified sampling + antithetic variates** (so N user-requested paths become 2N effective paths with lower variance). Output isn't just "the expected value" — it's a probability cone, a histogram, VaR/CVaR at user-chosen confidence, and the probability of hitting a target by a given date. Cached for 300s per `(ticker, horizon, params)` key.

### Risk-first trade plans
Every Alpha Scanner suggestion includes the **stop basis** as a string (e.g. `"ATR(14) + Gann S1"`) so you can see *why* a stop was placed where it was. Position size is computed from the user's risk-per-trade and the actual stop distance, not from a flat percentage.

### Insider alpha scoring
SEC EDGAR Form 4 pipeline with `Semaphore(3)`, 250ms request gap, exponential backoff on 429s, and a fast-scan/deep-scan two-pass strategy (cheap probe first, only deep-scan tickers with hits). Alpha scores combine frequency × dollar value × forward-return win rate × average return, all min-max normalized.

---

## Setup

```bash
# 1. Configure environment
cp backend/.env.example backend/.env
# Edit backend/.env → set MASSIVE_API_KEY=<your Polygon.io key>

# 2. Backend (terminal 1)
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload

# 3. Frontend (terminal 2)
cd frontend
npm install
npm run dev   # Turbopack, port 3003
```

Or just `./start.sh` from the project root.

- Frontend → http://localhost:3003
- Backend → http://localhost:8000
- API docs → http://localhost:8000/docs

---

## How Claude was used

I treated Claude Code as a senior collaborator throughout. Concretely:

- **Architecture sketches** — I'd describe a panel I wanted (Monte Carlo, say), and we'd discuss whether to put variance reduction in the engine or as a separate utility, whether jumps belonged in the same simulation loop or a separate path, etc. I made the final call, but the back-and-forth made the design tighter.
- **Math review** — I'd write the GARCH or Gann math and ask Claude to argue against it. Caught several off-by-one errors in the Rainbow log-regression index handling.
- **Plumbing** — Wiring routes, adding cache keys, scaffolding new panels, writing TypeScript interfaces to match Python response shapes.
- **Refactors** — Pulling shared signal logic out of two places when I noticed drift between the live and backtest implementations.

The skill of working with Claude productively — knowing when to give it scope, when to constrain it, when to push back — is something I've spent real time on. I keep a [SKILLS.md](SKILLS.md) and [CLAUDE.md](CLAUDE.md) in this repo precisely so any future session has the context it needs to be useful.

---

## A note on the fellowship application

I'm applying from **India**. I'm aware most fellowship cohorts are US-based; I'm submitting this anyway because the work itself is what I want considered. This repo is a slice of how I think and how I build — the quant ideas, the data plumbing, the willingness to put a model into production rather than leave it in a notebook, and the way I collaborate with Claude on real problems. If that's interesting, I'd love to talk.

— Raj
