export type NavTab = 'dashboard' | 'open-trades' | 'settings' | 'logs' | 'about';

export type OrderSide = 'BUY' | 'SELL';

export type MarketBias = 'Bullish' | 'Bearish' | 'Waiting';

export type Timeframe = 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4';

export type TradingStrategy = 'Confluence' | 'EMA Cross' | 'Breakout' | 'Scalping';

export type TradingMode = 'Live Trading' | 'Demo Simulation' | 'Conservative';

export type DataSourceMode = 'LIVE_MT5' | 'SIMULATION';

export type AccountTradeMode = 'DEMO' | 'REAL' | 'CONTEST' | 'UNKNOWN';

export interface Candle {
  time?: number;
  timeLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
  ema200: number;
  volume?: number;
}

export interface MarketSymbol {
  symbol: string;
  displayName: string;
  category: 'Metals' | 'Forex' | 'Crypto';
  decimals: number;
  pipSize: number; // e.g. 0.10 for XAUUSDm, 0.0001 for EURUSDm, 1.0 for BTCUSDm
  contractSize: number;
  spreadPips: number;
  confluenceScore: number; // out of 9
  bias: MarketBias;
  bid: number;
  ask: number;
  tickTime?: number;
  dayChange: number;
  dayChangePct: number;
  candles: Candle[];
  tradable?: boolean;
  untradableReason?: string | null;
  volumeMin?: number;
  volumeMax?: number;
  volumeStep?: number;
  enabled?: boolean;
}

export interface AccountInfo {
  login: number;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  leverage: number;
  currency: string;
  server: string;
  company: string;
  tradeMode: AccountTradeMode;
  tradeAllowed: boolean;
}

export interface OpenTrade {
  id: number;
  symbol: string;
  type: OrderSide;
  lots: number;
  entryPrice: number;
  currentPrice?: number;
  sl: number;
  tp: number;
  profit: number;
  openedAt: string;
  source: 'AUTO' | 'MANUAL';
}

export interface ClosedTrade extends OpenTrade {
  closePrice: number;
  closedAt: string;
  closeReason: 'Manual Close' | 'Take Profit' | 'Stop Loss' | 'Emergency Stop' | 'MT5 History';
}

export type LogLevel = 'success' | 'info' | 'warning' | 'error';

export interface ActivityLogItem {
  id: string;
  timestamp: string;
  level: LogLevel;
  iconType: 'check' | 'search' | 'chart' | 'bridge' | 'rocket' | 'stop' | 'order' | 'info';
  message: string;
}

export interface TradingSettings {
  riskPerTrade: string;
  timeframe: Timeframe;
  strategy: TradingStrategy;
  tradingMode: TradingMode;
  symbolScope: string;
  maxOpenTrades: number;
  maxDailyLoss: string;
  takeProfitPips: number;
  stopLossPips: number;
  useTrendFilter: boolean;
  useVolumeFilter: boolean;
  enableNewsFilter: boolean;
}

export interface BridgeStatus {
  bridgeRunning: boolean;
  mt5Installed: boolean;
  mt5Connected: boolean;
  tradeAllowed: boolean;
  accountMode: AccountTradeMode;
  server: string;
  company: string;
  reconnectAttempts: number;
  lastError: string | null;
}
