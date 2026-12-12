import {
  Candle,
  MarketBias,
  MarketSymbol,
  OrderSide,
  PivotEngulfingConfig,
  PivotTimeframe,
  StopLossMethod,
  StrategyTimeframe,
  TakeProfitMethod,
} from '../types/trading';
import {
  DEFAULT_APPROVED_BROKER_SYMBOLS,
  isApprovedInstrumentSymbol,
  normalizeApprovedSymbolList,
  resolveApprovedInstrumentBase,
  symbolsMatchCanonical,
} from './instrumentUniverse';

export type {
  PivotEngulfingConfig,
  PivotTimeframe,
  StopLossMethod,
  StrategyTimeframe,
  TakeProfitMethod,
};

export type SignalDirection = 'BUY' | 'SELL';

export type SignalStatus =
  | 'ACCEPTED_BUY'
  | 'ACCEPTED_SELL'
  | 'REJECTED_TREND'
  | 'REJECTED_VOLUME'
  | 'REJECTED_WEAK_CANDLE'
  | 'REJECTED_COST_OR_STRUCTURE'
  | 'REJECTED_PERMISSION'
  | 'UNFINISHED_CANDLE_IGNORED';

export type SignalMarkerShape = 'FILLED_TRIANGLE' | 'HOLLOW_TRIANGLE' | 'GREY_TRIANGLE' | 'NONE';

export type SignalMarkerColor = 'GREEN' | 'RED' | 'GREY' | 'NONE';

export interface StrategyBar {
  /** Unix epoch timestamp in seconds (required for causal pivot and MTF bucketing). */
  time: number;
  timeLabel?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** Explicit closed-candle flag; when false, bar is never executed. */
  isClosed?: boolean;
}

export interface HourlyPivots {
  /** Period bucket index (Math.floor(time / periodSec)) for the bar using these levels. */
  hourBucket: number;
  /** Source completed period bucket (hourBucket - 1) used to calculate P/R1/R2/S1/S2. */
  sourceHourBucket: number;
  p: number;
  r1: number;
  r2: number;
  s1: number;
  s2: number;
}

export type PeriodPivots = HourlyPivots;

export interface TradingCostSpec {
  /** Instrument price move equal to 1 pip (e.g. 0.10 for XAUUSDm, 0.0001 for EURUSDm). */
  pipSize: number;
  /** Number of price decimals (e.g. 2 for XAUUSDm, 5 for EURUSDm). */
  decimals: number;
  /** Contract size per 1.00 lot (e.g. 100 for XAUUSDm, 100000 for EURUSDm). */
  contractSize: number;
  /** Typical bid/ask spread in pips. */
  spreadPips: number;
  /** Adverse execution slippage per side (entry and exit) in pips. */
  slippagePipsPerSide: number;
  /** Commission charged in account currency per 1.00 standard lot round-trip. */
  commissionPerLotRoundTrip: number;
  /** Reference lot size used when estimating cost impact on R:R pre-trade. */
  referenceLots: number;
}

export interface IndicatorSnapshot {
  fastEma: number;
  slowEma: number;
  smaTrend: number;
  smaSlope: number;
  atr: number;
  volumeSma: number;
  volumeRatio: number;
  pivots: HourlyPivots | null;
}

export interface PivotEngulfingSignal {
  barIndex: number;
  time: number;
  timeLabel: string;
  direction: SignalDirection | null;
  status: SignalStatus;
  markerShape: SignalMarkerShape;
  markerColor: SignalMarkerColor;
  executable: boolean;
  reason: string;
  referenceEntryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  riskDistance: number | null;
  rewardDistance: number | null;
  netRewardRisk: number | null;
  indicators: IndicatorSnapshot;
}

export interface SignalSummary {
  totalEvaluatedBars: number;
  acceptedBuy: number;
  acceptedSell: number;
  rejectedTrendHollow: number;
  rejectedVolumeGrey: number;
  rejectedWeakCandle: number;
  rejectedCostOrStructure: number;
  rejectedPermission: number;
  ignoredUnfinishedCandles: number;
}

export interface IndicatorSeriesBundle {
  fastEmaSeries: number[];
  slowEmaSeries: number[];
  smaTrendSeries: number[];
  pivotSeries: Array<HourlyPivots | null>;
}

export interface StrategyEvaluationResult {
  config: PivotEngulfingConfig;
  costSpec: TradingCostSpec;
  signals: PivotEngulfingSignal[];
  executableSignals: PivotEngulfingSignal[];
  summary: SignalSummary;
  series: IndicatorSeriesBundle;
}

export interface EvaluateStrategyOptions {
  symbol?: string;
  trendBars?: StrategyBar[];
}

export interface PivotEngulfingValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  normalized: PivotEngulfingConfig;
}

export const VALID_STRATEGY_TIMEFRAMES: readonly StrategyTimeframe[] = [
  'M1',
  'M5',
  'M15',
  'M30',
  'H1',
  'H4',
  'D1',
];

export const VALID_PIVOT_TIMEFRAMES: readonly PivotTimeframe[] = ['M15', 'M30', 'H1', 'H4', 'D1'];

export const VALID_STOP_LOSS_METHODS: readonly StopLossMethod[] = [
  'ATR_STRUCTURE',
  'ATR_MULTIPLIER',
  'FIXED_PIPS',
  'PIVOT_LEVEL',
];

export const VALID_TAKE_PROFIT_METHODS: readonly TakeProfitMethod[] = [
  'PIVOT_RR',
  'FIXED_RR',
  'FIXED_PIPS',
  'PIVOT_LEVEL',
];

export const TIMEFRAME_SECONDS: Record<StrategyTimeframe, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
  D1: 86400,
};

export function timeframeToSeconds(tf: StrategyTimeframe): number {
  return TIMEFRAME_SECONDS[tf] ?? 900;
}

export const DEFAULT_PIVOT_ENGULFING_CONFIG: PivotEngulfingConfig = {
  entryTimeframe: 'M15',
  trendTimeframe: 'M15',
  pivotTimeframe: 'H1',
  fastEmaPeriod: 9,
  slowEmaPeriod: 21,
  smaTrendPeriod: 50,
  smaSlopeLookback: 5,
  atrPeriod: 14,
  enableVolumeConfirmation: true,
  volumeSmaPeriod: 20,
  minVolumeRatio: 1.05,
  requireEngulfingConfirmation: true,
  minEmaSeparationAtr: 0.05,
  minSmaSlopeAtr: 0.01,
  minCandleRangeAtr: 0.45,
  minBodyToRangeRatio: 0.4,
  minEngulfBodyRatio: 1.0,
  stopLossMethod: 'ATR_STRUCTURE',
  fixedStopLossPips: 25,
  slAtrBuffer: 0.25,
  slAtrMultiplier: 1.5,
  minSlAtr: 1.0,
  takeProfitMethod: 'PIVOT_RR',
  fixedTakeProfitPips: 50,
  rewardRiskRatio: 2.0,
  minNetRewardRisk: 1.25,
  riskPerTradePct: 1.0,
  tradingSymbols: [...DEFAULT_APPROVED_BROKER_SYMBOLS],
  allowBuy: true,
  allowSell: true,
  assumeLatestCandleForming: true,
};

export const DEFAULT_XAUUSD_COST_SPEC: TradingCostSpec = {
  pipSize: 0.1,
  decimals: 2,
  contractSize: 100,
  spreadPips: 2.0,
  slippagePipsPerSide: 0.3,
  commissionPerLotRoundTrip: 7.0,
  referenceLots: 0.1,
};

