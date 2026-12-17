export type DerivTradeType = 'ACCUMULATORS' | 'OPTIONS';

export type DerivGrowthRate = 0.01 | 0.02 | 0.03 | 0.04 | 0.05;

export type DerivSellCondition = 'TAKE_PROFIT';

export type DerivOptionContractType = 'CALL_PUT' | 'EVEN_ODD' | 'OVER_UNDER';

export type DerivOptionDirectionMode =
  | 'TREND_FOLLOW'
  | 'RISE'
  | 'FALL'
  | 'EVEN'
  | 'ODD'
  | 'ALTERNATE'
  | 'OVER'
  | 'UNDER';

export type DerivDurationUnit = 't' | 's' | 'm';

export type DerivAccountMode = 'DEMO' | 'REAL';

export type DerivConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'AUTHENTICATING'
  | 'AUTHENTICATED'
  | 'RECONNECTING'
  | 'ERROR';

export type DerivExecutionPhase =
  | 'IDLE'
  | 'REQUESTING_PROPOSAL'
  | 'PURCHASING'
  | 'OPEN_CONTRACT'
  | 'RECOVERING_PURCHASE'
  | 'STOPPING';

export type DerivStrategyId =
  | 'accu_martingale'
  | 'accu_dalembert'
  | 'accu_oscars_grind'
  | 'accu_reverse_martingale'
  | 'accu_reverse_dalembert'
  | 'accu_1_3_2_6'
  | 'opt_martingale'
  | 'opt_dalembert'
  | 'opt_oscars_grind'
  | 'opt_reverse_martingale'
  | 'opt_reverse_dalembert'
  | 'opt_1_3_2_6'
  | 'opt_fixed_stake';

export type DerivRelevantField =
  | 'initialStake'
  | 'growthRate'
  | 'profitThreshold'
  | 'lossThreshold'
  | 'size'
  | 'sellCondition'
  | 'takeProfit'
  | 'optionContractType'
  | 'duration';

export interface DerivStrategyTemplate {
  id: DerivStrategyId;
  tradeType: DerivTradeType;
  name: string;
  shortTag: string;
  description: string;
  stakingRuleSummary: string;
  sizeRole?: 'multiplier' | 'unit_step';
  sizeLabel?: string;
  sizeHelperText?: string;
  relevantFields: DerivRelevantField[];
}

export interface DerivBotConfig {
  tradeType: DerivTradeType;
  strategyId: DerivStrategyId;
  symbol: string;
  initialStake: number;
  growthRate: DerivGrowthRate;
  profitThreshold: number;
  lossThreshold: number;
  size: number;
  sellCondition: DerivSellCondition;
  takeProfit: number;
  optionContractType: DerivOptionContractType;
  optionDirectionMode?: DerivOptionDirectionMode;
  optionDigitBarrier?: number;
  duration: number;
  durationUnit: DerivDurationUnit;
  accountMode: DerivAccountMode;
  realConfirmed: boolean;
  appId: string;
  apiToken: string;
}

export interface DerivVolatilityAsset {
  symbol: string;
  displayName: string;
  submarket: string;
  submarketDisplayName: string;
  pipSize: number;
  isOneSecond: boolean;
  exchangeIsOpen: boolean;
  isTradingSuspended: boolean;
  discoveredFromApi: boolean;
}

export interface DerivContractCheckResult {
  symbol: string;
  tradeType: DerivTradeType;
  verified: boolean;
  available: boolean;
  checking: boolean;
  source: 'DERIV_API' | 'UNVERIFIED';
  supportedGrowthRates: number[];
  supportedOptionTypes: string[];
  minStake?: number;
  maxStake?: number;
  message: string;
  checkedAt: number;
}

export interface DerivTickPoint {
  symbol: string;
  epoch: number;
  quote: number;
}

