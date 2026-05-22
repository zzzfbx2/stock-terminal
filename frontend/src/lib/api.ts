const BASE = '/api';

async function fetcher<T>(url: string): Promise<T> {
  const res = await fetch(`${BASE}${url}`);
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  return res.json();
}

export const api = {
  // Health
  health: () => fetcher<{ status: string }>('/health'),

  // Chart / Market Data
  getAggs: (ticker: string, timespan = 'day', from?: string, to?: string) =>
    fetcher<{ bars: Bar[] }>(`/chart/aggs/${ticker}?timespan=${timespan}${from ? `&from_date=${from}` : ''}${to ? `&to_date=${to}` : ''}`),

  getSnapshot: (ticker: string) =>
    fetcher<Snapshot>(`/chart/snapshot/${ticker}`),

  getIndicators: (ticker: string) =>
    fetcher<Indicators>(`/chart/indicators/${ticker}`),

  // Signals
  getSignals: (ticker: string) =>
    fetcher<CompositeSignal>(`/signals/${ticker}`),

  getGarch: (ticker: string) =>
    fetcher<SignalComponent>(`/signals/${ticker}/garch`),

  getRainbow: (ticker: string) =>
    fetcher<SignalComponent>(`/signals/${ticker}/rainbow`),

  // Scanner
  getScanPresets: () =>
    fetcher<Record<string, { description: string }>>('/scanner/presets'),

  runScan: (scanType: string) =>
    fetcher<{ results: Snapshot[] }>(`/scanner/run/${scanType}`),

  // Benzinga
  getConsensus: (ticker: string) =>
    fetcher<BenzingaConsensus>(`/benzinga/consensus/${ticker}`),

  getEarnings: (ticker: string) =>
    fetcher<{ ticker: string; earnings: BenzingaEarning[] }>(`/benzinga/earnings/${ticker}`),

  getAnalystRatings: (ticker: string) =>
    fetcher<{ ticker: string; ratings: BenzingaRating[] }>(`/benzinga/ratings/${ticker}`),

  // Macro
  getMacroRegime: () =>
    fetcher<MacroRegime>('/macro/regime'),

  getYields: () =>
    fetcher<{ yields: TreasuryYield[] }>('/macro/yields'),

  getMacroDashboard: () =>
    fetcher<MacroDashboard>('/macro/dashboard'),

  // Market
  getOverview: () =>
    fetcher<{ watchlist: Snapshot[] }>('/market/overview'),

  getNews: (ticker?: string) =>
    fetcher<NewsItem[]>(`/market/news${ticker ? `?ticker=${ticker}` : ''}`),

  getTickerDetails: (ticker: string) =>
    fetcher<TickerDetails>(`/ticker/${ticker}/details`),

  // Settings
  getApiKeys: () =>
    fetcher<ApiKeysStatus>('/settings/api-keys'),

  updateApiKeys: (keys: Partial<ApiKeysUpdate>) =>
    fetch(`${BASE}/settings/api-keys`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(keys),
    }).then(r => r.json()),

  getWatchlist: () =>
    fetcher<{ tickers: string[] }>('/settings/watchlist'),

  updateWatchlist: (tickers: string[]) =>
    fetch(`${BASE}/settings/watchlist`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tickers }),
    }).then(r => r.json()),

  getSignalWeights: () =>
    fetcher<SignalWeights>('/settings/signal-weights'),

  updateSignalWeights: (weights: Partial<SignalWeights>) =>
    fetch(`${BASE}/settings/signal-weights`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(weights),
    }).then(r => r.json()),

  getSystemStatus: () =>
    fetcher<SystemStatus>('/settings/status'),

  // Insider Alpha
  getInsiderLeaderboard: (sector?: string, limit = 50) =>
    fetcher<{ results: InsiderAlphaScore[]; sectors: string[] }>(
      `/insider/leaderboard?limit=${limit}${sector ? `&sector=${sector}` : ''}`
    ),

  getInsiderFeed: (limit = 50, ticker?: string) =>
    fetcher<{ results: InsiderPurchase[] }>(
      `/insider/feed?limit=${limit}${ticker ? `&ticker=${ticker}` : ''}`
    ),

  getInsiderClusters: (days = 14) =>
    fetcher<{ results: InsiderCluster[] }>(`/insider/clusters?days=${days}`),

  getInsiderConviction: (limit = 20) =>
    fetcher<{ results: InsiderPurchase[] }>(`/insider/conviction?limit=${limit}`),

  getInsiderSectors: () =>
    fetcher<{ results: InsiderSectorStat[] }>('/insider/sectors'),

  getInsiderStats: () =>
    fetcher<InsiderStats>('/insider/stats'),

  getInsiderTicker: (ticker: string) =>
    fetcher<{ results: InsiderPurchase[]; ticker: string }>(`/insider/ticker/${ticker}`),

  // Gann
  getGannPriceRange: (ticker: string, days = 365) =>
    fetcher<GannPriceRange>(`/gann/price-range/${ticker}?days=${days}`),

  // Actionable Scanner
  runActionableScan: (req: ActionableScanRequest) =>
    fetch(`${BASE}/scanner/actionable`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    }).then(r => {
      if (!r.ok) throw new Error(`Scan failed: ${r.status}`);
      return r.json() as Promise<ActionableScanResponse>;
    }),

  // Backtest
  runBacktest: (req: BacktestRequest) =>
    fetch(`${BASE}/backtest/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    }).then(r => {
      if (!r.ok) throw new Error(`Backtest failed: ${r.status}`);
      return r.json() as Promise<BacktestResponse>;
    }),

  // Pairs / Cointegration
  scanPairs: (universe: string = 'all', minZscore: number = 1.5) =>
    fetcher<PairsScanResponse>(`/analysis/pairs?universe=${universe}&min_zscore=${minZscore}`),

  testPair: (a: string, b: string) =>
    fetcher<PairAnalysis>(`/analysis/pairs/test?a=${a}&b=${b}`),

  // Volume / Liquidity Voids
  scanVoids: (universe: string = 'all', minScore: number = 40) =>
    fetcher<VoidScanResponse>(`/analysis/volume/scan?universe=${universe}&min_score=${minScore}`),

  getVolumeProfile: (ticker: string) =>
    fetcher<VolumeTickerAnalysis>(`/analysis/volume/profile?ticker=${ticker}`),

  // Springboard Scanner
  scanSpringboard: (universe: string = 'all') =>
    fetcher<SpringboardScanResponse>(`/analysis/springboard/scan?universe=${universe}`),

  getSpringboardTicker: (ticker: string) =>
    fetcher<SpringboardResult>(`/analysis/springboard/ticker?ticker=${ticker}`),

  // Rainbow Oscillator Scanner
  scanRainbow: (tickers: string[]) =>
    fetch(`${BASE}/analysis/rainbow/scan`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tickers }),
    }).then(r => {
      if (!r.ok) throw new Error(`Rainbow scan failed: ${r.status}`);
      return r.json() as Promise<RainbowScanResponse>;
    }),

  getRainbowTicker: (ticker: string) =>
    fetcher<RainbowScanResult>(`/analysis/rainbow/ticker?ticker=${ticker}`),

  // Monte Carlo Simulation
  runMonteCarlo: (req: MonteCarloRequest) =>
    fetch(`${BASE}/montecarlo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    }).then(r => {
      if (!r.ok) throw new Error(`Simulation failed: ${r.status}`);
      return r.json() as Promise<MonteCarloResponse>;
    }),

  // Regime-Aware Monte Carlo
  runRegimeMC: (req: RegimeMCRequest) =>
    fetch(`${BASE}/regime-mc/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    }).then(r => {
      if (!r.ok) throw new Error(`Regime MC failed: ${r.status}`);
      return r.json() as Promise<RegimeMCResponse>;
    }),

  // Alerts
  createAlert: (data: { ticker: string; alert_type: string; condition: string; threshold: number; message?: string }) =>
    fetch(`${BASE}/alerts/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).then(r => r.json() as Promise<AlertRule>),

  listAlerts: () =>
    fetcher<{ rules: AlertRule[] }>('/alerts/list'),

  deleteAlert: (id: string) =>
    fetch(`${BASE}/alerts/${id}`, { method: 'DELETE' }).then(r => r.json()),

  getAlertHistory: () =>
    fetcher<{ alerts: AlertPayload[] }>('/alerts/history'),

  // Box Breakout Assessment
  assessBox: (req: BoxAssessRequest) =>
    fetch(`${BASE}/box/assess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    }).then(r => {
      if (!r.ok) throw new Error(`Box assess failed: ${r.status}`);
      return r.json() as Promise<BoxAssessResponse>;
    }),
};

// Types
export interface Bar {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  vwap: number;
}

export interface Snapshot {
  ticker: string;
  price?: number;
  change?: number;
  change_percent: number;
  volume: number;
  open: number;
  high: number;
  low: number;
  close: number;
  vwap: number;
  prev_close: number;
  scan_reason?: string;
  gap_percent?: number;
}

export interface SignalComponent {
  name: string;
  score: number;
  signal: string;
  details: Record<string, unknown>;
  timestamp: string;
}

export interface CompositeSignal {
  ticker: string;
  score: number;
  signal: string;
  confidence: number;
  components: SignalComponent[];
  timestamp: string;
}

export interface Indicators {
  ticker: string;
  sma_20: { timestamp: number; value: number }[];
  sma_50: { timestamp: number; value: number }[];
  ema_12: { timestamp: number; value: number }[];
  ema_26: { timestamp: number; value: number }[];
  rsi: { timestamp: number; value: number }[];
  macd: { timestamp: number; value: number; signal: number; histogram: number }[];
}

export interface NewsItem {
  id: string;
  title: string;
  author: string;
  published_utc: string;
  article_url: string;
  tickers: string[];
  description: string;
  image_url: string;
  publisher: string;
}

export interface TickerDetails {
  ticker: string;
  name: string;
  market_cap: number;
  description: string;
}

export interface ApiKeysStatus {
  massive_api_key: string;
  massive_s3_access_key_id: string;
  massive_s3_secret_access_key: string;
  massive_s3_endpoint: string;
  massive_s3_bucket: string;
  has_api_key: boolean;
  has_s3_keys: boolean;
}

export interface ApiKeysUpdate {
  massive_api_key: string;
  massive_s3_access_key_id: string;
  massive_s3_secret_access_key: string;
  massive_s3_endpoint: string;
  massive_s3_bucket: string;
}

export interface SignalWeights {
  garch_weight: number;
  rainbow_weight: number;
  insider_weight: number;
}

export interface SystemStatus {
  api_connected: boolean;
  s3_configured: boolean;
  api_error?: string;
}

// Insider Alpha types
export interface InsiderAlphaScore {
  ticker: string;
  company_name: string;
  sector: string;
  alpha_score: number;
  buy_count: number;
  total_value: number;
  win_rate: number;
  avg_return: number;
  last_buy_date: string;
  // Conviction multiplier fields
  conviction_score: number;
  cluster_multiplier: number;
  golden_cross_multiplier: number;
  has_cluster: number;       // 0 or 1
  has_golden_cross: number;  // 0 or 1
}

export interface InsiderPurchase {
  id: number;
  ticker: string;
  company_name: string;
  insider_name: string;
  insider_title: string;
  filing_date: string;
  transaction_date: string;
  shares: number;
  price_per_share: number;
  total_value: number;
  sector: string;
  forward_return: number | null;
  is_win: number | null;
  filing_url: string;
}

export interface InsiderCluster {
  ticker: string;
  company_name: string;
  sector: string;
  insider_count: number;
  cluster_value: number;
  first_buy: string;
  last_buy: string;
  insiders: string;
}

export interface InsiderSectorStat {
  sector: string;
  purchase_count: number;
  stock_count: number;
  total_value: number;
  avg_return: number | null;
  win_rate: number | null;
}

// Gann types
export interface GannPriceRange {
  ticker: string;
  period_days: number;
  current_price: number;
  period_high: number;
  period_high_date: string;
  period_low: number;
  period_low_date: string;
}

export interface InsiderStats {
  total_purchases: number;
  total_stocks: number;
  total_value: number;
  avg_return: number;
  overall_win_rate: number;
  fetch_done: number;
  fetch_total: number;
}

// Actionable Scanner types
export interface TradePlanTarget {
  label: string;
  price: number;
  pct: number;
  rr: number;
}

export interface TradePlanSignals {
  rainbow: number;
  momentum: number;
  garch: number;
  gann: number;
  composite: number;
}

export interface TradePlan {
  ticker: string;
  price: number;
  action: 'STRONG_BUY' | 'BUY' | 'SELL' | 'STRONG_SELL';
  confluence_score: number;
  signals: TradePlanSignals;
  entry: number;
  stop_loss: number;
  stop_pct: number;
  stop_basis: string;
  targets: TradePlanTarget[];
  shares: number;
  risk_per_share: number;
  atr: number;
  change_pct: number;
  volume: number;
}

export interface ActionableScanRequest {
  risk_per_trade: number;
  universe: 'all' | 'dow30' | 'nasdaq100';
}

export interface ActionableScanResponse {
  results: TradePlan[];
  scan_time_seconds: number;
  tickers_scanned: number;
  tickers_with_signal: number;
  tickers_failed: number;
  buy_count: number;
  sell_count: number;
  universe: string;
  risk_per_trade: number;
}

// Backtest types
export interface BacktestRequest {
  ticker: string;
  from_date: string;
  to_date: string;
  entry_threshold: number;
  exit_threshold: number;
  initial_capital: number;
}

export interface BacktestTrade {
  entry_date: string;
  entry_price: number;
  entry_score: number;
  exit_date: string;
  exit_price: number;
  exit_score: number;
  return_pct: number;
  pnl: number;
  holding_days: number;
}

export interface BacktestMetrics {
  total_return_pct: number;
  annualized_return_pct: number;
  max_drawdown_pct: number;
  sharpe_ratio: number;
  win_rate_pct: number;
  total_trades: number;
  avg_trade_return_pct: number;
  avg_holding_days: number;
  profit_factor: number;
  best_trade_pct: number;
  worst_trade_pct: number;
}

export interface EquityPoint {
  date: string;
  equity: number;
  drawdown_pct: number;
}

export interface StrategyResult {
  strategy_name: string;
  metrics: BacktestMetrics;
  trades: BacktestTrade[];
  equity_curve: EquityPoint[];
  daily_signals: { date: string; score: number }[];
}

export interface BacktestResponse {
  ticker: string;
  from_date: string;
  to_date: string;
  bar_count: number;
  entry_threshold: number;
  exit_threshold: number;
  strategies: StrategyResult[];
  best_strategy: string;
  buy_and_hold_return_pct: number;
}

// Pairs / Cointegration types
export interface SpreadPoint {
  timestamp: number;
  z_score: number;
  spread: number;
  price_a: number;
  price_b: number;
}

export interface PairAnalysis {
  ticker_a: string;
  ticker_b: string;
  sector: string;
  price_a: number;
  price_b: number;
  hedge_ratio: number;
  alpha: number;
  adf_statistic: number;
  p_value: number;
  is_cointegrated: boolean;
  z_score: number;
  spread_mean: number;
  spread_std: number;
  half_life_days: number;
  correlation: number;
  trade_direction: 'SHORT_A_LONG_B' | 'LONG_A_SHORT_B' | 'APPROACHING_SHORT' | 'APPROACHING_LONG' | 'NONE';
  common_bars: number;
  spread_history?: SpreadPoint[];
  analysis_time_seconds?: number;
  error?: string;
  // Hurst + OU enrichment
  hurst?: number;
  hurst_regime?: string;
  hurst_description?: string;
  ou_is_mean_reverting?: boolean;
  ou_theta?: number;
  ou_mu?: number;
  ou_sigma_eq?: number;
  ou_z_score?: number;
  ou_quality?: number;
  ou_r_squared?: number;
  ou_forecasts?: Array<{
    horizon_days: number;
    expected_spread: number;
    decay_factor: number;
    convergence_pct: number;
  }>;
}

export interface PairsScanResponse {
  pairs: PairAnalysis[];
  scan_time_seconds: number;
  pairs_tested: number;
  cointegrated_count: number;
  actionable_count: number;
  sectors_scanned: number;
  universe: string;
  min_zscore: number;
}

// Volume / Liquidity Void types
export interface VolumeProfileBin {
  index: number;
  price_low: number;
  price_high: number;
  price_mid: number;
  volume: number;
  node_type: 'HVN' | 'LVN' | 'normal';
  is_poc: boolean;
  in_value_area: boolean;
  volume_pct: number;
}

export interface LiquidityVoid {
  zone_low: number;
  zone_high: number;
  zone_mid: number;
  zone_volume: number;
  num_bins: number;
  severity: number;
  proximity: number;
  distance_pct: number;
  direction: 'BELOW' | 'ABOVE' | 'AT_VOID';
  age_days: number;
  poc_gravity: number;
  raw_score: number;
  final_score: number;
  classification: 'HIGH_PROBABILITY' | 'MODERATE' | 'LOW';
  garch_multiplier: number;
  age_multiplier: number;
}

export interface FairValueGap {
  gap_low: number;
  gap_high: number;
  gap_mid: number;
  gap_size_pct: number;
  direction: 'BULLISH' | 'BEARISH';
  age_days: number;
  distance_pct: number;
  filled: boolean;
}

export interface VoidTradeSetup {
  side: 'LONG' | 'SHORT';
  entry: number;
  stop: number;
  target: number;
  risk: number;
  reward: number;
  rr_ratio: number;
  void_score: number;
  classification: string;
  basis: string;
}

export interface VolumeTickerAnalysis {
  ticker: string;
  price: number;
  poc: number;
  vah: number;
  val: number;
  total_volume: number;
  void_count: number;
  fvg_count: number;
  top_void_score: number;
  top_void_direction: string;
  garch_regime: 'contracting' | 'expanding' | 'normal' | 'unknown';
  garch_trend: 'decreasing' | 'increasing' | 'unknown';
  garch_score: number;
  vol_20d: number;
  vol_60d: number;
  vol_ratio: number;
  voids: LiquidityVoid[];
  fvgs: FairValueGap[];
  trade_setups: VoidTradeSetup[];
  profile_bins?: VolumeProfileBin[];
  period_high?: number;
  period_low?: number;
  bin_width?: number;
  analysis_time_seconds?: number;
  error?: string;
}

export interface VoidScanResponse {
  tickers: VolumeTickerAnalysis[];
  scan_time_seconds: number;
  tickers_scanned: number;
  tickers_with_voids: number;
  high_prob_count: number;
  universe: string;
  min_score: number;
}

// Springboard Scanner types
export interface SpringboardResult {
  ticker: string;
  signal: 'BUY' | 'SELL';
  current_close: number;
  prev_month_low: number;
  prev_month_high: number;
  prev_week_high: number;
  prev_week_low: number;
  bounce_proximity: number;
  breakout_strength: number;
  volume_ratio: number;
  springboard_score: number;
  setup_quality: 'A+' | 'A' | 'B' | 'C';
  error?: string;
}

export interface SpringboardScanResponse {
  results: SpringboardResult[];
  scan_time_seconds: number;
  tickers_scanned: number;
  tickers_with_signal: number;
  tickers_failed: number;
  buy_count: number;
  sell_count: number;
  universe: string;
}

// Rainbow Regression Scanner types
export interface RainbowChartData {
  timestamps: string[];
  ohlc: { open: number[]; high: number[]; low: number[]; close: number[] };
  volume: number[];
  bands: Record<string, number[]>;      // band_0..band_9
  center_line: number[];
  scores: number[];                      // 0-100 per bar
  buy_signals: number[];                 // bar indices
  sell_signals: number[];                // bar indices
  zone_colors: string[];
  zone_labels: string[];
}

export interface RainbowScanResult {
  ticker: string;
  price: number;
  change_pct: number;
  score: number;                         // 0-100
  zone: string;
  zone_color: string;
  signal: 'BUY' | 'SELL' | 'HOLD';
  strength: number;                      // 0-100
  center_price: number;
  entry_zone_top: number;
  target_price: number;
  stop_loss: number;
  risk_reward: number;
  r_squared: number;
  slope: number;
  intercept: number;
  sigma: number;
  chart?: RainbowChartData;              // only in detail response
  error?: string;
}

export interface RainbowScanResponse {
  results: RainbowScanResult[];
  scan_time_seconds: number;
  tickers_scanned: number;
  tickers_failed: number;
  buy_count: number;
  sell_count: number;
  hold_count: number;
}

// Monte Carlo Simulation types
export interface MonteCarloRequest {
  ticker: string;
  holding_days: number;
  n_sims: number;
  target_price: number | null;
  position_value: number;
  model: 'gbm' | 'jump_diffusion';
  drift_mode: 'historical' | 'risk_free';
}

export interface MCParameters {
  mu: number;
  sigma: number;
  lambda_j: number;
  mu_j: number;
  sigma_j: number;
  skewness: number;
  kurtosis: number;
}

export interface MCCone {
  p5: number[];
  p10: number[];
  p25: number[];
  p50: number[];
  p75: number[];
  p90: number[];
  p95: number[];
}

export interface MCTargetAnalysis {
  target_price: number;
  direction: 'above' | 'below';
  probability: number;
  probability_at_expiry: number;
  expected_first_hit_day: number | null;
  paths_reaching: number;
  total_paths: number;
}

export interface MCRiskMetrics {
  var_95_pct: number;
  var_99_pct: number;
  cvar_95_pct: number;
  cvar_99_pct: number;
  var_95_dollar: number;
  var_99_dollar: number;
  cvar_95_dollar: number;
  cvar_99_dollar: number;
}

export interface MCHistogramBin {
  price_low: number;
  price_high: number;
  count: number;
  density: number;
}

export interface MCDistribution {
  mean_price: number;
  median_price: number;
  std_price: number;
  mean_return_pct: number;
  median_return_pct: number;
  skewness: number;
  kurtosis: number;
  min_price: number;
  max_price: number;
  p5: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  histogram: MCHistogramBin[];
}

export interface MonteCarloResponse {
  ticker: string;
  current_price: number;
  holding_days: number;
  n_simulations: number;
  model: string;
  drift_mode: string;
  parameters: MCParameters;
  cone: MCCone;
  target_analysis: MCTargetAnalysis | null;
  risk_metrics: MCRiskMetrics;
  distribution: MCDistribution;
  sample_paths: number[][];
  history: {
    prices: number[];
    dates: string[];
  };
  forward_dates: string[];
}

// Regime-Aware Monte Carlo types
export interface RegimeMCRequest {
  ticker: string;
  holding_days: number;
  n_sims: number;
  target_price: number | null;
  position_value: number;
  model: 'regime_aware' | 'jump_diffusion';
}

export interface RegimeInfo {
  regime: 'MEAN_REVERTING' | 'TRENDING' | 'RANDOM_WALK';
  hurst: number;
  ou_slope: number;
  ou_pvalue: number;
  ou_params: Record<string, number>;
  trend_tstat: number;
  trend_direction: string;
  trend_slope: number;
}

export interface VolatilityInfo {
  volatility: number;
  source: 'implied_volatility' | 'garch' | 'realized';
  [key: string]: unknown;
}

export interface RegimeMCProbabilities {
  prob_profit: number;
  prob_up_5pct: number;
  prob_up_10pct: number;
  prob_down_5pct: number;
  prob_down_10pct: number;
}

export interface RegimeMCRisk {
  var_95_pct: number;
  var_99_pct: number;
  cvar_95_pct: number;
  cvar_99_pct: number;
  var_95_dollar: number;
  var_99_dollar: number;
  cvar_95_dollar: number;
  cvar_99_dollar: number;
  max_drawdown_median_pct: number;
  max_drawdown_p95_pct: number;
}

export interface RegimeMCResponse {
  ticker: string;
  current_price: number;
  holding_days: number;
  n_simulations: number;
  model: string;
  regime: RegimeInfo;
  volatility: VolatilityInfo;
  kernel_used: string;
  kernel_params: Record<string, unknown>;
  parameters: { volatility: number; skewness: number; excess_kurtosis: number };
  cone: MCCone;
  probabilities: RegimeMCProbabilities;
  target_analysis: { target_price: number; direction: string; prob_at_expiry: number; prob_ever: number; avg_first_hit_day: number | null } | null;
  risk_metrics: RegimeMCRisk;
  distribution: MCDistribution;
  sample_paths: number[][];
  history: { prices: number[]; dates: string[] };
  forward_dates: string[];
}

// Box Breakout types
export interface BoxAssessRequest {
  ticker: string;
  is_fno: boolean;
}

export interface BoxLevels {
  pdh: number;
  pdl: number;
  box_range: number;
  box_midpoint: number;
  adr_10: number;
  adr_consumed: number;
  today_high: number;
  today_low: number;
  ltp: number;
}

export interface BoxPosition {
  position: 'ABOVE_PDH' | 'AT_PDH' | 'INSIDE_BOX' | 'AT_PDL' | 'BELOW_PDL';
  position_pct: number;
}

export interface BoxFactor {
  name: string;
  weight: number;
  score: number;
  label: string;
  value: unknown;
}

export interface BoxTrade {
  direction: 'LONG_BREAK' | 'SHORT_BREAK' | 'FADE_SHORT' | 'FADE_LONG' | 'NO_TRADE';
  entry?: number;
  stop_loss?: number;
  target_1?: number;
  target_2?: number;
  risk?: number;
  reward_risk_ratio?: number;
}

export interface FakeoutCheck {
  check: string;
  triggered: boolean;
  condition: string;
  value: unknown;
  rationale: string;
}

export interface FakeoutChecklist {
  risk_pct: number;
  risk_label: 'EXTREME' | 'HIGH' | 'MODERATE' | 'LOW';
  triggered_count: number;
  total_checks: number;
  checklist: FakeoutCheck[];
}

export interface BoxInsight {
  type: string;
  icon: string;
  title: string;
  text: string;
  sentiment: 'bullish' | 'bearish' | 'neutral' | 'warning';
}

export interface BoxAssessment {
  box: BoxLevels;
  position: BoxPosition;
  breakout_score: number;
  score_label: string;
  factors: BoxFactor[];
  trade: BoxTrade;
  fakeout: FakeoutChecklist;
  is_fno: boolean;
  atr: number;
  insights: BoxInsight[];
}

export interface BoxAssessResponse {
  ticker: string;
  ltp: number;
  assessment: BoxAssessment;
}

// Alert types
export interface AlertRule {
  id: string;
  ticker: string;
  alert_type: 'signal_threshold' | 'price_level';
  condition: 'above' | 'below';
  threshold: number;
  message: string;
  created_at: number;
  fired: boolean;
  fired_at: number | null;
  one_shot: boolean;
}

export interface AlertPayload {
  id: string;
  ticker: string;
  type: string;
  message: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  value: number;
  threshold: number;
  timestamp: number;
}

// Benzinga types
export interface BenzingaConsensus {
  ticker: string;
  consensus_rating?: string;
  consensus_rating_value?: number;
  consensus_price_target?: number;
  buy_ratings: number;
  hold_ratings: number;
  sell_ratings: number;
  strong_buy_ratings: number;
  high_price_target?: number;
  low_price_target?: number;
  error?: string;
}

export interface BenzingaEarning {
  actual_eps: number | null;
  estimated_eps: number | null;
  eps_surprise: number | null;
  eps_surprise_percent: number | null;
  actual_revenue: number | null;
  estimated_revenue: number | null;
  revenue_surprise_percent: number | null;
  date: string;
  fiscal_period: string;
  fiscal_year: number;
}

export interface BenzingaRating {
  analyst: string;
  firm: string;
  rating: string;
  rating_action: string;
  price_target: number | null;
  previous_rating: string;
  date: string;
}

// Macro types
export interface MacroRegime {
  regime: 'RISK-ON' | 'RISK-OFF' | 'CAUTIOUS' | 'NEUTRAL';
  yield_spread: number | null;
  yield_10y: number | null;
  yield_2y: number | null;
  cpi_latest: number | null;
  cpi_trend: number | null;
  cpi_3mo_ago: number | null;
}

export interface YieldCurvePoint {
  maturity: string;
  months: number;
  yield_pct: number;
}

export interface YieldHistoryPoint {
  date: string;
  yield_10y: number;
  yield_2y: number;
  spread: number;
}

export interface InflationHistoryPoint {
  date: string;
  cpi_yoy: number | null;
  cpi_core: number | null;
}

export interface MacroDashboard {
  regime: MacroRegime;
  yield_curve: YieldCurvePoint[];
  yield_history: YieldHistoryPoint[];
  inflation_history: InflationHistoryPoint[];
  spread_10y_2y: number | null;
  spread_10y_3m: number | null;
  curve_shape: 'INVERTED' | 'FLAT' | 'NORMAL' | 'STEEP';
}

export interface TreasuryYield {
  yield_1_month: number | null;
  yield_3_month: number | null;
  yield_6_month: number | null;
  yield_1_year: number | null;
  yield_2_year: number | null;
  yield_5_year: number | null;
  yield_10_year: number | null;
  yield_30_year: number | null;
  date: string;
}