export const DEFAULT_EURUSD_COST_SPEC: TradingCostSpec = {
  pipSize: 0.0001,
  decimals: 5,
  contractSize: 100000,
  spreadPips: 1.2,
  slippagePipsPerSide: 0.2,
  commissionPerLotRoundTrip: 7.0,
  referenceLots: 0.1,
};

export const DEFAULT_USDJPY_COST_SPEC: TradingCostSpec = {
  pipSize: 0.01,
  decimals: 3,
  contractSize: 100000,
  spreadPips: 1.0,
  slippagePipsPerSide: 0.2,
  commissionPerLotRoundTrip: 7.0,
  referenceLots: 0.1,
};

export const DEFAULT_BTCUSD_COST_SPEC: TradingCostSpec = {
  pipSize: 1.0,
  decimals: 2,
  contractSize: 1,
  spreadPips: 18.0,
  slippagePipsPerSide: 1.5,
  commissionPerLotRoundTrip: 7.0,
  referenceLots: 0.01,
};

export const DEFAULT_ETHUSD_COST_SPEC: TradingCostSpec = {
  pipSize: 1.0,
  decimals: 2,
  contractSize: 1,
  spreadPips: 2.0,
  slippagePipsPerSide: 0.3,
  commissionPerLotRoundTrip: 7.0,
  referenceLots: 0.01,
};

export function resolveDefaultCostSpec(symbol?: string): TradingCostSpec {
  const base = symbol ? resolveApprovedInstrumentBase(symbol) : null;
  if (base === 'BTCUSD') return { ...DEFAULT_BTCUSD_COST_SPEC };
  if (base === 'ETHUSD') return { ...DEFAULT_ETHUSD_COST_SPEC };
  if (base === 'USDJPY') return { ...DEFAULT_USDJPY_COST_SPEC };
  if (base === 'EURUSD' || base === 'GBPUSD' || base === 'AUDUSD' || base === 'USDCAD') {
    return { ...DEFAULT_EURUSD_COST_SPEC };
  }
  return { ...DEFAULT_XAUUSD_COST_SPEC };
}

export function validatePivotEngulfingConfig(raw: unknown): PivotEngulfingValidationResult {
  const defaults = DEFAULT_PIVOT_ENGULFING_CONFIG;
  const errors: Record<string, string> = {};
  const obj =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const pickTf = (
    val: unknown,
    allowed: readonly StrategyTimeframe[],
    fallback: StrategyTimeframe,
    field: string
  ): StrategyTimeframe => {
    if (val === undefined) return fallback;
    if (typeof val === 'string' && (allowed as readonly string[]).includes(val)) {
      return val as StrategyTimeframe;
    }
    errors[field] = `Unsupported timeframe (${String(val)})`;
    return fallback;
  };

  const pickPivotTf = (val: unknown, fallback: PivotTimeframe): PivotTimeframe => {
    if (val === undefined) return fallback;
    if (typeof val === 'string' && (VALID_PIVOT_TIMEFRAMES as readonly string[]).includes(val)) {
      return val as PivotTimeframe;
    }
    errors.pivotTimeframe = `Unsupported pivot timeframe (${String(val)})`;
    return fallback;
  };

  const pickInt = (
    val: unknown,
    min: number,
    max: number,
    fallback: number,
    field: string,
    label: string
  ): number => {
    if (val === undefined) return fallback;
    if (typeof val === 'number' && Number.isFinite(val) && Number.isInteger(val) && val >= min && val <= max) {
      return val;
    }
    errors[field] = `${label} must be an integer between ${min} and ${max}`;
    return fallback;
  };

  const pickFloat = (
    val: unknown,
    min: number,
    max: number,
    fallback: number,
    field: string,
    label: string
  ): number => {
    if (val === undefined) return fallback;
    if (typeof val === 'number' && Number.isFinite(val) && val >= min && val <= max) {
      return Number(val.toFixed(4));
    }
    errors[field] = `${label} must be between ${min} and ${max}`;
    return fallback;
  };

  const entryTimeframe = pickTf(
    obj.entryTimeframe,
    VALID_STRATEGY_TIMEFRAMES,
    defaults.entryTimeframe,
    'entryTimeframe'
  );
  const trendTimeframe = pickTf(
    obj.trendTimeframe,
    VALID_STRATEGY_TIMEFRAMES,
    defaults.trendTimeframe,
    'trendTimeframe'
  );
  const pivotTimeframe = pickPivotTf(obj.pivotTimeframe, defaults.pivotTimeframe);

  const fastEmaPeriod = pickInt(
    obj.fastEmaPeriod,
    2,
    200,
    defaults.fastEmaPeriod,
    'fastEmaPeriod',
    'EMA Fast Period'
  );
  const slowEmaPeriod = pickInt(
    obj.slowEmaPeriod,
    3,
    400,
    defaults.slowEmaPeriod,
    'slowEmaPeriod',
    'EMA Slow Period'
  );
  if (slowEmaPeriod <= fastEmaPeriod && !errors.slowEmaPeriod) {
    errors.slowEmaPeriod = 'EMA Slow Period must be greater than EMA Fast Period';
  }

  const smaTrendPeriod = pickInt(
    obj.smaTrendPeriod,
    5,
    400,
    defaults.smaTrendPeriod,
    'smaTrendPeriod',
    'SMA Trend Period'
  );
  const smaSlopeLookback = pickInt(
    obj.smaSlopeLookback,
    1,
    50,
    defaults.smaSlopeLookback,
    'smaSlopeLookback',
    'SMA Slope Lookback'
  );
  const atrPeriod = pickInt(obj.atrPeriod, 3, 100, defaults.atrPeriod, 'atrPeriod', 'ATR Period');
  const volumeSmaPeriod = pickInt(
    obj.volumeSmaPeriod,
    3,
    200,
    defaults.volumeSmaPeriod,
    'volumeSmaPeriod',
    'Volume SMA Period'
  );

  const minVolumeRatio = pickFloat(
    obj.minVolumeRatio,
    0.1,
    10,
    defaults.minVolumeRatio,
    'minVolumeRatio',
    'Minimum Volume Ratio'
  );
  const minEmaSeparationAtr = pickFloat(
    obj.minEmaSeparationAtr,
    0,
    5,
    defaults.minEmaSeparationAtr,
    'minEmaSeparationAtr',
    'Minimum EMA Separation (ATR)'
  );
  const minSmaSlopeAtr = pickFloat(
    obj.minSmaSlopeAtr,
    0,
    5,
    defaults.minSmaSlopeAtr,
    'minSmaSlopeAtr',
    'Minimum SMA Slope (ATR)'
  );
  const minCandleRangeAtr = pickFloat(
    obj.minCandleRangeAtr,
    0.1,
    5,
    defaults.minCandleRangeAtr,
    'minCandleRangeAtr',
    'Minimum Candle Range (ATR)'
  );
  const minBodyToRangeRatio = pickFloat(
    obj.minBodyToRangeRatio,
    0.1,
    0.95,
    defaults.minBodyToRangeRatio,
    'minBodyToRangeRatio',
    'Minimum Body/Range Ratio'
  );
  const minEngulfBodyRatio = pickFloat(
    obj.minEngulfBodyRatio,
    0.5,
    5,
    defaults.minEngulfBodyRatio,
    'minEngulfBodyRatio',
    'Minimum Engulfing Body Ratio'
  );

  let stopLossMethod = defaults.stopLossMethod;
  if (obj.stopLossMethod !== undefined) {
    if (
      typeof obj.stopLossMethod === 'string' &&
      (VALID_STOP_LOSS_METHODS as readonly string[]).includes(obj.stopLossMethod)
    ) {
      stopLossMethod = obj.stopLossMethod as StopLossMethod;
    } else {
      errors.stopLossMethod = 'Invalid Stop-Loss method';
    }
  }
  const fixedStopLossPips = pickFloat(
    obj.fixedStopLossPips,
    1,
    5000,
    defaults.fixedStopLossPips,
    'fixedStopLossPips',
    'Fixed Stop-Loss (pips)'
  );
  const slAtrBuffer = pickFloat(
    obj.slAtrBuffer,
    0,
    5,
    defaults.slAtrBuffer,
    'slAtrBuffer',
    'Stop-Loss ATR Buffer'
  );
  const slAtrMultiplier = pickFloat(
    obj.slAtrMultiplier,
    0.3,
    10,
    defaults.slAtrMultiplier,
    'slAtrMultiplier',
    'Stop-Loss ATR Multiplier'
  );
  const minSlAtr = pickFloat(obj.minSlAtr, 0.2, 10, defaults.minSlAtr, 'minSlAtr', 'Minimum SL (ATR)');

  let takeProfitMethod = defaults.takeProfitMethod;
  if (obj.takeProfitMethod !== undefined) {
    if (
      typeof obj.takeProfitMethod === 'string' &&
      (VALID_TAKE_PROFIT_METHODS as readonly string[]).includes(obj.takeProfitMethod)
    ) {
      takeProfitMethod = obj.takeProfitMethod as TakeProfitMethod;
    } else {
      errors.takeProfitMethod = 'Invalid Take-Profit method';
    }
  }
  const fixedTakeProfitPips = pickFloat(
    obj.fixedTakeProfitPips,
    1,
    10000,
    defaults.fixedTakeProfitPips,
    'fixedTakeProfitPips',
    'Fixed Take-Profit (pips)'
  );
  const rewardRiskRatio = pickFloat(
    obj.rewardRiskRatio,
    0.5,
    10,
    defaults.rewardRiskRatio,
    'rewardRiskRatio',
    'Reward:Risk Ratio'
  );
  const minNetRewardRisk = pickFloat(
    obj.minNetRewardRisk,
    0.5,
    8,
    defaults.minNetRewardRisk,
    'minNetRewardRisk',
    'Minimum Net Reward:Risk'
  );
  const riskPerTradePct = pickFloat(
    obj.riskPerTradePct,
    0.1,
    10,
    defaults.riskPerTradePct,
    'riskPerTradePct',
    'Risk Percentage'
  );

  let tradingSymbols = [...defaults.tradingSymbols];
  if (obj.tradingSymbols !== undefined) {
    if (Array.isArray(obj.tradingSymbols)) {
      const cleaned = normalizeApprovedSymbolList(
        obj.tradingSymbols
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0 && s.trim().length <= 32)
          .map((s) => s.trim())
      );
      if (cleaned.length === 0) {
        errors.tradingSymbols =
          'Select at least one approved trading symbol (EURUSD, USDJPY, GBPUSD, AUDUSD, USDCAD, XAUUSD, BTCUSD, ETHUSD)';
        tradingSymbols = [];
      } else {
        tradingSymbols = cleaned;
      }
    } else {
      errors.tradingSymbols = 'Trading symbols must be a list of symbol names';
    }
  }

  const enableVolumeConfirmation =
    typeof obj.enableVolumeConfirmation === 'boolean'
      ? obj.enableVolumeConfirmation
      : defaults.enableVolumeConfirmation;
  const requireEngulfingConfirmation =
    typeof obj.requireEngulfingConfirmation === 'boolean'
      ? obj.requireEngulfingConfirmation
      : defaults.requireEngulfingConfirmation;
  const allowBuy = typeof obj.allowBuy === 'boolean' ? obj.allowBuy : defaults.allowBuy;
  const allowSell = typeof obj.allowSell === 'boolean' ? obj.allowSell : defaults.allowSell;
  const assumeLatestCandleForming =
    typeof obj.assumeLatestCandleForming === 'boolean'
      ? obj.assumeLatestCandleForming
      : defaults.assumeLatestCandleForming;

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      entryTimeframe,
      trendTimeframe,
      pivotTimeframe,
      fastEmaPeriod,
      slowEmaPeriod,
      smaTrendPeriod,
      smaSlopeLookback,
      atrPeriod,
      enableVolumeConfirmation,
      volumeSmaPeriod,
      minVolumeRatio,
      requireEngulfingConfirmation,
      minEmaSeparationAtr,
      minSmaSlopeAtr,
      minCandleRangeAtr,
      minBodyToRangeRatio,
      minEngulfBodyRatio,
      stopLossMethod,
      fixedStopLossPips,
      slAtrBuffer,
      slAtrMultiplier,
      minSlAtr,
      takeProfitMethod,
      fixedTakeProfitPips,
      rewardRiskRatio,
      minNetRewardRisk,
      riskPerTradePct,
      tradingSymbols,
      allowBuy,
      allowSell,
      assumeLatestCandleForming,
    },
  };
}