export interface DerivSessionState {
  strategyId: DerivStrategyId;
  tradeType: DerivTradeType;
  initialStake: number;
  currentStake: number;
  stepIndex: number; // Used by 1-3-2-6 sequence (0..3)
  oscarUnitBalance: number; // Net unit balance within current Oscar's Grind cycle
  oscarUnitStake: number; // Units in current Oscar's Grind cycle (starts at 1)
  consecutiveWins: number;
  consecutiveLosses: number;
  totalTrades: number;
  wins: number;
  losses: number;
  sessionProfit: number;
  stoppedReason: 'PROFIT_THRESHOLD' | 'LOSS_THRESHOLD' | null;
}

export type DerivTransportMode = 'LOCAL_BACKEND' | 'BROWSER_DIRECT';

export type DerivErrorCategory = 'AUTH' | 'WEBSOCKET' | 'GATEWAY' | 'UNKNOWN';

export interface DerivAccountInfo {
  connected: boolean;
  authorized: boolean;
  connectionStatus: DerivConnectionStatus;
  accountMode: DerivAccountMode;
  isVirtual: boolean;
  loginid: string;
  currency: string;
  balance: number | null;
  appId: string;
  hasDemoToken: boolean;
  hasRealToken: boolean;
  maskedDemoToken?: string;
  maskedRealToken?: string;
  lastBalanceUpdate?: number;
  lastError?: string | null;
  lastErrorCategory?: DerivErrorCategory | null;
  transportMode?: DerivTransportMode;
}

export interface DerivProposalQuote {
  id: string;
  symbol: string;
  tradeType: DerivTradeType;
  contractType: string;
  askPrice: number;
  payout: number;
  spot: number;
  spotTime: number;
  longcode: string;
  stake: number;
  currency: string;
  growthRate?: DerivGrowthRate;
  takeProfit?: number;
  duration?: number;
  durationUnit?: DerivDurationUnit;
  barrier?: string;
  dateExpiry?: number;
  maximumPayout?: number;
  maximumTicks?: number;
  tickSizePercentage?: string;
  fetchedAt: number;
}

export interface DerivOpenContract {
  contractId: number;
  transactionId?: number;
  symbol: string;
  tradeType: DerivTradeType;
  contractType: string;
  shortcode: string;
  longcode: string;
  accountMode: DerivAccountMode;
  currency: string;
  buyPrice: number;
  bidPrice?: number;
  payout?: number;
  profit: number;
  profitPercentage?: number;
  status: 'open' | 'sold' | 'won' | 'lost';
  isSold: boolean;
  isSettled: boolean;
  isValidToSell: boolean;
  isExpired: boolean;
  validationError?: string;
  entrySpot?: number;
  currentSpot?: number;
  exitSpot?: number;
  tickCount?: number;
  dateStart?: number;
  dateExpiry?: number;
  takeProfit?: number;
  growthRate?: DerivGrowthRate;
  updatedAt: number;
}

export interface DerivTradeEntry {
  id: string;
  timestamp: number;
  symbol: string;
  tradeType: DerivTradeType;
  strategyId?: DerivStrategyId;
  strategyName: string;
  contractLabel: string;
  contractType?: string;
  accountMode: DerivAccountMode;
  stake: number;
  payout: number;
  profit: number;
  outcome: 'WIN' | 'LOSS';
  entrySpot?: number;
  exitSpot?: number;
  growthRate?: DerivGrowthRate;
  takeProfit?: number;
  contractId: string;
  transactionId?: string;
  purchaseTime?: number;
  sellTime?: number;
  balanceAfter?: number;
  shortcode?: string;
  longcode?: string;
  source?: 'BOT_SETTLEMENT' | 'DERIV_PROFIT_TABLE' | 'DERIV_STATEMENT';
}

export interface DerivLogEntry {
  id: string;
  timestamp: number;
  level: 'INFO' | 'WARN' | 'ERROR' | 'TRADE';
  message: string;
}

export interface DerivEngineSnapshot {
  account: DerivAccountInfo;
  running: boolean;
  executionPhase: DerivExecutionPhase;
  pendingRecovery: boolean;
  activeProposal: DerivProposalQuote | null;
  openContracts: DerivOpenContract[];
  sessionState: DerivSessionState;
  trades: DerivTradeEntry[];
  logs: DerivLogEntry[];
  lastError: string | null;
}
