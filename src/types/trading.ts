export type NavTab =
  | 'dashboard'
  | 'strategies'
  | 'recovery'
  | 'risk-control'
  | 'open-trades'
  | 'settings'
  | 'logs'
  | 'about';

export type OrderSide = 'BUY' | 'SELL';

export type MarketBias = 'Bullish' | 'Bearish' | 'Waiting';

export type Timeframe = 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4' | 'D1';

export type StrategyTimeframe = Timeframe;

export type PivotTimeframe = 'M15' | 'M30' | 'H1' | 'H4' | 'D1';

export type StopLossMethod = 'ATR_STRUCTURE' | 'ATR_MULTIPLIER' | 'FIXED_PIPS' | 'PIVOT_LEVEL';

export type TakeProfitMethod = 'PIVOT_RR' | 'FIXED_RR' | 'FIXED_PIPS' | 'PIVOT_LEVEL';

export type TradingStrategy =
  | 'Confluence'
  | 'EMA Cross'
  | 'Breakout'
  | 'Scalping'
  | 'Pivot Engulfing'
  | 'Trend-Pullback Confluence';

export type TradingMode = 'Live Trading' | 'Demo Simulation' | 'Conservative';

export type DataSourceMode = 'LIVE_MT5' | 'SIMULATION';

export type AccountTradeMode = 'DEMO' | 'REAL' | 'CONTEST' | 'UNKNOWN';

export type AccountMarginMode = 'HEDGING' | 'NETTING' | 'EXCHANGE' | 'UNKNOWN';

export type EquityGoalTargetAction = 'PAUSE_NEW_ENTRIES' | 'CLOSE_BOT_POSITIONS';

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

export type SymbolAvailabilityStatus =
  | 'AVAILABLE'
  | 'WAITING_QUOTE'
  | 'MARKET_CLOSED'
  | 'TRADING_DISABLED'
  | 'CLOSE_ONLY'
  | 'SELECT_FAILED'
  | 'MISSING';

export interface MarketSymbol {
  symbol: string;
  canonicalBase?: string;
  displayName: string;
  category: 'Metals' | 'Forex' | 'Crypto';
  decimals: number;
  pipSize: number; // e.g. 0.10 for XAUUSDm, 0.0001 for EURUSDm, 1.0 for BTCUSDm
  contractSize: number;
  spreadPips: number;
  spreadPoints?: number;
  confluenceScore: number; // out of 9
  bias: MarketBias;
  bid: number;
  ask: number;
  tickTime?: number;
  dayChange: number;
  dayChangePct: number;
  candles: Candle[];
  point?: number;
  tickSize?: number;
  tickValue?: number;
  tickValueProfit?: number;
  tradeStopsLevel?: number;
  visible?: boolean;
  availabilityStatus?: SymbolAvailabilityStatus;
  tradable?: boolean;
  quotePending?: boolean;
  untradableReason?: string | null;
  volumeMin?: number;
  volumeMax?: number;
  volumeStep?: number;
  fillingModes?: string[];
  tradeModeLabel?: string;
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
  marginMode?: AccountMarginMode;
  terminalPath?: string;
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
  swap?: number;
  commission?: number;
  netProfit?: number;
  openedAt: string;
  openTimeSec?: number;
  openTimestampMs?: number;
  magic?: number;
  comment?: string;
  source: 'AUTO' | 'MANUAL';
}

export interface ClosedTrade extends OpenTrade {
  closePrice: number;
  closedAt: string;
  closeReason:
    | 'Manual Close'
    | 'Take Profit'
    | 'Stop Loss'
    | 'Quick Take Profit'
    | 'Equity Goal Target'
    | 'Emergency Stop'
    | 'Hedge Basket Target'
    | 'Hedge Basket Protection'
    | 'Hedge Orphan Close'
    | 'Manual Basket Close'
    | 'Recovery Basket Target'
    | 'Recovery Max Loss Limit'
    | 'Recovery Orphan Close'
    | 'Manual Recovery Close'
    | 'MT5 History';
}

export type BasketExitPolicy = 'CLOSE_ALL' | 'CLOSE_ORIGINAL_FIRST' | 'CLOSE_HEDGE_FIRST';

export type OrphanHedgeAction = 'CLOSE_IMMEDIATELY' | 'KEEP_OPEN';

export type HedgeStatusState =
  | 'MONITORING_ORIGINAL'
  | 'ADVERSE_DETECTED'
  | 'HEDGE_SUBMITTED'
  | 'HEDGE_CONFIRMED'
  | 'HEDGE_REJECTED'
  | 'BASKET_ACTIVE'
  | 'BASKET_CLOSED';