function roundPrice(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

function formatIsoTime(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

/** Standard Exponential Moving Average series seeded with SMA over initial period. */
export function calculateEmaSeries(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period <= 0 || values.length < period) {
    return out;
  }
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let ema = sum / period;
  out[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/** Simple Moving Average series. */
export function calculateSmaSeries(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (period <= 0 || values.length < period) {
    return out;
  }
  let windowSum = 0;
  for (let i = 0; i < values.length; i++) {
    windowSum += values[i];
    if (i >= period) {
      windowSum -= values[i - period];
    }
    if (i >= period - 1) {
      out[i] = windowSum / period;
    }
  }
  return out;
}

/** Wilder-smoothed Average True Range series. */
export function calculateAtrSeries(bars: StrategyBar[], period: number): number[] {
  const out = new Array<number>(bars.length).fill(NaN);
  if (period <= 0 || bars.length <= period) {
    return out;
  }
  const trueRanges = new Array<number>(bars.length).fill(0);
  trueRanges[0] = bars[0].high - bars[0].low;
  for (let i = 1; i < bars.length; i++) {
    const highLow = bars[i].high - bars[i].low;
    const highPrevClose = Math.abs(bars[i].high - bars[i - 1].close);
    const lowPrevClose = Math.abs(bars[i].low - bars[i - 1].close);
    trueRanges[i] = Math.max(highLow, highPrevClose, lowPrevClose);
  }
  let trSum = 0;
  for (let i = 1; i <= period; i++) {
    trSum += trueRanges[i];
  }
  let atr = trSum / period;
  out[period] = atr;
  for (let i = period + 1; i < bars.length; i++) {
    atr = (atr * (period - 1) + trueRanges[i]) / period;
    out[i] = atr;
  }
  return out;
}

/**
 * Computes causal Floor Pivot Levels (P, R1, R2, S1, S2) for each bar using ONLY
 * the most recent completed period strictly before the bar's current bucket on `pivotTimeframe`.
 */
export function calculateCausalPivots(
  bars: StrategyBar[],
  pivotTimeframe: PivotTimeframe,
  decimals: number
): Array<HourlyPivots | null> {
  const out = new Array<HourlyPivots | null>(bars.length).fill(null);
  if (bars.length === 0) {
    return out;
  }

  const bucketSeconds = timeframeToSeconds(pivotTimeframe);
  let activeBucket = Math.floor(bars[0].time / bucketSeconds);
  let activeHigh = bars[0].high;
  let activeLow = bars[0].low;
  let activeClose = bars[0].close;

  let lastCompletedPivots: Omit<HourlyPivots, 'hourBucket'> | null = null;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const bucket = Math.floor(bar.time / bucketSeconds);

    if (bucket > activeBucket) {
      const range = activeHigh - activeLow;
      const p = (activeHigh + activeLow + activeClose) / 3;
      const r1 = 2 * p - activeLow;
      const s1 = 2 * p - activeHigh;
      const r2 = p + range;
      const s2 = p - range;

      lastCompletedPivots = {
        sourceHourBucket: activeBucket,
        p: roundPrice(p, decimals),
        r1: roundPrice(r1, decimals),
        r2: roundPrice(r2, decimals),
        s1: roundPrice(s1, decimals),
        s2: roundPrice(s2, decimals),
      };

      activeBucket = bucket;
      activeHigh = bar.high;
      activeLow = bar.low;
      activeClose = bar.close;
    } else {
      activeHigh = Math.max(activeHigh, bar.high);
      activeLow = Math.min(activeLow, bar.low);
      activeClose = bar.close;
    }

    if (lastCompletedPivots) {
      out[i] = {
        hourBucket: bucket,
        ...lastCompletedPivots,
      };
    }
  }

  return out;
}

/** Backward-compatible H1 wrapper around causal period pivots. */
export function calculateCausalHourlyPivots(
  bars: StrategyBar[],
  decimals: number
): Array<HourlyPivots | null> {
  return calculateCausalPivots(bars, 'H1', decimals);
}

/** Resamples closed entry bars causally into completed higher-timeframe buckets. */
function resampleCausalBars(bars: StrategyBar[], targetSeconds: number): StrategyBar[] {
  const buckets: StrategyBar[] = [];
  let activeBucketIdx: number | null = null;
  let cur: StrategyBar | null = null;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (b.isClosed === false) continue;
    const bucketIdx = Math.floor(b.time / targetSeconds);
    if (activeBucketIdx === null || bucketIdx > activeBucketIdx) {
      if (cur) {
        buckets.push({ ...cur, isClosed: true });
      }
      activeBucketIdx = bucketIdx;
      cur = {
        time: bucketIdx * targetSeconds,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
        isClosed: true,
      };
    } else if (cur) {
      cur.high = Math.max(cur.high, b.high);
      cur.low = Math.min(cur.low, b.low);
      cur.close = b.close;
      cur.volume += b.volume;
    }
  }
  return buckets;
}

interface AlignedTrendState {
  fastEmaSeries: number[];
  slowEmaSeries: number[];
  smaTrendSeries: number[];
  smaSlopeSeries: number[];
  readySeries: boolean[];
}

function resolveAlignedTrendState(
  entryBars: StrategyBar[],
  config: PivotEngulfingConfig,
  explicitTrendBars?: StrategyBar[]
): AlignedTrendState {
  const n = entryBars.length;
  const entrySec = timeframeToSeconds(config.entryTimeframe);
  const trendSec = timeframeToSeconds(config.trendTimeframe);

  // Same timeframe (or finer trend timeframe requested without separate series): compute directly on entry bars
  if (trendSec <= entrySec && (!explicitTrendBars || explicitTrendBars.length === 0)) {
    const closes = entryBars.map((b) => b.close);
    const fast = calculateEmaSeries(closes, config.fastEmaPeriod);
    const slow = calculateEmaSeries(closes, config.slowEmaPeriod);
    const sma = calculateSmaSeries(closes, config.smaTrendPeriod);
    const slope = new Array<number>(n).fill(NaN);
    const ready = new Array<boolean>(n).fill(false);
    const warmup = Math.max(
      config.fastEmaPeriod,
      config.slowEmaPeriod,
      config.smaTrendPeriod + config.smaSlopeLookback
    );
    for (let i = 0; i < n; i++) {
      const prevSma = i >= config.smaSlopeLookback ? sma[i - config.smaSlopeLookback] : NaN;
      slope[i] = Number.isFinite(sma[i]) && Number.isFinite(prevSma) ? sma[i] - prevSma : NaN;
      ready[i] =
        i >= warmup &&
        Number.isFinite(fast[i]) &&
        Number.isFinite(slow[i]) &&
        Number.isFinite(sma[i]) &&
        Number.isFinite(slope[i]);
    }
    return { fastEmaSeries: fast, slowEmaSeries: slow, smaTrendSeries: sma, smaSlopeSeries: slope, readySeries: ready };
  }

  const trendBarsSource =
    explicitTrendBars && explicitTrendBars.length > 0
      ? explicitTrendBars.filter((b) => b.isClosed !== false)
      : resampleCausalBars(entryBars, trendSec);

  const trendCloses = trendBarsSource.map((b) => b.close);
  const trendFast = calculateEmaSeries(trendCloses, config.fastEmaPeriod);
  const trendSlow = calculateEmaSeries(trendCloses, config.slowEmaPeriod);
  const trendSma = calculateSmaSeries(trendCloses, config.smaTrendPeriod);

  const fastOut = new Array<number>(n).fill(NaN);
  const slowOut = new Array<number>(n).fill(NaN);
  const smaOut = new Array<number>(n).fill(NaN);
  const slopeOut = new Array<number>(n).fill(NaN);
  const readyOut = new Array<boolean>(n).fill(false);

  const trendWarmup = Math.max(
    config.fastEmaPeriod - 1,
    config.slowEmaPeriod - 1,
    config.smaTrendPeriod - 1 + config.smaSlopeLookback
  );

  let ptr = -1;
  for (let i = 0; i < n; i++) {
    const currBarCloseTime = entryBars[i].time + entrySec;
    while (ptr + 1 < trendBarsSource.length && trendBarsSource[ptr + 1].time + trendSec <= currBarCloseTime) {
      ptr += 1;
    }
    if (ptr >= 0) {
      fastOut[i] = trendFast[ptr];
      slowOut[i] = trendSlow[ptr];
      smaOut[i] = trendSma[ptr];
      const prevSma = ptr >= config.smaSlopeLookback ? trendSma[ptr - config.smaSlopeLookback] : NaN;
      slopeOut[i] =
        Number.isFinite(smaOut[i]) && Number.isFinite(prevSma) ? smaOut[i] - prevSma : NaN;
      readyOut[i] =
        ptr >= trendWarmup &&
        Number.isFinite(fastOut[i]) &&
        Number.isFinite(slowOut[i]) &&
        Number.isFinite(smaOut[i]) &&
        Number.isFinite(slopeOut[i]);
    }
  }

  return {
    fastEmaSeries: fastOut,
    slowEmaSeries: slowOut,
    smaTrendSeries: smaOut,
    smaSlopeSeries: slopeOut,
    readySeries: readyOut,
  };
}

interface CandleSetupCheck {
  direction: SignalDirection;
  currBody: number;
  prevBody: number;
  currRange: number;
  bodyToRange: number;
  bodyEngulfRatio: number;
}

function detectCandidateCandleSetup(
  prev: StrategyBar,
  curr: StrategyBar,
  requireEngulfingConfirmation: boolean
): CandleSetupCheck | null {
  const prevDiff = prev.close - prev.open;
  const currDiff = curr.close - curr.open;
  const prevBody = Math.abs(prevDiff);
  const currBody = Math.abs(currDiff);
  const currRange = curr.high - curr.low;

  if (currBody <= 0 || currRange <= 0) {
    return null;
  }

  // Allow tiny broker quote open-tick tolerance (up to 1.5% of prior body) while preserving true engulfing structure
  const tol = Math.max(currRange * 1e-6, Math.min(prevBody * 0.015, currRange * 0.015));

  if (requireEngulfingConfirmation) {
    if (prevBody <= 0) return null;

    const isBullishEngulfing =
      prevDiff < 0 &&
      currDiff > 0 &&
      curr.open <= prev.close + tol &&
      curr.close >= prev.open - tol;

    if (isBullishEngulfing) {
      return {
        direction: 'BUY',
        currBody,
        prevBody,
        currRange,
        bodyToRange: currBody / currRange,
        bodyEngulfRatio: currBody / prevBody,
      };
    }

    const isBearishEngulfing =
      prevDiff > 0 &&
      currDiff < 0 &&
      curr.open >= prev.close - tol &&
      curr.close <= prev.open + tol;

    if (isBearishEngulfing) {
      return {
        direction: 'SELL',
        currBody,
        prevBody,
        currRange,
        bodyToRange: currBody / currRange,
        bodyEngulfRatio: currBody / prevBody,
      };
    }
    return null;
  }

  // Non-engulfing directional expansion confirmation mode
  if (currDiff > 0 && curr.close > prev.high) {
    return {
      direction: 'BUY',
      currBody,
      prevBody: Math.max(prevBody, currRange * 0.25),
      currRange,
      bodyToRange: currBody / currRange,
      bodyEngulfRatio: prevBody > 0 ? currBody / prevBody : 1.5,
    };
  }
  if (currDiff < 0 && curr.close < prev.low) {
    return {
      direction: 'SELL',
      currBody,
      prevBody: Math.max(prevBody, currRange * 0.25),
      currRange,
      bodyToRange: currBody / currRange,
      bodyEngulfRatio: prevBody > 0 ? currBody / prevBody : 1.5,
    };
  }
  return null;
}

export function estimateTotalCostPriceUnits(
  costSpec: TradingCostSpec,
  symbol?: string,
  referencePrice?: number
): number {
  const spreadPrice = costSpec.spreadPips * costSpec.pipSize;
  const slippageRoundTripPrice = 2 * costSpec.slippagePipsPerSide * costSpec.pipSize;
  const base = symbol ? resolveApprovedInstrumentBase(symbol) : null;
  const isUsdBase = (base === 'USDJPY' || base === 'USDCAD') && typeof referencePrice === 'number' && referencePrice > 0;
  const commissionPriceEq =
    costSpec.contractSize > 0
      ? isUsdBase
        ? (costSpec.commissionPerLotRoundTrip * referencePrice) / costSpec.contractSize
        : costSpec.commissionPerLotRoundTrip / costSpec.contractSize
      : 0;
  return spreadPrice + slippageRoundTripPrice + commissionPriceEq;
}

export function computeStopAndTarget(
  direction: SignalDirection,
  prev: StrategyBar,
  curr: StrategyBar,
  atr: number,
  pivots: HourlyPivots,
  config: Pick<
    PivotEngulfingConfig,
    | 'stopLossMethod'
    | 'fixedStopLossPips'
    | 'slAtrBuffer'
    | 'slAtrMultiplier'
    | 'minSlAtr'
    | 'takeProfitMethod'
    | 'fixedTakeProfitPips'
    | 'rewardRiskRatio'
  >,
  costSpec: TradingCostSpec
): { stopLoss: number; takeProfit: number; riskDistance: number; rewardDistance: number } {
  const entry = curr.close;
  const decimals = costSpec.decimals;
  const minRisk = Math.max(costSpec.pipSize, config.minSlAtr * atr);
  const buffer = config.slAtrBuffer * atr;

  let rawRiskDistance = minRisk;
  if (config.stopLossMethod === 'FIXED_PIPS') {
    rawRiskDistance = Math.max(costSpec.pipSize, config.fixedStopLossPips * costSpec.pipSize);
  } else if (config.stopLossMethod === 'ATR_MULTIPLIER') {
    rawRiskDistance = Math.max(minRisk, config.slAtrMultiplier * atr);
  } else if (config.stopLossMethod === 'PIVOT_LEVEL') {
    if (direction === 'BUY') {
      const belowPivots = [pivots.p, pivots.s1, pivots.s2]
        .filter((lvl) => lvl < entry)
        .sort((a, b) => b - a);
      const pivotStop = belowPivots.length > 0 ? belowPivots[0] - buffer : entry - minRisk;
      rawRiskDistance = Math.max(entry - pivotStop, minRisk);
    } else {
      const abovePivots = [pivots.p, pivots.r1, pivots.r2]
        .filter((lvl) => lvl > entry)
        .sort((a, b) => a - b);
      const pivotStop = abovePivots.length > 0 ? abovePivots[0] + buffer : entry + minRisk;
      rawRiskDistance = Math.max(pivotStop - entry, minRisk);
    }
  } else {
    // ATR_STRUCTURE (default)
    if (direction === 'BUY') {
      const structuralLow = Math.min(curr.low, prev.low);
      const rawSl = structuralLow - buffer;
      rawRiskDistance = Math.max(entry - rawSl, minRisk);
    } else {
      const structuralHigh = Math.max(curr.high, prev.high);
      const rawSl = structuralHigh + buffer;
      rawRiskDistance = Math.max(rawSl - entry, minRisk);
    }
  }

  const stopLoss = roundPrice(
    direction === 'BUY' ? entry - rawRiskDistance : entry + rawRiskDistance,
    decimals
  );
  const riskDistance = Math.max(costSpec.pipSize, Math.abs(entry - stopLoss));

  let takeProfit: number;
  if (config.takeProfitMethod === 'FIXED_PIPS') {
    const tpDist = Math.max(costSpec.pipSize, config.fixedTakeProfitPips * costSpec.pipSize);
    takeProfit = roundPrice(direction === 'BUY' ? entry + tpDist : entry - tpDist, decimals);
  } else if (config.takeProfitMethod === 'FIXED_RR') {
    const tpDist = riskDistance * config.rewardRiskRatio;
    takeProfit = roundPrice(direction === 'BUY' ? entry + tpDist : entry - tpDist, decimals);
  } else if (config.takeProfitMethod === 'PIVOT_LEVEL') {
    if (direction === 'BUY') {
      const targets = [pivots.p, pivots.r1, pivots.r2]
        .filter((lvl) => lvl >= entry + riskDistance * 1.2)
        .sort((a, b) => a - b);
      takeProfit = roundPrice(
        targets.length > 0 ? targets[0] : entry + riskDistance * config.rewardRiskRatio,
        decimals
      );
    } else {
      const targets = [pivots.p, pivots.s1, pivots.s2]
        .filter((lvl) => lvl <= entry - riskDistance * 1.2)
        .sort((a, b) => b - a);
      takeProfit = roundPrice(
        targets.length > 0 ? targets[0] : entry - riskDistance * config.rewardRiskRatio,
        decimals
      );
    }
  } else {
    // PIVOT_RR (default)
    const baseTp =
      direction === 'BUY'
        ? entry + riskDistance * config.rewardRiskRatio
        : entry - riskDistance * config.rewardRiskRatio;
    if (direction === 'BUY') {
      const minPivotSnap = entry + riskDistance * Math.max(1.2, config.rewardRiskRatio * 0.8);
      const maxPivotSnap = entry + riskDistance * Math.max(config.rewardRiskRatio * 1.3, 2.6);
      const candidatePivots = [pivots.p, pivots.r1, pivots.r2].filter(
        (lvl) => lvl >= minPivotSnap && lvl <= maxPivotSnap
      );
      const snappedTp = candidatePivots.length > 0 ? candidatePivots[0] - 0.05 * atr : baseTp;
      takeProfit = roundPrice(Math.max(snappedTp, minPivotSnap), decimals);
    } else {
      const maxPivotSnap = entry - riskDistance * Math.max(1.2, config.rewardRiskRatio * 0.8);
      const minPivotSnap = entry - riskDistance * Math.max(config.rewardRiskRatio * 1.3, 2.6);
      const candidatePivots = [pivots.p, pivots.s1, pivots.s2]
        .filter((lvl) => lvl <= maxPivotSnap && lvl >= minPivotSnap)
        .sort((a, b) => b - a);
      const snappedTp = candidatePivots.length > 0 ? candidatePivots[0] + 0.05 * atr : baseTp;
      takeProfit = roundPrice(Math.min(snappedTp, maxPivotSnap), decimals);
    }
  }

  return {
    stopLoss,
    takeProfit,
    riskDistance,
    rewardDistance: Math.abs(takeProfit - entry),
  };
}

/**
 * Evaluates closed historical/intraday bars with the isolated, fully configurable Pivot Engulfing strategy.
 */
export function evaluatePivotEngulfingStrategy(
  bars: StrategyBar[],
  configOverrides: Partial<PivotEngulfingConfig> = {},
  costOverrides: Partial<TradingCostSpec> = {},
  options: EvaluateStrategyOptions = {}
): StrategyEvaluationResult {
  const { normalized: config } = validatePivotEngulfingConfig({
    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
    ...configOverrides,
  });
  const costSpec: TradingCostSpec = {
    ...resolveDefaultCostSpec(options.symbol),
    ...costOverrides,
  };

  const volumes = bars.map((b) => b.volume);
  const trendState = resolveAlignedTrendState(bars, config, options.trendBars);
  const atrSeries = calculateAtrSeries(bars, config.atrPeriod);
  const volumeSmaSeries = calculateSmaSeries(volumes, config.volumeSmaPeriod);
  const pivotSeries = calculateCausalPivots(bars, config.pivotTimeframe, costSpec.decimals);

  const entryWarmup = Math.max(config.atrPeriod + 1, config.volumeSmaPeriod);

  const signals: PivotEngulfingSignal[] = [];
  const summary: SignalSummary = {
    totalEvaluatedBars: bars.length,
    acceptedBuy: 0,
    acceptedSell: 0,
    rejectedTrendHollow: 0,
    rejectedVolumeGrey: 0,
    rejectedWeakCandle: 0,
    rejectedCostOrStructure: 0,
    rejectedPermission: 0,
    ignoredUnfinishedCandles: 0,
  };

  const symbolPermittedUniverse = !options.symbol || isApprovedInstrumentSymbol(options.symbol);
  const symbolAllowed =
    !options.symbol ||
    (symbolPermittedUniverse &&
      (config.tradingSymbols.length === 0 ||
        config.tradingSymbols.some((s) => symbolsMatchCanonical(s, options.symbol!))));

  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1];
    const curr = bars[i];
    const timeLabel = curr.timeLabel || formatIsoTime(curr.time);

    const fastEma = trendState.fastEmaSeries[i];
    const slowEma = trendState.slowEmaSeries[i];
    const smaTrend = trendState.smaTrendSeries[i];
    const smaSlope = trendState.smaSlopeSeries[i];
    const atr = atrSeries[i];
    const volumeSma = volumeSmaSeries[i];
    const volumeRatio =
      Number.isFinite(volumeSma) && volumeSma > 0 ? curr.volume / volumeSma : 0;
    const pivots = pivotSeries[i];

    const indicators: IndicatorSnapshot = {
      fastEma,
      slowEma,
      smaTrend,
      smaSlope,
      atr,
      volumeSma,
      volumeRatio,
      pivots,
    };

    const isLatestAssumedForming =
      config.assumeLatestCandleForming && i === bars.length - 1 && curr.isClosed !== true;
    const isUnfinished = curr.isClosed === false || isLatestAssumedForming;

    if (isUnfinished) {
      const patternPreview = detectCandidateCandleSetup(
        prev,
        curr,
        config.requireEngulfingConfirmation
      );
      if (patternPreview || curr.isClosed === false) {
        summary.ignoredUnfinishedCandles += 1;
        signals.push({
          barIndex: i,
          time: curr.time,
          timeLabel,
          direction: patternPreview ? patternPreview.direction : null,
          status: 'UNFINISHED_CANDLE_IGNORED',
          markerShape: 'NONE',
          markerColor: 'NONE',
          executable: false,
          reason:
            'Rejected (Unfinished Candle): candle is not closed; closed-candle confirmation is strictly required before signal execution.',
          referenceEntryPrice: null,
          stopLoss: null,
          takeProfit: null,
          riskDistance: null,
          rewardDistance: null,
          netRewardRisk: null,
          indicators,
        });
      }
      continue;
    }

    if (
      i < entryWarmup ||
      !trendState.readySeries[i] ||
      !Number.isFinite(atr) ||
      atr <= 0 ||
      !pivots
    ) {
      continue;
    }

    const setup = detectCandidateCandleSetup(prev, curr, config.requireEngulfingConfirmation);
    if (!setup) {
      continue;
    }

    // Step 1: Reject weak / tiny-body / dead-chop patterns before classification
    const rangeAtrRatio = setup.currRange / atr;
    if (
      rangeAtrRatio < config.minCandleRangeAtr ||
      setup.bodyToRange < config.minBodyToRangeRatio ||
      (config.requireEngulfingConfirmation && setup.bodyEngulfRatio < config.minEngulfBodyRatio)
    ) {
      summary.rejectedWeakCandle += 1;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: setup.direction,
        status: 'REJECTED_WEAK_CANDLE',
        markerShape: 'NONE',
        markerColor: 'NONE',
        executable: false,
        reason: `Rejected (Weak Signal): range=${rangeAtrRatio.toFixed(2)}x ATR (min ${config.minCandleRangeAtr.toFixed(2)}), body/range=${setup.bodyToRange.toFixed(2)} (min ${config.minBodyToRangeRatio.toFixed(2)}), engulf=${setup.bodyEngulfRatio.toFixed(2)}x.`,
        referenceEntryPrice: null,
        stopLoss: null,
        takeProfit: null,
        riskDistance: null,
        rewardDistance: null,
        netRewardRisk: null,
        indicators,
      });
      continue;
    }

    const { stopLoss, takeProfit, riskDistance, rewardDistance } = computeStopAndTarget(
      setup.direction,
      prev,
      curr,
      atr,
      pivots,
      config,
      costSpec
    );

    // Step 2: Trend-bias, sideways market filter, and pivot bias confirmation -> HOLLOW TRIANGLE on failure
    const emaDiff = fastEma - slowEma;
    const minSep = config.minEmaSeparationAtr * atr;
    const minSlope = config.minSmaSlopeAtr * atr;
    const trendReasons: string[] = [];

    if (setup.direction === 'BUY') {
      if (emaDiff <= 0) {
        trendReasons.push(
          `${config.trendTimeframe} Fast EMA(${config.fastEmaPeriod}) <= Slow EMA(${config.slowEmaPeriod})`
        );
      } else if (emaDiff < minSep) {
        trendReasons.push(
          `Sideways EMA compression (${(emaDiff / atr).toFixed(2)} ATR < ${config.minEmaSeparationAtr.toFixed(2)} ATR)`
        );
      }
      if (curr.close <= smaTrend) {
        trendReasons.push(
          `Close ${curr.close.toFixed(costSpec.decimals)} <= ${config.trendTimeframe} SMA(${config.smaTrendPeriod}) ${smaTrend.toFixed(costSpec.decimals)}`
        );
      }
      if (smaSlope < minSlope) {
        trendReasons.push(
          `SMA slope ${(smaSlope / atr).toFixed(2)} ATR < +${config.minSmaSlopeAtr.toFixed(2)} ATR`
        );
      }
      if (curr.close < pivots.s1) {
        trendReasons.push(
          `Price ${curr.close.toFixed(costSpec.decimals)} below ${config.pivotTimeframe} S1 ${pivots.s1.toFixed(costSpec.decimals)}`
        );
      }
      if (curr.close >= pivots.r2) {
        trendReasons.push(
          `Chasing above ${config.pivotTimeframe} R2 ceiling (${pivots.r2.toFixed(costSpec.decimals)})`
        );
      }
    } else {
      if (emaDiff >= 0) {
        trendReasons.push(
          `${config.trendTimeframe} Fast EMA(${config.fastEmaPeriod}) >= Slow EMA(${config.slowEmaPeriod})`
        );
      } else if (Math.abs(emaDiff) < minSep) {
        trendReasons.push(
          `Sideways EMA compression (${(Math.abs(emaDiff) / atr).toFixed(2)} ATR < ${config.minEmaSeparationAtr.toFixed(2)} ATR)`
        );
      }
      if (curr.close >= smaTrend) {
        trendReasons.push(
          `Close ${curr.close.toFixed(costSpec.decimals)} >= ${config.trendTimeframe} SMA(${config.smaTrendPeriod}) ${smaTrend.toFixed(costSpec.decimals)}`
        );
      }
      if (smaSlope > -minSlope) {
        trendReasons.push(
          `SMA slope ${(smaSlope / atr).toFixed(2)} ATR > -${config.minSmaSlopeAtr.toFixed(2)} ATR`
        );
      }
      if (curr.close > pivots.r1) {
        trendReasons.push(
          `Price ${curr.close.toFixed(costSpec.decimals)} above ${config.pivotTimeframe} R1 ${pivots.r1.toFixed(costSpec.decimals)}`
        );
      }
      if (curr.close <= pivots.s2) {
        trendReasons.push(
          `Selling below ${config.pivotTimeframe} S2 floor (${pivots.s2.toFixed(costSpec.decimals)})`
        );
      }
    }

    if (trendReasons.length > 0) {
      summary.rejectedTrendHollow += 1;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: setup.direction,
        status: 'REJECTED_TREND',
        markerShape: 'HOLLOW_TRIANGLE',
        markerColor: setup.direction === 'BUY' ? 'GREEN' : 'RED',
        executable: false,
        reason: `Rejected (Hollow Triangle - Trend Bias): ${trendReasons.join('; ')}.`,
        referenceEntryPrice: null,
        stopLoss: null,
        takeProfit: null,
        riskDistance: null,
        rewardDistance: null,
        netRewardRisk: null,
        indicators,
      });
      continue;
    }

    // Step 3: Volume confirmation (configurable toggle) -> GREY TRIANGLE on failure
    if (
      config.enableVolumeConfirmation &&
      (!Number.isFinite(volumeSma) || volumeSma <= 0 || curr.volume <= 0 || volumeRatio < config.minVolumeRatio)
    ) {
      summary.rejectedVolumeGrey += 1;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: setup.direction,
        status: 'REJECTED_VOLUME',
        markerShape: 'GREY_TRIANGLE',
        markerColor: 'GREY',
        executable: false,
        reason: `Rejected (Grey Triangle - Volume): volume ${curr.volume.toFixed(0)} is ${volumeRatio.toFixed(2)}x of VolumeSMA(${config.volumeSmaPeriod}) ${Number.isFinite(volumeSma) ? volumeSma.toFixed(1) : 'n/a'} (requires >= ${config.minVolumeRatio.toFixed(2)}x).`,
        referenceEntryPrice: null,
        stopLoss: null,
        takeProfit: null,
        riskDistance: null,
        rewardDistance: null,
        netRewardRisk: null,
        indicators,
      });
      continue;
    }

    // Step 4: Symbol & BUY/SELL permission guardrails
    const dirAllowed = setup.direction === 'BUY' ? config.allowBuy : config.allowSell;
    if (!symbolAllowed || !dirAllowed) {
      summary.rejectedPermission += 1;
      const permReason = !symbolAllowed
        ? `Symbol ${options.symbol} excluded in Pivot Engulfing trading symbols list`
        : `${setup.direction} signals disabled in Pivot Engulfing settings`;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: setup.direction,
        status: 'REJECTED_PERMISSION',
        markerShape: 'NONE',
        markerColor: 'NONE',
        executable: false,
        reason: `Rejected (Permission): ${permReason}.`,
        referenceEntryPrice: null,
        stopLoss: null,
        takeProfit: null,
        riskDistance,
        rewardDistance,
        netRewardRisk: null,
        indicators,
      });
      continue;
    }

    // Step 5: Cost-adjusted Reward:Risk check (accounts for spread + slippage + commission)
    const totalCostPrice = estimateTotalCostPriceUnits(costSpec, options.symbol, curr.close);
    const netReward = rewardDistance - totalCostPrice;
    const netRisk = riskDistance + totalCostPrice;
    const netRewardRisk = netRisk > 0 ? netReward / netRisk : 0;

    if (netReward <= 0 || netRewardRisk < config.minNetRewardRisk) {
      summary.rejectedCostOrStructure += 1;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: setup.direction,
        status: 'REJECTED_COST_OR_STRUCTURE',
        markerShape: 'NONE',
        markerColor: 'NONE',
        executable: false,
        reason: `Rejected (Trading Costs / R:R): net R:R ${netRewardRisk.toFixed(2)} < ${config.minNetRewardRisk.toFixed(2)} after spread (${costSpec.spreadPips} pips), slippage (${(costSpec.slippagePipsPerSide * 2).toFixed(1)} pips RT), and commission ($${costSpec.commissionPerLotRoundTrip.toFixed(2)}/lot).`,
        referenceEntryPrice: null,
        stopLoss: null,
        takeProfit: null,
        riskDistance,
        rewardDistance,
        netRewardRisk,
        indicators,
      });
      continue;
    }

    // Step 6: Accepted signal -> FILLED TRIANGLE
    if (setup.direction === 'BUY') {
      summary.acceptedBuy += 1;
    } else {
      summary.acceptedSell += 1;
    }

    const pivotContext =
      setup.direction === 'BUY'
        ? `P=${pivots.p.toFixed(costSpec.decimals)} R1=${pivots.r1.toFixed(costSpec.decimals)} R2=${pivots.r2.toFixed(costSpec.decimals)}`
        : `P=${pivots.p.toFixed(costSpec.decimals)} S1=${pivots.s1.toFixed(costSpec.decimals)} S2=${pivots.s2.toFixed(costSpec.decimals)}`;

    signals.push({
      barIndex: i,
      time: curr.time,
      timeLabel,
      direction: setup.direction,
      status: setup.direction === 'BUY' ? 'ACCEPTED_BUY' : 'ACCEPTED_SELL',
      markerShape: 'FILLED_TRIANGLE',
      markerColor: setup.direction === 'BUY' ? 'GREEN' : 'RED',
      executable: true,
      reason: `Accepted (${setup.direction === 'BUY' ? 'Filled Green' : 'Filled Red'} Triangle): ${config.requireEngulfingConfirmation ? 'closed engulfing' : 'directional expansion'} (${setup.bodyEngulfRatio.toFixed(2)}x body), ${config.trendTimeframe} EMA(${config.fastEmaPeriod}/${config.slowEmaPeriod}) & SMA(${config.smaTrendPeriod}), ${config.enableVolumeConfirmation ? `vol ${volumeRatio.toFixed(2)}x, ` : ''}${config.pivotTimeframe} ${pivotContext}, net R:R=${netRewardRisk.toFixed(2)}.`,
      referenceEntryPrice: roundPrice(curr.close, costSpec.decimals),
      stopLoss,
      takeProfit,
      riskDistance: roundPrice(riskDistance, costSpec.decimals),
      rewardDistance: roundPrice(rewardDistance, costSpec.decimals),
      netRewardRisk,
      indicators,
    });
  }

  return {
    config,
    costSpec,
    signals,
    executableSignals: signals.filter((s) => s.executable),
    summary,
    series: {
      fastEmaSeries: trendState.fastEmaSeries,
      slowEmaSeries: trendState.slowEmaSeries,
      smaTrendSeries: trendState.smaTrendSeries,
      pivotSeries,
    },
  };
}

