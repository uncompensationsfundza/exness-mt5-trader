export type DerivTradeType = 'ACCUMULATORS' | 'OPTIONS';

export type DerivGrowthRate = 0.01 | 0.02 | 0.03 | 0.04 | 0.05;

export type DerivSellCondition = 'TAKE_PROFIT';

export type DerivOptionContractType = 'CALL_PUT' | 'EVEN_ODD' | 'OVER_UNDER';

export type DerivDurationUnit = 't' | 's' | 'm';

export type DerivAccountMode = 'DEMO' | 'REAL';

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

export interface DerivTradeEntry {
  id: string;
  timestamp: number;
  symbol: string;
  tradeType: DerivTradeType;
  strategyId: DerivStrategyId;
  strategyName: string;
  contractLabel: string;
  accountMode: DerivAccountMode;
  stake: number;
  payout: number;
  profit: number;
  outcome: 'WIN' | 'LOSS';
  entrySpot: number;
  exitSpot: number;
  growthRate?: DerivGrowthRate;
  takeProfit?: number;
  contractId?: string;
}

export interface DerivLogEntry {
  id: string;
  timestamp: number;
  level: 'INFO' | 'WARN' | 'ERROR' | 'TRADE';
  message: string;
}