export interface ImmediateHedgeConfig {
  enabled: boolean;
  observationSeconds: number;
  adverseTriggerPipsByBase: Record<string, number>;
  hedgeRatio: number;
  maxHedgesPerPosition: number;
  maxTotalOpenPositions: number;
  maxSpreadPoints: number;
  minFreeMargin: number;
  retryLimit: number;
  basketNetProfitTarget: number;
  basketExitPolicy: BasketExitPolicy;
  enableMaxBasketLoss: boolean;
  maxBasketLoss: number;
  orphanHedgeAction: OrphanHedgeAction;
}

export interface HedgeLegRecord {
  ticket: number;
  symbol: string;
  side: OrderSide;
  requestedLots: number;
  filledLots: number;
  entryPrice: number;
  currentPrice: number;
  floatingProfit: number;
  openedAt: string;
  openTimeSec?: number;
  partialFill: boolean;
  comment: string;
  isOpen: boolean;
}

export interface HedgeBasket {
  basketId: string;
  dataSourceMode: DataSourceMode;
  symbol: string;
  canonicalBase: string;
  originalTicket: number;
  originalSide: OrderSide;
  originalLots: number;
  originalEntryPrice: number;
  originalCurrentPrice: number;
  originalFloatingProfit: number;
  originalOpenTimeSec?: number;
  originalOpenedAt: string;
  originalComment: string;
  originalOpen: boolean;
  hedges: HedgeLegRecord[];
  status: HedgeStatusState;
  statusDetail: string;
  rejectionReason: string | null;
  retryCount: number;
  adverseMovePips: number;
  triggerPips: number;
  currentHedgeRatio: number;
  combinedNetPnL: number;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  closeReason?: string;
}

export type RecoveryLossTriggerMode = 'LOSS_AMOUNT' | 'ADVERSE_PIPS';

export type RecoveryLotSizingMode = 'MATCH_ORIGINAL' | 'FIXED_LOTS';

export type RecoveryOrphanAction = 'CLOSE_IMMEDIATELY' | 'KEEP_UNTIL_TARGET';

export type RecoveryStatusState =
  | 'MONITORING_ORIGINAL'
  | 'LOSS_TRIGGER_REACHED'
  | 'RECOVERY_SUBMITTED'
  | 'RECOVERY_ACTIVE'
  | 'RECOVERY_REJECTED'
  | 'RECOVERY_CLOSED';

export interface AutomaticRecoveryConfig {
  enabled: boolean;
  martingaleEnabled: false;
  lossTriggerMode: RecoveryLossTriggerMode;
  triggerLossAmount: number;
  triggerAdversePips: number;
  tradesPerBatch: number;
  lotSizingMode: RecoveryLotSizingMode;
  fixedRecoveryLots: number;
  maxBatches: number;
  batchStepLossAmount: number;
  batchStepPips: number;
  basketProfitTarget: number;
  enableMaxBasketLoss: boolean;
  maxBasketLoss: number;
  maxTotalOpenPositions: number;
  maxSpreadPoints: number;
  minFreeMargin: number;
  includeManualTrades: boolean;
  orphanAction: RecoveryOrphanAction;
}

export interface RecoveryLegRecord {
  ticket: number;
  batchNumber: number;
  legIndex: number;
  symbol: string;
  side: OrderSide;
  requestedLots: number;
  filledLots: number;
  entryPrice: number;
  currentPrice: number;
  floatingProfit: number;
  openedAt: string;
  openTimeSec?: number;
  partialFill: boolean;
  comment: string;
  isOpen: boolean;
}

export interface RecoveryBasket {
  basketId: string;
  dataSourceMode: DataSourceMode;
  symbol: string;
  canonicalBase: string;
  originalTicket: number;
  originalSide: OrderSide;
  originalLots: number;
  originalEntryPrice: number;
  originalCurrentPrice: number;
  originalFloatingProfit: number;
  originalOpenTimeSec?: number;
  originalOpenedAt: string;
  originalComment: string;
  originalOpen: boolean;
  batchesOpened: number;
  lastBatchAtMs?: number;
  lastBatchEntryCombinedPnL?: number;
  lastBatchAdversePips?: number;
  legs: RecoveryLegRecord[];
  status: RecoveryStatusState;
  statusDetail: string;
  rejectionReason: string | null;
  adverseMovePips: number;
  combinedNetPnL: number;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  closeReason?: string;
}

export type LogLevel = 'success' | 'info' | 'warning' | 'error';

