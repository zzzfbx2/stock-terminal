# Stock Terminal — Skills & Strategy Reference

## Table of Contents

1. [Massive API Integration](#1-massive-api-integration)
2. [Signal Models (Live)](#2-signal-models)
3. [Composite Signal Engine](#3-composite-signal-engine)
4. [Actionable Scanner & Trade Plans](#4-actionable-scanner--trade-plans)
5. [Gann Square of 9](#5-gann-square-of-9)
6. [Cointegration Pairs Engine](#6-cointegration-pairs-engine)
7. [Volume Profile & Liquidity Void Detector](#7-volume-profile--liquidity-void-detector)
8. [Springboard Scanner](#8-springboard-scanner)
9. [Insider Alpha (SEC EDGAR)](#9-insider-alpha-sec-edgar)
10. [Backtest Engine](#10-backtest-engine)
11. [Options Chain Analysis](#11-options-chain-analysis)
12. [Monte Carlo Simulation](#12-monte-carlo-simulation)
13. [Caching Strategy](#13-caching-strategy)
14. [Architecture Overview](#14-architecture-overview)

---

## 1. Massive API Integration

### Client: `core/massive_client.py`

Wrapper around the **Polygon.io SDK** (MassiveREST). All market data flows through this single client.

### Methods & Usage Map

| Method | What It Fetches | Used By |
|--------|----------------|---------|
| `get_aggs(ticker, mult, span, from, to, limit)` | OHLCV bars (minute/hour/day/week/month) | Signals, Chart, Backtest, All Scanners |
| `get_snapshot(ticker)` | Current price, volume, change | Chart, Market Overview, Gann |
| `get_all_snapshots()` | All tickers at once | Actionable Scanner |
| `get_options_chain(ticker, exp, type, limit)` | Options with Greeks, IV, bid/ask | Signals, Options panel |
| `get_rsi(ticker, window=14)` | RSI indicator values | Signals, Chart indicators |
| `get_macd(ticker)` | MACD line, signal, histogram | Signals, Chart indicators |
| `get_ema(ticker, window)` | Exponential Moving Average | Signals, Chart indicators |
| `get_sma(ticker, window)` | Simple Moving Average | Chart indicators |
| `get_news(ticker?, limit)` | Market news articles | News panel |
| `get_ticker_details(ticker)` | Company info (name, market cap, sector) | Ticker detail popover |

### Concurrency Pattern

All scanner modules use a **Semaphore(10)** to limit concurrent API calls:

```
sem = asyncio.Semaphore(10)

async def fetch_bars(ticker):
    async with sem:
        return await asyncio.to_thread(massive.get_aggs, ...)

results = await asyncio.gather(*[fetch_bars(t) for t in tickers])
```

### Shared Bar Cache

All scanners share a common bar cache key `bars:6m:{ticker}` (TTL 300s). After any scanner runs, subsequent scanners reuse cached bars for free — no duplicate API calls within a 5-minute window.

### Options Chain Fallback (Free vs Paid Tier)

1. **Primary (Paid):** `GET /v3/snapshot/options/{ticker}` — Full Greeks, IV, bid/ask, OI
2. **Fallback (Free):** `GET /v3/reference/options/contracts` + `GET /v2/aggs/ticker/{contract}/prev` — Contract specs + previous day pricing

---

## 2. Signal Models

Four independent models score each ticker from **-100 to +100**.

### 2.1 GARCH(1,1) Volatility — `signals/garch.py`

**Concept:** Compare GARCH-predicted realized volatility against current implied volatility from options.

**How It Works:**

1. Compute log returns: `returns = prices.pct_change() * 100`
2. Fit GARCH(1,1) model (arch library, p=1, q=1, normal distribution)
3. Forecast 1-step ahead variance
4. Convert to annualized vol: `predicted_vol = sqrt(variance) / 100 * sqrt(252)`
5. Compute 20-day realized vol and long-term vol

**Volatility Regime:**
- `predicted_vol > long_vol * 1.2` = **HIGH** (fear environment)
- `predicted_vol < long_vol * 0.8` = **LOW** (calm environment)
- Otherwise = **NORMAL**

**Scoring (with IV):**

```
score = -((current_IV - predicted_vol) / predicted_vol) * 100
```

- IV below GARCH prediction = options are **cheap** = **bullish** (+)
- IV above GARCH prediction = options are **expensive** = **bearish** (-)

**Additional adjustments:**
- Vol expanding (predicted > realized): **-20** (uncertainty)
- Vol contracting (predicted <= realized): **+20** (stabilizing)

**Minimum data:** 60 bars

---

### 2.2 Rainbow Oscillator — `signals/rainbow.py`

**Concept:** Trend-following via 10-level recursive SMA bands.

**How It Works:**

1. Build 10 bands by applying SMA(2) recursively:
   - Band 0 = price
   - Band 1 = SMA(2) of price
   - Band 2 = SMA(2) of Band 1
   - ... Band 9 = SMA(2) of Band 8

2. Compute oscillator:
   ```
   rainbow_avg = mean(all 10 bands)
   band_width = max(bands) - min(bands)
   oscillator = 100 * (close - rainbow_avg) / band_width
   signal_line = SMA(10) of oscillator
   ```

**Scoring:**

| Component | Points |
|-----------|--------|
| Base position (oscillator value) | Clamped to +/-60 |
| Bullish crossover (osc crosses above signal) | +30 |
| Bearish crossover (osc crosses below signal) | -30 |
| Band expansion (width > avg * 1.1) | Score * 1.2 |
| Overbought warning (osc > 80) | Cap at +/-40 |
| Oversold warning (osc < -80) | Cap at +/-40 |

**Minimum data:** 30 bars

---

### 2.3 Options Flow — `signals/options_flow.py`

**Concept:** Analyze put/call ratios, unusual activity, IV skew, and max pain as contrarian indicators.

**Components & Scoring:**

| Component | Condition | Points |
|-----------|-----------|--------|
| **P/C Ratio (Volume)** | > 1.5 (heavy puts = fear) | +30 (contrarian bullish) |
| | 1.0 - 1.5 | +15 |
| | < 0.5 (heavy calls = complacency) | -30 (contrarian bearish) |
| | 0.5 - 0.7 | -15 |
| **Unusual Activity** | Unusual calls > 2x unusual puts | +20 (smart money bullish) |
| | Unusual puts > 2x unusual calls | -20 |
| **IV Skew (25-delta)** | > 0.3 (steep put skew = fear) | +15 (contrarian bullish) |
| | < -0.1 (call IV elevated) | -15 |
| **Max Pain Distance** | Price > 2% below max pain | +10 (drift up toward max pain) |
| | Price > 2% above max pain | -10 (drift down) |

**Unusual Activity Detection:** `day_volume > open_interest * 2`

---

### 2.4 Momentum — `signals/momentum.py`

**Concept:** RSI + MACD + EMA crossover convergence.

**Scoring:**

| Component | Condition | Points |
|-----------|-----------|--------|
| **RSI Zone** | < 30 (oversold) | +25 |
| | 30-40 | +10 |
| | > 70 (overbought) | -25 |
| | 60-70 | -10 |
| **RSI Trend** | Rising vs falling | +/-5 |
| **MACD Crossover** | Bullish (MACD crosses above signal) | +20 |
| | Bearish (MACD crosses below signal) | -20 |
| **MACD Histogram** | Expanding vs contracting | +/-5 |
| **EMA Position** | EMA(12) > EMA(26) | +10 |
| | EMA(12) < EMA(26) | -10 |
| **Golden Cross** | EMA(12) crosses above EMA(26) | +15 |
| **Death Cross** | EMA(12) crosses below EMA(26) | -15 |

**Minimum data:** 26 bars (EMA-26 is the slowest indicator)

---

## 3. Composite Signal Engine

**File:** `signals/composite.py`

### Default Weights (configurable in Settings panel)

| Model | Weight |
|-------|--------|
| GARCH Volatility | 30% |
| Rainbow Oscillator | 30% |
| Options Flow | 25% |
| Momentum | 15% |

### Composite Score

```
weighted_score = (garch * 0.30) + (rainbow * 0.30) + (options * 0.25) + (momentum * 0.15)
```

### Confidence Calculation

For each model, determine direction:
- Score > +10 = bullish (+1)
- Score < -10 = bearish (-1)
- Otherwise = neutral (0)

```
confidence = (models_agreeing_with_composite / total_active_models) * 100
```

If confidence < 50%, dampen: `weighted_score *= 0.7`

### Signal-to-Action Mapping

| Score | Signal | Action |
|-------|--------|--------|
| >= 60 | STRONG_BUY | High conviction long |
| 20 to 59 | BUY | Bullish |
| -19 to 19 | NEUTRAL | Hold / no action |
| -59 to -20 | SELL | Bearish |
| <= -60 | STRONG_SELL | High conviction short |

---

## 4. Actionable Scanner & Trade Plans

**Files:** `scanner/actionable.py`, `scanner/screener.py`

### Universe

| Universe | Tickers | Description |
|----------|---------|-------------|
| DOW30 | 30 | Dow Jones Industrial Average |
| NASDAQ100 | 100 | NASDAQ-100 Index |
| ALL | 122 | Combined (unique) |

### Scan Flow

1. Fetch all snapshots (1 API call)
2. Fetch 1-year daily bars per ticker (122 calls, 10 concurrent)
3. Compute 4 array-based signals (Rainbow, Momentum, GARCH-simplified, Gann)
4. Composite = Rainbow * 0.35 + Momentum * 0.35 + GARCH * 0.30
5. Filter: `|composite| > 10`
6. Generate trade plans for qualifying tickers

### Trade Plan Generation

**Action Thresholds:**
- `composite > 10` = BUY (>= 40 = STRONG_BUY)
- `composite < -10` = SELL (<= -40 = STRONG_SELL)

**Confluence Score (0-10):**
Each model agreeing with direction contributes +2.5 points (max 10).

**Stop-Loss (BUY example):**
Three candidates are computed:
- **ATR Stop:** `price - 2.0 * ATR(14)`
- **Gann Stop:** Nearest Gann support below price
- **Swing Stop:** Lowest low of last 10 bars

Selection: Tightest (closest) stop that is at least **1.5% away** from entry. The stop basis is documented (e.g., "ATR(14) + Gann S1").

**Targets:**
- **T1:** Nearest Gann resistance (or entry + 1.5x risk)
- **T2:** Entry + 2.0x risk
- **T3:** Entry + 3.0x risk

**Position Sizing:**
```
shares = risk_per_trade / (entry - stop_loss)
```

### Preset Scans (9 types)

| Scan | What It Finds |
|------|--------------|
| Gainers | Top % gainers today |
| Losers | Top % losers today |
| High Vol | Highest volume today |
| Gap Up | Largest gap-up openings |
| Gap Down | Largest gap-down openings |
| New High | 52-week highs |
| New Low | 52-week lows |
| Overbought | RSI > 70 |
| Oversold | RSI < 30 |

---

## 5. Gann Square of 9

**Files:** `api/routes_gann.py`, `backtest/strategies.py` (gann_signals)

### Level Calculation

From a given price, high, and low:

**1. Degree Levels (360, 720, 1080 degrees):**
```
sqrt_p = sqrt(price)
offset = (degrees / 360) * step_size    (default step = 2.0)
level_up = (sqrt_p + offset)^2
level_down = (sqrt_p - offset)^2
```

**2. Multiplier Levels (0.5x, 1.0x, 1.5x):**
```
level_up = (sqrt_p + multiplier)^2
level_down = (sqrt_p - multiplier)^2
```

**3. Percentage Retracements (25%, 37.5%, 50%, 62.5%, 75%):**
```
range = high - low
level = high - (range * pct)
```

### Signal Scoring

For each bar:
1. Compute Gann levels from rolling 126-bar (6-month) high/low
2. Find nearest support (below) and resistance (above)
3. Distance: `dist = (price - level) / price * 100`
4. Strength: `max(0, min(100, (1 - closest_dist / 5) * 100))`

**Scoring:**
- Near support (< 1.5% away): `+strength * 0.5` (bullish bounce)
- Near resistance (< 1.5% away): `-strength * 0.5` (bearish rejection)
- Confluence (2+ levels within 1.5%): Score **x 1.4** amplification

### Frontend Display

- Position indicator (NEAR SUPPORT / NEAR RESISTANCE / AT CONFLUENCE / BETWEEN LEVELS)
- Proximity strength bar (0-100)
- Resistance levels above price with distance %
- Support levels below price with distance %

---

## 6. Cointegration Pairs Engine

**File:** `analysis/cointegration.py`

### Statistical Foundation

1. **OLS Regression:** `A = beta * B + alpha + epsilon`
   - Beta = hedge ratio (shares of B per share of A)

2. **Spread:** `S = A - beta * B`

3. **ADF Test (Augmented Dickey-Fuller):**
   - Tests if spread is stationary (mean-reverting)
   - **Pass threshold:** `p_value < 0.05`

4. **Z-Score:** `z = (current_spread - mean) / std_dev`

5. **Half-Life (Ornstein-Uhlenbeck):**
   - Estimates days for spread to revert halfway to mean
   - `HL = -ln(2) / theta` where `spread_diff = theta * spread_lag`

### Trade Signals

| Z-Score | Direction | Action |
|---------|-----------|--------|
| >= 2.0 | SHORT_A_LONG_B | Spread too high, sell A / buy B |
| <= -2.0 | LONG_A_SHORT_B | Spread too low, buy A / sell B |
| 1.5 to 2.0 | APPROACHING_SHORT | Warning zone |
| -2.0 to -1.5 | APPROACHING_LONG | Warning zone |
| -1.5 to 1.5 | NONE | No trade |

### Filtering Criteria

- Minimum 120 common trading days
- ADF p-value < 0.05 (cointegrated)
- |Z-Score| >= min threshold (default 1.5)
- Same GICS sector (from S&P 500 sector mapping)

### Pair Scan

Scans all within-sector ticker combinations from DOW30 / NASDAQ100 / ALL universe. Returns: hedge ratio, correlation, z-score, half-life, trade direction, spread history chart data.

---

## 7. Volume Profile & Liquidity Void Detector

**File:** `analysis/volume_profile.py`

### Volume Profile Construction

1. Divide price range into **20 equal-width bins**
2. Distribute each bar's volume across overlapping bins
3. Classify nodes:
   - **HVN (High Volume Node):** volume >= mean + 0.5 * std (institutional wall)
   - **LVN (Low Volume Node):** volume <= mean - 0.5 * std (liquidity void)
   - **Normal:** between HVN and LVN

4. Identify key levels:
   - **POC (Point of Control):** Bin with highest volume (price magnet)
   - **VAH (Value Area High):** Upper bound of 70% total volume
   - **VAL (Value Area Low):** Lower bound of 70% total volume

### Liquidity Void Scoring (0-100 base)

```
Severity (40%): (1 - avg_zone_vol / mean_vol) * 100
Proximity (40%): 100 - (distance_pct * 20)
POC Gravity (20%): +20 if POC is beyond void (pulls price through)

Raw Score = Severity * 0.4 + Proximity * 0.4 + POC_Gravity * 0.2
```

### GARCH Volatility Regime Multiplier

```
vol_20d = annualized 20-day vol
vol_60d = annualized 60-day vol
ratio = vol_20d / vol_60d

Contracting (ratio < 0.8): garch_mult = 1.5x (bullish — voids more likely to fill)
Expanding (ratio > 1.2):   garch_mult = 0.6x (bearish — market too volatile)
Normal:                     garch_mult = 1.0x
```

### Age Decay Multiplier

- Fresh (<=10 days): **1.2x** (strong)
- Normal (11-30 days): **1.0x**
- Stale (>30 days): **0.8x** (weaker)

### Final Void Score

```
final_score = min(100, raw * garch_mult * age_mult)

Classification:
  >= 70: HIGH_PROBABILITY
  >= 50: MODERATE
  < 50:  LOW
```

### Fair Value Gap Detection

- **Bullish FVG:** `bar[i-1].high < bar[i+1].low` (gap up — void below)
- **Bearish FVG:** `bar[i-1].low > bar[i+1].high` (gap down — void above)
- Track if price has returned to fill the gap (unfilled = still active)

### Trade Setup Generation

For each top void:
```
LONG setup (void below price):
  entry = zone midpoint
  stop = zone_low - (zone_height * 0.5)
  target = POC or current price

SHORT setup (void above price):
  entry = zone midpoint
  stop = zone_high + (zone_height * 0.5)
  target = POC or current price

risk_reward = |target - entry| / |entry - stop|
```

---

## 8. Springboard Scanner

**Files:** `analysis/springboard.py`, `api/routes_springboard.py`

### Concept

Detects stocks bouncing off previous month's low and breaking above previous week's high (or mirror for sells). Uses calendar month and ISO week boundaries for level computation.

### BUY Signal Conditions

1. Recent low (last 3 bars) is within **2.0%** of previous calendar month's low
2. Current close is **above** previous ISO week's high
3. Volume ratio adds scoring weight

### SELL Signal Conditions

1. Recent high is within **2.0%** of previous month's high
2. Current close is **below** previous week's low

### Level Computation

```
Previous Month: filter bars by (year, month-1), extract min(low) and max(high)
Previous Week:  filter bars by ISO (year, week-1), extract max(high) and min(low)
Volume Ratio:   current_bar_volume / mean(last_20_bars_volume)
```

Minimum data: 45 bars (ensures at least one full previous month + week available).

### Scoring Formula (0-100)

```
Bounce Proximity (0-33 pts):
  33 * (1 - bounce_pct / 2.0)
  → 0% distance = 33 pts, 2% distance = 0 pts

Breakout Strength (0-33 pts):
  11 * breakout_pct, capped at 33
  → Each 1% past breakout level = 11 points

Volume Ratio (0-34 pts):
  34 * max(0, vol_ratio - 1.0)
  → 1.0x volume = 0 pts, 2.0x+ volume = 34 pts

Total Score = Bounce + Breakout + Volume (max 100)
```

### Quality Grades

| Score | Grade |
|-------|-------|
| >= 80 | A+ |
| >= 60 | A |
| >= 40 | B |
| < 40 | C |

### Per-Ticker Result Fields

| Field | Description |
|-------|-------------|
| `ticker` | Stock symbol |
| `signal` | `BUY` or `SELL` |
| `current_close` | Latest close price |
| `prev_month_low` / `prev_month_high` | Previous calendar month range |
| `prev_week_high` / `prev_week_low` | Previous ISO week range |
| `bounce_proximity` | Distance (%) from monthly level |
| `breakout_strength` | Distance (%) past weekly level |
| `volume_ratio` | Current volume vs 20-day average |
| `springboard_score` | Composite score (0-100) |
| `setup_quality` | Grade (A+, A, B, C) |

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/analysis/springboard/scan` | GET | Scan universe for springboard setups |
| `/api/analysis/springboard/ticker` | GET | Analyze single ticker |

**Scan params:** `universe` = `all` (default), `dow30`, or `nasdaq100`

**Scan orchestration:** Semaphore(10) concurrency, shared `bars:6m:{ticker}` cache (300s TTL), results sorted by score descending.

**Response includes:** `results[]`, `scan_time_seconds`, `tickers_scanned`, `tickers_with_signal`, `buy_count`, `sell_count`.

### Frontend Panel — `SpringboardTerminal.tsx`

**Accent color:** Cyan `#00e5ff`

**Layout:**
- **Left:** Control bar (universe selector, signal filter BUY/SELL/ALL, sort options) + scan summary stats
- **Center:** Results table with QualityBadge, SignalBadge, ScoreBar, bounce/breakout/volume columns, sortable
- **Right (on click):** DetailPanel showing key price levels (month high/low, week high/low, current close), setup metrics (bounce proximity, breakout strength, volume ratio), and visual level diagram

**Sub-components:**
- `QualityBadge` — colored grade tag (cyan A+, green A, orange B, gray C)
- `SignalBadge` — green BUY or red SELL pill
- `ScoreBar` — horizontal progress bar colored by score tier
- `DetailPanel` — 380px right sidebar with key levels, setup metrics grid, level diagram

---

## 9. Insider Alpha (SEC EDGAR)

**Files:** `insider/edgar.py`, `insider/analyzer.py`, `insider/sp500.py`

### Data Pipeline

1. **SEC EDGAR Form 4 Parser:** Fetches insider purchase filings (5-year lookback)
2. **Rate Limiting:** Semaphore(3), 250ms between requests, 3 retries with exponential backoff
3. **Filter:** Only Form 4 with transaction code "P" (purchase), acquisition type "A"
4. **Fast-Scan Optimization:** Check first 20 filings; if no purchases found, skip remaining

### Alpha Score Formula (0-100)

```
alpha = (
    0.20 * frequency_normalized +     # How often insiders buy
    0.20 * total_value_normalized +    # Dollar amount invested
    0.35 * win_rate / 100 +            # % of purchases with positive return
    0.25 * avg_return_normalized       # Average forward return
) * 100
```

Each component is min-max normalized [0,1] across all tickers.

### Conviction Multipliers

```
Cluster Buy: 2.0x if 2+ distinct insiders bought within 7 days
Golden Cross: 1.5x if SMA(50) > SMA(200)

conviction_score = min(100, alpha * cluster_mult * golden_cross_mult)
```

### Key Endpoints

| Endpoint | What It Shows |
|----------|--------------|
| `/insider/leaderboard` | Top stocks ranked by Alpha Score (filterable by sector) |
| `/insider/feed` | Real-time feed of latest insider purchases |
| `/insider/clusters` | Cluster buys (multiple insiders, same stock, within N days) |
| `/insider/conviction` | Top stocks by total dollar value of insider purchases |
| `/insider/sectors` | Sector-level aggregate stats |
| `/insider/stats` | Overall pipeline stats (total purchases, win rate, avg return) |

---

## 10. Backtest Engine

**Files:** `backtest/engine.py`, `backtest/strategies.py`

### How It Works

1. Fetch historical daily bars for the ticker
2. Compute array-based signals for every bar (no API calls — pure math):
   - Rainbow Oscillator (same logic as live, array-optimized)
   - Momentum RSI + MACD + EMA (same logic as live)
   - GARCH Simplified (20d vs 60d vol ratio — O(n) vs full GARCH O(n^2))
   - Gann Support/Resistance (rolling 126-bar levels)
3. Composite = Rainbow * 0.35 + Momentum * 0.35 + GARCH * 0.30
4. Simulate long-only trades:
   - **Entry:** Composite crosses above `entry_threshold` (default 30)
   - **Exit:** Composite crosses below `exit_threshold` (default -10), or end of data
5. Track equity curve and compute metrics

### Performance Metrics

| Metric | What It Measures |
|--------|-----------------|
| `total_return_pct` | Total % return over backtest period |
| `annualized_return_pct` | CAGR |
| `max_drawdown_pct` | Worst peak-to-trough decline |
| `sharpe_ratio` | Risk-adjusted return (daily returns * sqrt(252)) |
| `win_rate_pct` | % of trades that were profitable |
| `profit_factor` | Gross profit / gross loss |
| `total_trades` | Number of round-trip trades |
| `avg_trade_return_pct` | Mean return per trade |
| `avg_holding_days` | Mean trade duration |
| `best_trade_pct` / `worst_trade_pct` | Best and worst single trades |

---

## 11. Options Chain Analysis

**File:** `api/routes_options.py`

### Data Provided

- Full options chain with calls and puts sorted by strike
- Greeks (delta, gamma, theta, vega) when available
- Implied volatility per contract
- Bid/ask, open interest, day volume
- Summary stats: total call/put volume, total call/put OI, put/call ratio

### Expiration Discovery

`GET /options/expirations/{ticker}` returns all available expiration dates.

### Chain Filtering

Can filter by:
- Expiration date
- Contract type (call/put)

---

## 12. Monte Carlo Simulation

**Files:** `analysis/montecarlo.py`, `api/routes_montecarlo.py`

### Models

| Model | Formula |
|-------|---------|
| GBM | `S(t+dt) = S(t) * exp((mu - sigma^2/2)*dt + sigma*sqrt(dt)*Z)` |
| Merton Jump-Diffusion | GBM + `J_t` where `N_t ~ Poisson(lambda*dt)`, `J ~ N(mu_j, sigma_j^2)`, drift compensated by `-lambda*k` |

### Parameter Calibration — `calibrate_parameters(closes)`

1. Log returns → annualized drift (`mu`) and volatility (`sigma`)
2. Jump detection: returns beyond 2.5σ from mean → `lambda_j`, `mu_j`, `sigma_j`
3. Skewness and kurtosis via `scipy.stats`

### Path Simulation — `simulate_paths(s0, mu, sigma, days, n_sims)`

**Variance Reduction (doubles effective paths):**
- **Stratified Sampling:** Partition U[0,1] into N strata, one sample per stratum → `norm.ppf`
- **Antithetic Variates:** Simulate both Z and -Z, producing 2×N paths

Returns shape `(n_paths, days+1)` including S0 at index 0.

### Probability Cone — `compute_probability_cone(paths)`

Extracts percentile bands (5, 10, 25, 50, 75, 90, 95) at each timestep for fan chart visualization.

### Target Price Analysis — `compute_target_probability(paths, target, direction)`

| Metric | Description |
|--------|-------------|
| `probability` | P(path crosses target at any point during holding period) |
| `probability_at_expiry` | P(terminal price crosses target) |
| `expected_first_hit_day` | Average first day target is reached |

### VaR & CVaR — `compute_var_cvar(paths, position_value)`

```
terminal_returns = (S_T - S_0) / S_0
VaR_q  = -percentile(returns, (1-q)*100)
CVaR_q = -E[returns | returns < -VaR_q]
```

Computed at 95% and 99% confidence, both as % and dollar amounts.

### Distribution Stats — `compute_distribution_stats(paths)`

Terminal price statistics: mean, median, std, skewness, kurtosis, min, max, percentiles (5/10/25/50/75/90/95), and 50-bin histogram with `{price_low, price_high, count, density}`.

### Orchestrator — `run_monte_carlo(bars, holding_days=30, n_sims=10000, ...)`

Pipeline: calibrate → simulate → cone + target + VaR + distribution. Sends 200 sampled paths (not all 20K) for visualization. Includes last 60 bars of historical prices for chart overlay. Generates forward dates skipping weekends.

### API Endpoint

`POST /api/montecarlo/simulate`

**Request (Pydantic validated):**

| Param | Type | Default | Constraints |
|-------|------|---------|-------------|
| `ticker` | string | required | — |
| `holding_days` | int | 30 | 5-252 |
| `n_sims` | int | 10000 | 1,000-100,000 |
| `target_price` | float | null | optional |
| `position_value` | float | 10000 | for VaR |
| `model` | string | "gbm" | `gbm` or `jump_diffusion` |
| `drift_mode` | string | "historical" | `historical` or `risk_free` |

Cache TTL: 300s.

### Frontend Panel — `MonteCarloTerminal.tsx`

**Accent color:** Magenta `#d946ef`

**Sub-components:**
- `ProbabilityConeChart` — lightweight-charts: historical line + 6 graded cone bands (blue opacity) + median dashed + 50 sample paths (thin, 4% opacity) + target price line
- `DistributionHistogram` — HistogramSeries colored by position vs current price (magenta = below, green = current, blue = above)
- `ProbabilityGauge` — SVG arc gauge (0-100%) for target probability
- `RiskCard` — 2×2 grid of VaR/CVaR metrics in red
- `StatsTable` — 5-column grid of distribution statistics

---

## 13. Caching Strategy

All caching is **in-memory TTL-based** (`core/cache.py`).

| Data | Cache Key | TTL | Why |
|------|-----------|-----|-----|
| Market overview | `market:overview` | 10s | Near real-time watchlist prices |
| Chart bars | `aggs:{ticker}:{timespan}:...` | 15s | Responsive intraday charts |
| Signals | `signal:{ticker}` | 30s | Balance freshness vs API cost |
| Scanner presets | `scan:{type}:{filters}` | 30s | Movers change frequently |
| Options chain | `options:{ticker}:{exp}:{type}` | 30s | Active options data |
| Gann range | `gann:range:{ticker}:{days}` | 60s | Period high/low changes slowly |
| Options expirations | `expirations:{ticker}` | 120s | Rarely changes |
| Backtest results | `backtest:{ticker}:...` | 300s | Historical data is stable |
| Actionable scan | `actionable:{universe}:{risk}` | 300s | Expensive (122 API calls) |
| Pairs scan | `pairs:scan:{universe}:...` | 300s | Expensive (N^2 pair analysis) |
| Volume scan | `voids:scan:{universe}:...` | 300s | Expensive (volume profile + GARCH) |
| Springboard scan | `springboard:{universe}` | 300s | Universe-wide scan |
| Monte Carlo sim | `mc:{ticker}:{days}:...` | 300s | Expensive (10K+ path simulation) |
| Ticker bars (shared) | `bars:6m:{ticker}` | 300s | Reused across all scanners |

### Cross-Scanner Bar Reuse

The `bars:6m:{ticker}` cache key is shared across Pairs, Volume, Springboard, and Actionable scanners. After any scanner runs, subsequent scanners reuse the cached bars — no duplicate API calls within a 5-minute window.

---

## 14. Architecture Overview

### Stack

| Layer | Technology | Port |
|-------|-----------|------|
| Backend | FastAPI (Python) | 8000 |
| Frontend | Next.js 16 (React, TypeScript) | 3003 |
| Market Data | Polygon.io (Massive REST API) | — |
| Insider Data | SEC EDGAR + SQLite | — |
| State Management | Zustand | — |
| Charting | TradingView Lightweight Charts | — |
| Styling | Tailwind CSS v4 + CSS Variables | — |

### API Route Map (13 routers)

| Router | Prefix | Purpose |
|--------|--------|---------|
| signals | `/api/signals` | Composite + individual signal models |
| chart | `/api/chart` | OHLCV bars, snapshots, indicators |
| options | `/api/options` | Options chain + expirations |
| scanner | `/api/scanner` | Preset scans (gainers, losers, etc.) |
| actionable | `/api/scanner/actionable` | Full trade plans with entry/stop/targets |
| gann | `/api/gann` | Gann Square of 9 price ranges |
| backtest | `/api/backtest` | Historical strategy simulation |
| insider | `/api/insider` | SEC EDGAR insider purchase analysis |
| pairs | `/api/analysis/pairs` | Cointegration pair discovery |
| volume | `/api/analysis/volume` | Volume profile + liquidity voids |
| springboard | `/api/analysis/springboard` | Month-low bounce scanner |
| montecarlo | `/api/montecarlo` | Monte Carlo simulation (GBM + Jump-Diffusion) |
| settings | `/api/settings` | API keys, watchlist, signal weights |

### WebSocket

`WS /ws` supports:
- `subscribe` — Stream price snapshots for watchlist tickers
- `get_signal` — Fetch composite signal on demand

### Frontend Panels

| Panel | Route Key | What It Shows |
|-------|-----------|--------------|
| Dashboard | `dashboard` | Chart, Watchlist, Scanner, News, Signals, Gann S/R |
| Options | `options` | Options chain with calls/puts grid |
| Scanner | `scanner` | Preset scans (gainers, losers, etc.) |
| Alpha Scanner | `alpha-scanner` | Actionable trade plans with position sizing |
| Insider Alpha | `insider` | SEC EDGAR leaderboard, feed, clusters, conviction |
| Gann Sq9 | `gann` | Interactive Gann Square of 9 with chart overlay |
| Backtest | `backtest` | Historical strategy simulator with equity curve |
| Pairs | `pairs` | Cointegration pair scanner with spread charts |
| Liquidity | `volume` | Volume profile + liquidity void detector |
| Springboard | `springboard` | Month-low bounce + week-high breakout scanner |
| Monte Carlo | `montecarlo` | MC simulation with probability cone, VaR, target analysis |
| Settings | `settings` | API keys, signal weights, watchlist management |

### Theme System

- CSS Variables in `globals.css` (`:root` for dark, `[data-theme="light"]` for light)
- Zustand store holds `theme` state with localStorage persistence
- ThemeProvider syncs `data-theme` attribute on `<html>`
- Toggle button (sun/moon) in TopBar
- TradingView charts use direct hex values (can't resolve CSS vars)