export function candlesToStrategyBars(
  candles: Candle[],
  timeframe: StrategyTimeframe,
  assumeLatestForming: boolean
): StrategyBar[] {
  const stepSec = timeframeToSeconds(timeframe);
  const nowAnchor = Math.floor(Date.now() / 1000) - candles.length * stepSec;
  return candles.map((c, idx) => ({
    time: typeof c.time === 'number' && Number.isFinite(c.time) && c.time > 0 ? c.time : nowAnchor + idx * stepSec,
    timeLabel: c.timeLabel,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 100,
    isClosed: assumeLatestForming && idx === candles.length - 1 ? false : true,
  }));
}

export interface PivotEngulfingMarketAssessment {
  symbol: string;
  score: number; // 0..9
  bias: MarketBias;
  signal: OrderSide | null;
  reason: string;
  slPips: number;
  tpPips: number;
  lots: number;
  evaluation: StrategyEvaluationResult | null;
}

/**
 * Isolated dashboard/live-market adapter for the Pivot Engulfing strategy.
 * Leaves existing `strategyEngine.ts` completely untouched.
 */
export function evaluatePivotEngulfingForMarket(
  market: MarketSymbol,
  config: PivotEngulfingConfig,
  trendCandles?: Candle[],
  accountBalance = 500,
  fallbackLots = 0.1
): PivotEngulfingMarketAssessment {
  if (market.tradable === false) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: market.untradableReason || 'Instrument not tradable',
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: fallbackLots,
      evaluation: null,
    };
  }

  if (market.enabled === false) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: 'Market disabled by user',
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: fallbackLots,
      evaluation: null,
    };
  }

  const symbolIncluded =
    isApprovedInstrumentSymbol(market.symbol) &&
    (config.tradingSymbols.length === 0 ||
      config.tradingSymbols.some((s) => symbolsMatchCanonical(s, market.symbol)));

  if (!market.candles || market.candles.length < 10) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: 'Insufficient candle history',
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: fallbackLots,
      evaluation: null,
    };
  }

  const bars = candlesToStrategyBars(
    market.candles,
    config.entryTimeframe,
    config.assumeLatestCandleForming
  );
  const trendBars =
    trendCandles && trendCandles.length > 0
      ? candlesToStrategyBars(trendCandles, config.trendTimeframe, true)
      : undefined;

  const costSpec: TradingCostSpec = {
    pipSize: market.pipSize,
    decimals: market.decimals,
    contractSize: market.contractSize,
    spreadPips: market.spreadPips,
    slippagePipsPerSide: market.category === 'Forex' ? 0.2 : 0.3,
    commissionPerLotRoundTrip: 7.0,
    referenceLots: fallbackLots,
  };

  const evaluation = evaluatePivotEngulfingStrategy(bars, config, costSpec, {
    symbol: market.symbol,
    trendBars,
  });

  if (!symbolIncluded) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: `${market.symbol} excluded in Pivot Engulfing trading symbols`,
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: fallbackLots,
      evaluation,
    };
  }

  // Latest closed bar index is bars.length - 2 when latest candle is forming
  const latestClosedIdx = config.assumeLatestCandleForming ? bars.length - 2 : bars.length - 1;
  const latestSignal = evaluation.signals.find((s) => s.barIndex === latestClosedIdx);

  const lastFast = evaluation.series.fastEmaSeries[latestClosedIdx];
  const lastSlow = evaluation.series.slowEmaSeries[latestClosedIdx];
  const lastSma = evaluation.series.smaTrendSeries[latestClosedIdx];
  const refClose = bars[latestClosedIdx]?.close ?? 0;

  let bias: MarketBias = 'Waiting';
  let score = 4;
  if (Number.isFinite(lastFast) && Number.isFinite(lastSlow) && Number.isFinite(lastSma)) {
    const bullAligned = lastFast > lastSlow && refClose > lastSma;
    const bearAligned = lastFast < lastSlow && refClose < lastSma;
    if (bullAligned) {
      bias = 'Bullish';
      score = 7;
    } else if (bearAligned) {
      bias = 'Bearish';
      score = 7;
    }
  }

  if (latestSignal?.executable && latestSignal.direction) {
    score = 9;
    bias = latestSignal.direction === 'BUY' ? 'Bullish' : 'Bearish';
    const slPips = Math.max(
      1,
      Math.round((latestSignal.riskDistance ?? config.fixedStopLossPips * market.pipSize) / market.pipSize)
    );
    const tpPips = Math.max(
      1,
      Math.round((latestSignal.rewardDistance ?? config.fixedTakeProfitPips * market.pipSize) / market.pipSize)
    );
    const riskBudgetUsd = Math.max(0.5, (accountBalance * config.riskPerTradePct) / 100);
    const base = resolveApprovedInstrumentBase(market.symbol);
    const isUsdBase = (base === 'USDJPY' || base === 'USDCAD') && market.bid > 0;
    const rawDollarRiskPerLot = (latestSignal.riskDistance ?? slPips * market.pipSize) * market.contractSize;
    const dollarRiskPerLot = isUsdBase ? rawDollarRiskPerLot / market.bid : rawDollarRiskPerLot;
    const rawLots = dollarRiskPerLot > 0 ? riskBudgetUsd / dollarRiskPerLot : fallbackLots;
    const minVol = market.volumeMin ?? 0.01;
    const maxVol = market.volumeMax ?? 100;
    const step = market.volumeStep ?? 0.01;
    const clamped = Math.min(maxVol, Math.max(minVol, rawLots));
    const lots = Number(Math.max(minVol, Math.round(clamped / step) * step).toFixed(2));

    return {
      symbol: market.symbol,
      score,
      bias,
      signal: latestSignal.direction,
      reason: latestSignal.reason,
      slPips,
      tpPips,
      lots,
      evaluation,
    };
  }

  return {
    symbol: market.symbol,
    score: latestSignal ? 5 : score,
    bias,
    signal: null,
    reason: latestSignal?.reason || 'Awaiting Pivot Engulfing setup on closed candle',
    slPips: config.fixedStopLossPips,
    tpPips: config.fixedTakeProfitPips,
    lots: fallbackLots,
    evaluation,
  };
}