export interface ActivityLogItem {
  id: string;
  timestamp: string;
  level: LogLevel;
  iconType: 'check' | 'search' | 'chart' | 'bridge' | 'rocket' | 'stop' | 'order' | 'info';
  message: string;
}

export type EquityKillSwitchTargetType = 'ACCOUNT_EQUITY' | 'PROFIT_TARGET';

export interface EquityKillSwitchConfig {
  enabled: boolean;
  targetType: EquityKillSwitchTargetType;
  targetAmount: number;
  targetAction?: EquityGoalTargetAction;
  baselineEquity: number | null;
  triggered: boolean;
  triggeredAt: string | null;
  triggeredEquity: number | null;
  triggeredReason: string | null;
}

export interface EmergencyEquityStopConfig {
  enabled: boolean;
  stopBelowEquity: number;
  triggered: boolean;
  triggeredAt: string | null;
  triggeredEquity: number | null;
  triggeredReason: string | null;
}

export interface FastProfitProtectionConfig {
  enableQuickTakeProfit: boolean;
  quickProfitPips: number;
  enableTrailingProfit: boolean;
  trailingActivationPips: number;
  trailingDistancePips: number;
  enableBreakEven: boolean;
  breakEvenActivationPips: number;
}

export interface TradingSettings {
  riskPerTrade: string;
  timeframe: Timeframe;
  strategy: TradingStrategy;
  tradingMode: TradingMode;
  symbolScope: string;
  maxOpenTrades: number;
  maxDailyLoss: string;
  enableTakeProfit: boolean;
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
  marginMode?: AccountMarginMode;
  server: string;
  company: string;
  terminalPath?: string;
  reconnectAttempts: number;
  lastError: string | null;
  serverTime?: number;
  serverUtcOffsetSec?: number;
}

export interface MT5TerminalInfo {
  path: string;
  name: string;
  source: string;
}

export interface MT5TerminalsResponse {
  detected: MT5TerminalInfo[];
  selectedPath: string;
  activePath: string;
  mt5Installed: boolean;
}

export interface PivotEngulfingConfig {
  entryTimeframe: StrategyTimeframe;
  trendTimeframe: StrategyTimeframe;
  pivotTimeframe: PivotTimeframe;
  fastEmaPeriod: number;
  slowEmaPeriod: number;
  smaTrendPeriod: number;
  smaSlopeLookback: number;
  atrPeriod: number;
  enableVolumeConfirmation: boolean;
  volumeSmaPeriod: number;
  minVolumeRatio: number;
  requireEngulfingConfirmation: boolean;
  minEmaSeparationAtr: number;
  minSmaSlopeAtr: number;
  minCandleRangeAtr: number;
  minBodyToRangeRatio: number;
  minEngulfBodyRatio: number;
  stopLossMethod: StopLossMethod;
  fixedStopLossPips: number;
  slAtrBuffer: number;
  slAtrMultiplier: number;
  minSlAtr: number;
  takeProfitMethod: TakeProfitMethod;
  fixedTakeProfitPips: number;
  rewardRiskRatio: number;
  minNetRewardRisk: number;
  riskPerTradePct: number;
  tradingSymbols: string[];
  allowBuy: boolean;
  allowSell: boolean;
  /**
   * When true, the final bar in a live array is treated as still forming unless
   * bar.isClosed === true explicitly confirms closure.
   */
  assumeLatestCandleForming: boolean;
}

export type TrendPullbackLotMode = 'FIXED_LOTS' | 'RISK_PERCENT';

export interface TrendPullbackConfig {
  entryTimeframe: StrategyTimeframe;
  pivotTimeframe: PivotTimeframe;
  enableSessionFilter: boolean;
  startHour: number;
  endHour: number;
  enableSpreadFilter: boolean;
  maxSpreadPoints: number;
  emaPeriod: number;
  rsiPeriod: number;
  rsiBuyMax: number;
  rsiSellMin: number;
  macdFastPeriod: number;
  macdSlowPeriod: number;
  macdSignalPeriod: number;
  atrPeriod: number;
  stopLossMethod: StopLossMethod;
  fixedStopLossPips: number;
  slAtrBuffer: number;
  slAtrMultiplier: number;
  minSlAtr: number;
  takeProfitMethod: TakeProfitMethod;
  fixedTakeProfitPips: number;
  rewardRiskRatio: number;
  minNetRewardRisk: number;
  lotSizingMode: TrendPullbackLotMode;
  fixedLots: number;
  riskPerTradePct: number;
  tradingSymbols: string[];
  allowBuy: boolean;
  allowSell: boolean;
  assumeLatestCandleForming: boolean;
}

