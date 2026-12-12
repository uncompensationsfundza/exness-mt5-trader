import {
  Candle,
  MarketBias,
  MarketSymbol,
  OpenTrade,
  OrderSide,
  PivotTimeframe,
  StopLossMethod,
  StrategyTimeframe,
  TakeProfitMethod,
  TrendPullbackConfig,
  TrendPullbackLotMode,
} from '../types/trading';
import {
  classifyMarketAvailability,
  DEFAULT_APPROVED_BROKER_SYMBOLS,
  isApprovedInstrumentSymbol,
  isCryptoInstrumentSymbol,
  normalizeApprovedSymbolList,
  resolveApprovedInstrumentBase,
  symbolsMatchCanonical,
} from './instrumentUniverse';
import { roundVolumeToStep } from './riskProtection';
import {
  calculateAtrSeries,
  calculateCausalPivots,
  calculateEmaSeries,
  candlesToStrategyBars,
  computeStopAndTarget,
  estimateTotalCostPriceUnits,
  HourlyPivots,
  resolveDefaultCostSpec,
  SignalDirection,
  SignalMarkerColor,
  SignalMarkerShape,
  StrategyBar,
  TradingCostSpec,
  VALID_PIVOT_TIMEFRAMES,
  VALID_STOP_LOSS_METHODS,
  VALID_STRATEGY_TIMEFRAMES,
  VALID_TAKE_PROFIT_METHODS,
} from './pivotEngulfingStrategy';

export type { TrendPullbackConfig, TrendPullbackLotMode };

export type TrendPullbackSignalStatus =
  | 'ACCEPTED_BUY'
  | 'ACCEPTED_SELL'
  | 'REJECTED_SESSION'
  | 'REJECTED_SPREAD'
  | 'REJECTED_TREND_OR_RSI'
  | 'REJECTED_COST_OR_STRUCTURE'
  | 'REJECTED_PERMISSION'
  | 'UNFINISHED_CANDLE_IGNORED';

export interface TrendPullbackIndicatorSnapshot {
  close1: number;
  ema200_1: number;
  rsi2: number;
  macdMain1: number;
  macdSignal1: number;
  macdMain2: number;
  macdSignal2: number;
  atr1: number;
  pivots: HourlyPivots | null;
  serverHour: number | null;
  spreadPoints: number | null;
}

export interface TrendPullbackSignal {
  barIndex: number;
  time: number;
  timeLabel: string;
  direction: SignalDirection | null;
  status: TrendPullbackSignalStatus;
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
  indicators: TrendPullbackIndicatorSnapshot;
}

export interface TrendPullbackSignalSummary {
  totalEvaluatedBars: number;
  acceptedBuy: number;
  acceptedSell: number;
  rejectedSession: number;
  rejectedSpread: number;
  rejectedTrendOrRsi: number;
  rejectedCostOrStructure: number;
  rejectedPermission: number;
  ignoredUnfinishedCandles: number;
}

export interface MacdSeries {
  main: number[];
  signal: number[];
  histogram: number[];
}

export interface TrendPullbackEvaluationResult {
  config: TrendPullbackConfig;
  costSpec: TradingCostSpec;
  signals: TrendPullbackSignal[];
  executableSignals: TrendPullbackSignal[];
  summary: TrendPullbackSignalSummary;
  series: {
    ema200Series: number[];
    rsiSeries: number[];
    macdMainSeries: number[];
    macdSignalSeries: number[];
    macdHistSeries: number[];
    atrSeries: number[];
    pivotSeries: Array<HourlyPivots | null>;
  };
}

export interface EvaluateTrendPullbackOptions {
  symbol?: string;
  /** Current broker server timestamp (epoch seconds) used for live session gate. */
  serverTimeSec?: number;
  /** Current live symbol spread in MT5 points used for live MaxSpreadPoints gate. */
  currentSpreadPoints?: number;
}

export interface TrendPullbackValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  normalized: TrendPullbackConfig;
}

export const VALID_LOT_SIZING_MODES: readonly TrendPullbackLotMode[] = [
  'FIXED_LOTS',
  'RISK_PERCENT',
];

export const DEFAULT_TREND_PULLBACK_CONFIG: TrendPullbackConfig = {
  entryTimeframe: 'M15',
  pivotTimeframe: 'H1',
  enableSessionFilter: false,
  startHour: 9,
  endHour: 18,
  enableSpreadFilter: true,
  maxSpreadPoints: 25,
  emaPeriod: 200,
  rsiPeriod: 14,
  rsiBuyMax: 45.0,
  rsiSellMin: 55.0,
  macdFastPeriod: 12,
  macdSlowPeriod: 26,
  macdSignalPeriod: 9,
  atrPeriod: 14,
  stopLossMethod: 'PIVOT_LEVEL',
  fixedStopLossPips: 25,
  slAtrBuffer: 0.25,
  slAtrMultiplier: 1.5,
  minSlAtr: 1.0,
  takeProfitMethod: 'PIVOT_RR',
  fixedTakeProfitPips: 50,
  rewardRiskRatio: 2.0,
  minNetRewardRisk: 1.25,
  lotSizingMode: 'FIXED_LOTS',
  fixedLots: 0.01,
  riskPerTradePct: 1.0,
  tradingSymbols: [...DEFAULT_APPROVED_BROKER_SYMBOLS],
  allowBuy: true,
  allowSell: true,
  assumeLatestCandleForming: true,
};

export function validateTrendPullbackConfig(raw: unknown): TrendPullbackValidationResult {
  const defaults = DEFAULT_TREND_PULLBACK_CONFIG;
  const errors: Record<string, string> = {};
  const obj =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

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
    errors[field] = `${label} must be a whole number between ${min} and ${max}`;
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

  let entryTimeframe = defaults.entryTimeframe;
  if (obj.entryTimeframe !== undefined) {
    if (
      typeof obj.entryTimeframe === 'string' &&
      (VALID_STRATEGY_TIMEFRAMES as readonly string[]).includes(obj.entryTimeframe)
    ) {
      entryTimeframe = obj.entryTimeframe as StrategyTimeframe;
    } else {
      errors.entryTimeframe = `Unsupported timeframe (${String(obj.entryTimeframe)})`;
    }
  }

  let pivotTimeframe = defaults.pivotTimeframe;
  if (obj.pivotTimeframe !== undefined) {
    if (
      typeof obj.pivotTimeframe === 'string' &&
      (VALID_PIVOT_TIMEFRAMES as readonly string[]).includes(obj.pivotTimeframe)
    ) {
      pivotTimeframe = obj.pivotTimeframe as PivotTimeframe;
    } else {
      errors.pivotTimeframe = `Unsupported pivot timeframe (${String(obj.pivotTimeframe)})`;
    }
  }

  const enableSessionFilter =
    typeof obj.enableSessionFilter === 'boolean'
      ? obj.enableSessionFilter
      : defaults.enableSessionFilter;

  const startHour = pickInt(obj.startHour, 0, 23, defaults.startHour, 'startHour', 'Start Hour');
  const endHour = pickInt(obj.endHour, 1, 24, defaults.endHour, 'endHour', 'End Hour');
  if (startHour === endHour && !errors.endHour) {
    errors.endHour = 'End Hour must differ from Start Hour';
  }

  const enableSpreadFilter =
    typeof obj.enableSpreadFilter === 'boolean'
      ? obj.enableSpreadFilter
      : defaults.enableSpreadFilter;

  const maxSpreadPoints = pickInt(
    obj.maxSpreadPoints,
    1,
    5000,
    defaults.maxSpreadPoints,
    'maxSpreadPoints',
    'Max Spread (Points)'
  );

  const emaPeriod = pickInt(obj.emaPeriod, 2, 500, defaults.emaPeriod, 'emaPeriod', 'EMA Period');
  const rsiPeriod = pickInt(obj.rsiPeriod, 2, 100, defaults.rsiPeriod, 'rsiPeriod', 'RSI Period');
  const rsiBuyMax = pickFloat(
    obj.rsiBuyMax,
    1,
    99,
    defaults.rsiBuyMax,
    'rsiBuyMax',
    'RSI BUY Max Threshold'
  );
  const rsiSellMin = pickFloat(
    obj.rsiSellMin,
    1,
    99,
    defaults.rsiSellMin,
    'rsiSellMin',
    'RSI SELL Min Threshold'
  );

  const macdFastPeriod = pickInt(
    obj.macdFastPeriod,
    2,
    100,
    defaults.macdFastPeriod,
    'macdFastPeriod',
    'MACD Fast Period'
  );
  const macdSlowPeriod = pickInt(
    obj.macdSlowPeriod,
    3,
    200,
    defaults.macdSlowPeriod,
    'macdSlowPeriod',
    'MACD Slow Period'
  );
  if (macdSlowPeriod <= macdFastPeriod && !errors.macdSlowPeriod) {
    errors.macdSlowPeriod = 'MACD Slow Period must be greater than MACD Fast Period';
  }
  const macdSignalPeriod = pickInt(
    obj.macdSignalPeriod,
    2,
    100,
    defaults.macdSignalPeriod,
    'macdSignalPeriod',
    'MACD Signal Period'
  );

  const atrPeriod = pickInt(obj.atrPeriod, 3, 100, defaults.atrPeriod, 'atrPeriod', 'ATR Period');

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

  let lotSizingMode = defaults.lotSizingMode;
  if (obj.lotSizingMode !== undefined) {
    if (
      typeof obj.lotSizingMode === 'string' &&
      (VALID_LOT_SIZING_MODES as readonly string[]).includes(obj.lotSizingMode)
    ) {
      lotSizingMode = obj.lotSizingMode as TrendPullbackLotMode;
    } else {
      errors.lotSizingMode = 'Invalid lot sizing mode';
    }
  }
  const fixedLots = pickFloat(obj.fixedLots, 0.01, 100, defaults.fixedLots, 'fixedLots', 'Fixed Lots');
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
      pivotTimeframe,
      enableSessionFilter,
      startHour,
      endHour,
      enableSpreadFilter,
      maxSpreadPoints,
      emaPeriod,
      rsiPeriod,
      rsiBuyMax,
      rsiSellMin,
      macdFastPeriod,
      macdSlowPeriod,
      macdSignalPeriod,
      atrPeriod,
      stopLossMethod,
      fixedStopLossPips,
      slAtrBuffer,
      slAtrMultiplier,
      minSlAtr,
      takeProfitMethod,
      fixedTakeProfitPips,
      rewardRiskRatio,
      minNetRewardRisk,
      lotSizingMode,
      fixedLots: Number(fixedLots.toFixed(2)),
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

/**
 * Wilder-smoothed 14-period Relative Strength Index (PRICE_CLOSE).
 */
export function calculateRsiSeries(closes: number[], period = 14): number[] {
  const out = new Array<number>(closes.length).fill(NaN);
  if (period <= 0 || closes.length <= period) {
    return out;
  }

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gainSum += diff;
    else if (diff < 0) lossSum += -diff;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const toRsi = (g: number, l: number) => {
    if (l === 0) return g === 0 ? 50 : 100;
    const rs = g / l;
    return 100 - 100 / (1 + rs);
  };

  out[period] = toRsi(avgGain, avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = toRsi(avgGain, avgLoss);
  }

  return out;
}

/**
 * Standard 12, 26, 9 MACD (PRICE_CLOSE): Main = EMA(fast) - EMA(slow), Signal = EMA(signal) of Main.
 */
export function calculateMacdSeries(
  closes: number[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): MacdSeries {
  const n = closes.length;
  const main = new Array<number>(n).fill(NaN);
  const signal = new Array<number>(n).fill(NaN);
  const histogram = new Array<number>(n).fill(NaN);

  if (fastPeriod <= 0 || slowPeriod <= fastPeriod || signalPeriod <= 0 || n < slowPeriod) {
    return { main, signal, histogram };
  }

  const emaFast = calculateEmaSeries(closes, fastPeriod);
  const emaSlow = calculateEmaSeries(closes, slowPeriod);

  const firstMainIdx = slowPeriod - 1;
  const validMainValues: number[] = [];
  for (let i = firstMainIdx; i < n; i++) {
    const diff = emaFast[i] - emaSlow[i];
    main[i] = diff;
    validMainValues.push(diff);
  }

  const rawSignal = calculateEmaSeries(validMainValues, signalPeriod);
  for (let j = 0; j < rawSignal.length; j++) {
    const idx = firstMainIdx + j;
    if (Number.isFinite(rawSignal[j])) {
      signal[idx] = rawSignal[j];
      histogram[idx] = main[idx] - rawSignal[j];
    }
  }

  return { main, signal, histogram };
}

/**
 * Formats MT5 broker server epoch seconds into HH:MM:SS or HH:MM using UTC getters
 * (because MT5 encodes tick/bar timestamps in Broker Server Time, not local PC timezone).
 */
export function formatBrokerServerTime(timestampSec: number, withSeconds = false): string {
  if (!Number.isFinite(timestampSec) || timestampSec <= 0) return '--:--';
  const d = new Date(timestampSec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const base = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return withSeconds ? `${base}:${pad(d.getUTCSeconds())}` : base;
}

export function formatBrokerUtcOffsetLabel(offsetSec?: number): string {
  if (offsetSec === undefined || !Number.isFinite(offsetSec)) return 'Server Time';
  const hours = offsetSec / 3600;
  const sign = hours >= 0 ? '+' : '-';
  const absH = Math.abs(hours);
  const label = Number.isInteger(absH) ? String(absH) : absH.toFixed(1);
  return `GMT${sign}${label}`;
}

/**
 * Checks whether broker server timestamp falls inside [StartHour, EndHour) in broker server time.
 * MT5 candle & tick timestamps are encoded in Broker Server Time, so getUTCHours() extracts the exact
 * broker server hour regardless of the local Windows machine's timezone setting.
 */
export function isWithinBrokerSessionHours(
  timestampSec: number,
  startHour: number,
  endHour: number
): { inSession: boolean; serverHour: number } {
  const serverHour = new Date(timestampSec * 1000).getUTCHours();
  if (startHour === endHour) {
    return { inSession: false, serverHour };
  }
  const inSession =
    startHour < endHour
      ? serverHour >= startHour && serverHour < endHour
      : serverHour >= startHour || serverHour < endHour;
  return { inSession, serverHour };
}

/**
 * Computes exact symbol spread in MT5 points (e.g. 2.5 pips = 25 points on 5-digit/3-digit/2-digit Exness pairs).
 */
export function computeSymbolSpreadPoints(market: MarketSymbol): number {
  if (typeof market.spreadPoints === 'number' && Number.isFinite(market.spreadPoints) && market.spreadPoints >= 0) {
    return Math.round(market.spreadPoints);
  }
  const point =
    market.point && market.point > 0
      ? market.point
      : market.decimals > 0
      ? Math.pow(10, -market.decimals)
      : market.pipSize / 10;
  if (point > 0 && market.ask >= market.bid && market.bid > 0) {
    return Math.round((market.ask - market.bid) / point);
  }
  return Math.round(market.spreadPips * 10);
}

/**
 * Resolves the effective MaxSpreadPoints limit per instrument:
 * - Forex & Metals keep the exact user MaxSpreadPoints (default 25 points)
 * - Crypto (BTCUSD, ETHUSD) scales proportionally to spot price & broker point size (~15 bps @ 25 pts)
 *   so 2-digit BTC/ETH quotes are not falsely blocked by Forex micro-pip limits.
 */
export function resolveEffectiveMaxSpreadPoints(
  config: Pick<TrendPullbackConfig, 'maxSpreadPoints'>,
  opts: {
    symbol?: string;
    category?: MarketSymbol['category'];
    point?: number;
    decimals?: number;
    referencePrice?: number;
  }
): number {
  const baseLimit = config.maxSpreadPoints;
  const isCrypto =
    opts.category === 'Crypto' || (opts.symbol ? isCryptoInstrumentSymbol(opts.symbol) : false);
  if (!isCrypto) {
    return baseLimit;
  }
  const point =
    opts.point && opts.point > 0
      ? opts.point
      : opts.decimals !== undefined && opts.decimals >= 0
      ? Math.pow(10, -opts.decimals)
      : 0.01;
  const refPrice = opts.referencePrice && opts.referencePrice > 0 ? opts.referencePrice : 0;
  const scaleFactor = Math.max(0.2, baseLimit / 25);
  if (refPrice > 0) {
    return Math.max(baseLimit, Math.round((refPrice * 0.0015 * scaleFactor) / point));
  }
  const canon = opts.symbol ? resolveApprovedInstrumentBase(opts.symbol) : null;
  const fallbackDollars = canon === 'ETHUSD' ? 15 : 150;
  return Math.max(baseLimit, Math.round((fallbackDollars * scaleFactor) / point));
}

/**
 * Evaluates closed candles strictly (`bar [1]` = closed bar `i` vs `bar [2]` = prior closed bar `i - 1`)
 * with Session Filter, MaxSpreadPoints Filter, EMA(200), RSI(14), MACD(12,26,9),
 * Nearest Pivot + ATR Buffer Stop-Loss, and Pivot-Snapped Reward:Risk Take-Profit.
 */
export function evaluateTrendPullbackStrategy(
  bars: StrategyBar[],
  configOverrides: Partial<TrendPullbackConfig> = {},
  costOverrides: Partial<TradingCostSpec> = {},
  options: EvaluateTrendPullbackOptions = {}
): TrendPullbackEvaluationResult {
  const { normalized: config } = validateTrendPullbackConfig({
    ...DEFAULT_TREND_PULLBACK_CONFIG,
    ...configOverrides,
  });
  const costSpec: TradingCostSpec = {
    ...resolveDefaultCostSpec(options.symbol),
    ...costOverrides,
  };

  const closes = bars.map((b) => b.close);
  const ema200Series = calculateEmaSeries(closes, config.emaPeriod);
  const rsiSeries = calculateRsiSeries(closes, config.rsiPeriod);
  const macd = calculateMacdSeries(
    closes,
    config.macdFastPeriod,
    config.macdSlowPeriod,
    config.macdSignalPeriod
  );
  const atrSeries = calculateAtrSeries(bars, config.atrPeriod);
  const pivotSeries = calculateCausalPivots(bars, config.pivotTimeframe, costSpec.decimals);

  // Need bar [2] (i - 1) to have valid RSI and MACD Signal, and bar [1] (i) to have valid EMA200, MACD, ATR, and Pivots.
  const warmupIdx = Math.max(
    config.emaPeriod - 1,
    config.rsiPeriod + 1,
    config.macdSlowPeriod + config.macdSignalPeriod - 1,
    config.atrPeriod + 1
  );

  // Identify latest closed bar index so live session & spread overrides apply specifically to the live execution candle.
  let latestClosedIdx = bars.length - 1;
  while (latestClosedIdx >= 0) {
    const bar = bars[latestClosedIdx];
    const assumedForming =
      config.assumeLatestCandleForming &&
      latestClosedIdx === bars.length - 1 &&
      bar.isClosed !== true;
    if (bar.isClosed !== false && !assumedForming) {
      break;
    }
    latestClosedIdx -= 1;
  }

  const symbolPermittedUniverse = !options.symbol || isApprovedInstrumentSymbol(options.symbol);
  const symbolAllowed =
    !options.symbol ||
    (symbolPermittedUniverse &&
      (config.tradingSymbols.length === 0 ||
        config.tradingSymbols.some((s) => symbolsMatchCanonical(s, options.symbol!))));

  const signals: TrendPullbackSignal[] = [];
  const summary: TrendPullbackSignalSummary = {
    totalEvaluatedBars: bars.length,
    acceptedBuy: 0,
    acceptedSell: 0,
    rejectedSession: 0,
    rejectedSpread: 0,
    rejectedTrendOrRsi: 0,
    rejectedCostOrStructure: 0,
    rejectedPermission: 0,
    ignoredUnfinishedCandles: 0,
  };

  for (let i = 1; i < bars.length; i++) {
    const bar2 = bars[i - 1]; // bar [2]
    const bar1 = bars[i]; // bar [1]
    const timeLabel = bar1.timeLabel || formatIsoTime(bar1.time);

    const close1 = bar1.close;
    const ema200_1 = ema200Series[i];
    const rsi2 = rsiSeries[i - 1];
    const macdMain1 = macd.main[i];
    const macdSignal1 = macd.signal[i];
    const macdMain2 = macd.main[i - 1];
    const macdSignal2 = macd.signal[i - 1];
    const atr1 = atrSeries[i];
    const pivots = pivotSeries[i];

    const isLiveGateBar = i === latestClosedIdx;
    const gateTimestampSec =
      isLiveGateBar && typeof options.serverTimeSec === 'number' && options.serverTimeSec > 0
        ? options.serverTimeSec
        : bar1.time;
    const sessionCheck = isWithinBrokerSessionHours(
      gateTimestampSec,
      config.startHour,
      config.endHour
    );
    const liveSpreadPoints =
      isLiveGateBar && typeof options.currentSpreadPoints === 'number'
        ? options.currentSpreadPoints
        : null;

    const indicators: TrendPullbackIndicatorSnapshot = {
      close1,
      ema200_1,
      rsi2,
      macdMain1,
      macdSignal1,
      macdMain2,
      macdSignal2,
      atr1,
      pivots,
      serverHour: sessionCheck.serverHour,
      spreadPoints: liveSpreadPoints,
    };

    const isLatestAssumedForming =
      config.assumeLatestCandleForming && i === bars.length - 1 && bar1.isClosed !== true;
    const isUnfinished = bar1.isClosed === false || isLatestAssumedForming;

    if (isUnfinished) {
      const macdBullCrossPreview =
        Number.isFinite(macdMain1) &&
        Number.isFinite(macdSignal1) &&
        Number.isFinite(macdMain2) &&
        Number.isFinite(macdSignal2) &&
        ((macdMain1 > macdSignal1 && macdMain2 <= macdSignal2) ||
          (macdMain1 < macdSignal1 && macdMain2 >= macdSignal2));
      if (macdBullCrossPreview || bar1.isClosed === false) {
        summary.ignoredUnfinishedCandles += 1;
        signals.push({
          barIndex: i,
          time: bar1.time,
          timeLabel,
          direction: null,
          status: 'UNFINISHED_CANDLE_IGNORED',
          markerShape: 'NONE',
          markerColor: 'NONE',
          executable: false,
          reason:
            'Ignored (Forming Candle [0]): closed-candle evaluation strictly requires bar [1] and bar [2] to be closed.',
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
      i < warmupIdx ||
      !Number.isFinite(ema200_1) ||
      !Number.isFinite(rsi2) ||
      !Number.isFinite(macdMain1) ||
      !Number.isFinite(macdSignal1) ||
      !Number.isFinite(macdMain2) ||
      !Number.isFinite(macdSignal2) ||
      !Number.isFinite(atr1) ||
      atr1 <= 0 ||
      !pivots
    ) {
      continue;
    }

    // Check Momentum Trigger (MACD Main crossing Signal on closed bar [1] vs closed bar [2])
    const macdBullCross = macdMain1 > macdSignal1 && macdMain2 <= macdSignal2;
    const macdBearCross = macdMain1 < macdSignal1 && macdMain2 >= macdSignal2;
    if (!macdBullCross && !macdBearCross) {
      continue;
    }

    const candidateDir: SignalDirection = macdBullCross ? 'BUY' : 'SELL';

    // Exact Trend + Pullback conditions evaluated strictly on closed bar [1] and bar [2]
    const trendOk = candidateDir === 'BUY' ? close1 > ema200_1 : close1 < ema200_1;
    const rsiOk = candidateDir === 'BUY' ? rsi2 < config.rsiBuyMax : rsi2 > config.rsiSellMin;

    if (!trendOk || !rsiOk) {
      summary.rejectedTrendOrRsi += 1;
      const fails: string[] = [];
      if (!trendOk) {
        fails.push(
          candidateDir === 'BUY'
            ? `Close[1] ${close1.toFixed(costSpec.decimals)} <= EMA200[1] ${ema200_1.toFixed(costSpec.decimals)}`
            : `Close[1] ${close1.toFixed(costSpec.decimals)} >= EMA200[1] ${ema200_1.toFixed(costSpec.decimals)}`
        );
      }
      if (!rsiOk) {
        fails.push(
          candidateDir === 'BUY'
            ? `RSI[2] ${rsi2.toFixed(1)} >= ${config.rsiBuyMax.toFixed(1)}`
            : `RSI[2] ${rsi2.toFixed(1)} <= ${config.rsiSellMin.toFixed(1)}`
        );
      }
      signals.push({
        barIndex: i,
        time: bar1.time,
        timeLabel,
        direction: candidateDir,
        status: 'REJECTED_TREND_OR_RSI',
        markerShape: 'HOLLOW_TRIANGLE',
        markerColor: candidateDir === 'BUY' ? 'GREEN' : 'RED',
        executable: false,
        reason: `MACD ${candidateDir} trigger filtered (${fails.join('; ')}).`,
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

    // Optional Session Filter (disabled by default: unrestricted whenever market is open)
    if (config.enableSessionFilter && !sessionCheck.inSession) {
      summary.rejectedSession += 1;
      signals.push({
        barIndex: i,
        time: bar1.time,
        timeLabel,
        direction: candidateDir,
        status: 'REJECTED_SESSION',
        markerShape: 'GREY_TRIANGLE',
        markerColor: 'GREY',
        executable: false,
        reason: `Blocked by Session Filter: broker hour ${String(sessionCheck.serverHour).padStart(2, '0')}:00 outside ${String(config.startHour).padStart(2, '0')}:00–${String(config.endHour).padStart(2, '0')}:00.`,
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

    // Spread Filter (25 points for Forex/Metals; proportional spot-bps limit for Crypto)
    const effectiveMaxSpreadPoints = resolveEffectiveMaxSpreadPoints(config, {
      symbol: options.symbol,
      decimals: costSpec.decimals,
      referencePrice: close1,
    });
    if (
      config.enableSpreadFilter &&
      liveSpreadPoints !== null &&
      liveSpreadPoints > effectiveMaxSpreadPoints
    ) {
      summary.rejectedSpread += 1;
      signals.push({
        barIndex: i,
        time: bar1.time,
        timeLabel,
        direction: candidateDir,
        status: 'REJECTED_SPREAD',
        markerShape: 'GREY_TRIANGLE',
        markerColor: 'GREY',
        executable: false,
        reason: `Blocked by Spread Filter: current spread ${liveSpreadPoints} pts exceeds limit (${effectiveMaxSpreadPoints} pts).`,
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

    // Symbol & BUY/SELL Permissions
    const dirAllowed = candidateDir === 'BUY' ? config.allowBuy : config.allowSell;
    if (!symbolAllowed || !dirAllowed) {
      summary.rejectedPermission += 1;
      const permReason = !symbolAllowed
        ? `Symbol ${options.symbol} excluded in approved trading symbols`
        : `${candidateDir} entries disabled in Trend-Pullback settings`;
      signals.push({
        barIndex: i,
        time: bar1.time,
        timeLabel,
        direction: candidateDir,
        status: 'REJECTED_PERMISSION',
        markerShape: 'NONE',
        markerColor: 'NONE',
        executable: false,
        reason: `Rejected (Permission): ${permReason}.`,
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

    // Nearest Pivot + ATR Buffer Stop-Loss and Pivot-Snapped Reward:Risk Take-Profit
    const { stopLoss, takeProfit, riskDistance, rewardDistance } = computeStopAndTarget(
      candidateDir,
      bar2,
      bar1,
      atr1,
      pivots,
      config,
      costSpec
    );

    const totalCostPrice = estimateTotalCostPriceUnits(costSpec, options.symbol, close1);
    const netReward = rewardDistance - totalCostPrice;
    const netRisk = riskDistance + totalCostPrice;
    const netRewardRisk = netRisk > 0 ? netReward / netRisk : 0;

    if (netReward <= 0 || riskDistance <= 0) {
      summary.rejectedCostOrStructure += 1;
      signals.push({
        barIndex: i,
        time: bar1.time,
        timeLabel,
        direction: candidateDir,
        status: 'REJECTED_COST_OR_STRUCTURE',
        markerShape: 'NONE',
        markerColor: 'NONE',
        executable: false,
        reason: `Rejected (Cost / Structure): reward distance (${rewardDistance.toFixed(costSpec.decimals)}) does not clear trading costs.`,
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

    if (candidateDir === 'BUY') summary.acceptedBuy += 1;
    else summary.acceptedSell += 1;

    signals.push({
      barIndex: i,
      time: bar1.time,
      timeLabel,
      direction: candidateDir,
      status: candidateDir === 'BUY' ? 'ACCEPTED_BUY' : 'ACCEPTED_SELL',
      markerShape: 'FILLED_TRIANGLE',
      markerColor: candidateDir === 'BUY' ? 'GREEN' : 'RED',
      executable: true,
      reason: `${candidateDir} Confluence [bar1/bar2]: Close[1]=${close1.toFixed(costSpec.decimals)} ${candidateDir === 'BUY' ? '>' : '<'} EMA200[1]=${ema200_1.toFixed(costSpec.decimals)}, RSI[2]=${rsi2.toFixed(1)}, MACD[1]=${macdMain1.toFixed(costSpec.decimals)}>${macdSignal1.toFixed(costSpec.decimals)} cross, Server ${String(sessionCheck.serverHour).padStart(2, '0')}:00${liveSpreadPoints !== null ? `, Spread ${liveSpreadPoints}pts` : ''}, Pivot SL/TP Net R:R=${netRewardRisk.toFixed(2)}.`,
      referenceEntryPrice: roundPrice(close1, costSpec.decimals),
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
      ema200Series,
      rsiSeries,
      macdMainSeries: macd.main,
      macdSignalSeries: macd.signal,
      macdHistSeries: macd.histogram,
      atrSeries,
      pivotSeries,
    },
  };
}

export interface TrendPullbackMarketAssessment {
  symbol: string;
  score: number; // 0..9
  bias: MarketBias;
  signal: OrderSide | null;
  reason: string;
  slPips: number;
  tpPips: number;
  lots: number;
  spreadPoints: number;
  serverHour: number | null;
  inSession: boolean;
  evaluation: TrendPullbackEvaluationResult | null;
}

export function resolveMarketBrokerTimestampSec(
  market: MarketSymbol,
  bridgeServerTimeSec?: number
): number {
  if (market.tickTime && market.tickTime > 1_000_000_000) {
    return market.tickTime;
  }
  if (typeof bridgeServerTimeSec === 'number' && bridgeServerTimeSec > 1_000_000_000) {
    return bridgeServerTimeSec;
  }
  if (market.candles && market.candles.length > 0) {
    return market.candles[market.candles.length - 1]?.time ?? 0;
  }
  return 0;
}

/**
 * Live & simulation market adapter for the Trend-Pullback Confluence Strategy.
 */
export function evaluateTrendPullbackForMarket(
  market: MarketSymbol,
  config: TrendPullbackConfig,
  accountBalance = 500,
  fallbackLots = 0.01,
  bridgeServerTimeSec?: number
): TrendPullbackMarketAssessment {
  const spreadPoints = computeSymbolSpreadPoints(market);
  const rawServerTs = resolveMarketBrokerTimestampSec(market, bridgeServerTimeSec);
  const rawSession =
    rawServerTs > 0
      ? isWithinBrokerSessionHours(rawServerTs, config.startHour, config.endHour)
      : { inSession: !config.enableSessionFilter, serverHour: null as number | null };
  const sessionInfo = {
    serverHour: rawSession.serverHour,
    inSession: !config.enableSessionFilter || rawSession.inSession,
  };

  const computeConfiguredLots = (riskDistPrice: number | null, slPipsVal: number): number => {
    const minVol = market.volumeMin ?? 0.01;
    const maxVol = market.volumeMax ?? 100;
    const step = market.volumeStep ?? 0.01;
    if (config.lotSizingMode === 'FIXED_LOTS') {
      return roundVolumeToStep(config.fixedLots, minVol, maxVol, step);
    }
    const riskBudgetAcct = Math.max(0.5, (accountBalance * config.riskPerTradePct) / 100);
    const effectiveDist = riskDistPrice ?? slPipsVal * market.pipSize;
    const tickVal =
      market.tickValueProfit && market.tickValueProfit > 0
        ? market.tickValueProfit
        : market.tickValue && market.tickValue > 0
        ? market.tickValue
        : 0;
    const tickSize =
      market.tickSize && market.tickSize > 0
        ? market.tickSize
        : market.point && market.point > 0
        ? market.point
        : market.pipSize / 10;

    let riskPerLot = 0;
    if (tickVal > 0 && tickSize > 0) {
      riskPerLot = (effectiveDist / tickSize) * tickVal;
    } else {
      const base = resolveApprovedInstrumentBase(market.symbol);
      const isUsdBase = (base === 'USDJPY' || base === 'USDCAD') && market.bid > 0;
      const rawDollarRiskPerLot = effectiveDist * market.contractSize;
      riskPerLot = isUsdBase ? rawDollarRiskPerLot / market.bid : rawDollarRiskPerLot;
    }

    const rawLots = riskPerLot > 0 ? riskBudgetAcct / riskPerLot : fallbackLots;
    return roundVolumeToStep(rawLots, minVol, maxVol, step);
  };

  const defaultLots = computeConfiguredLots(null, config.fixedStopLossPips);

  if (market.tradable === false) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: market.untradableReason || 'Instrument not tradable',
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: defaultLots,
      spreadPoints,
      serverHour: sessionInfo.serverHour,
      inSession: sessionInfo.inSession,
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
      lots: defaultLots,
      spreadPoints,
      serverHour: sessionInfo.serverHour,
      inSession: sessionInfo.inSession,
      evaluation: null,
    };
  }

  const symbolIncluded =
    isApprovedInstrumentSymbol(market.symbol) &&
    (config.tradingSymbols.length === 0 ||
      config.tradingSymbols.some((s) => symbolsMatchCanonical(s, market.symbol)));

  const minBarsRequired = Math.max(
    config.emaPeriod + 2,
    config.macdSlowPeriod + config.macdSignalPeriod + 2,
    config.rsiPeriod + 3
  );

  if (!market.candles || market.candles.length < minBarsRequired) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: `Warming indicators (${market.candles?.length ?? 0}/${minBarsRequired} candles for EMA${config.emaPeriod}/RSI${config.rsiPeriod}/MACD)`,
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: defaultLots,
      spreadPoints,
      serverHour: sessionInfo.serverHour,
      inSession: sessionInfo.inSession,
      evaluation: null,
    };
  }

  const bars = candlesToStrategyBars(
    market.candles,
    config.entryTimeframe,
    config.assumeLatestCandleForming
  );

  const costSpec: TradingCostSpec = {
    pipSize: market.pipSize,
    decimals: market.decimals,
    contractSize: market.contractSize,
    spreadPips: market.spreadPips,
    slippagePipsPerSide: market.category === 'Forex' ? 0.2 : 0.3,
    commissionPerLotRoundTrip: 7.0,
    referenceLots: defaultLots,
  };

  const evaluation = evaluateTrendPullbackStrategy(bars, config, costSpec, {
    symbol: market.symbol,
    serverTimeSec: rawServerTs > 0 ? rawServerTs : undefined,
    currentSpreadPoints: spreadPoints,
  });

  if (!symbolIncluded) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: `${market.symbol} excluded in Trend-Pullback trading symbols`,
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: defaultLots,
      spreadPoints,
      serverHour: sessionInfo.serverHour,
      inSession: sessionInfo.inSession,
      evaluation,
    };
  }

  const idx1 = config.assumeLatestCandleForming ? bars.length - 2 : bars.length - 1;
  const idx2 = idx1 - 1;
  const latestSignal = evaluation.signals.find((s) => s.barIndex === idx1);

  const close1 = bars[idx1]?.close ?? 0;
  const ema1 = evaluation.series.ema200Series[idx1];
  const rsi2 = idx2 >= 0 ? evaluation.series.rsiSeries[idx2] : NaN;
  const macd1 = evaluation.series.macdMainSeries[idx1];
  const macdSig1 = evaluation.series.macdSignalSeries[idx1];

  let bias: MarketBias = 'Waiting';
  let score = 3;
  if (Number.isFinite(ema1) && close1 > 0) {
    if (close1 > ema1) {
      bias = 'Bullish';
      score = Number.isFinite(rsi2) && rsi2 < config.rsiBuyMax ? 7 : 5;
    } else if (close1 < ema1) {
      bias = 'Bearish';
      score = Number.isFinite(rsi2) && rsi2 > config.rsiSellMin ? 7 : 5;
    }
  }

  // Enforce global Session & Spread filters cleanly even before signal check
  if (config.enableSessionFilter && rawServerTs > 0 && !sessionInfo.inSession) {
    return {
      symbol: market.symbol,
      score: Math.min(score, 4),
      bias,
      signal: null,
      reason: `Outside session (${String(sessionInfo.serverHour ?? 0).padStart(2, '0')}:00 server time; allowed ${String(config.startHour).padStart(2, '0')}:00–${String(config.endHour).padStart(2, '0')}:00)`,
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: defaultLots,
      spreadPoints,
      serverHour: sessionInfo.serverHour,
      inSession: false,
      evaluation,
    };
  }

  const effectiveMaxSpreadPoints = resolveEffectiveMaxSpreadPoints(config, {
    symbol: market.symbol,
    category: market.category,
    point: market.point,
    decimals: market.decimals,
    referencePrice: market.bid > 0 ? market.bid : close1,
  });

  if (config.enableSpreadFilter && spreadPoints > effectiveMaxSpreadPoints) {
    return {
      symbol: market.symbol,
      score: Math.min(score, 4),
      bias,
      signal: null,
      reason: `Spread blocked (${spreadPoints} pts > MaxSpread ${effectiveMaxSpreadPoints} pts)`,
      slPips: config.fixedStopLossPips,
      tpPips: config.fixedTakeProfitPips,
      lots: defaultLots,
      spreadPoints,
      serverHour: sessionInfo.serverHour,
      inSession: sessionInfo.inSession,
      evaluation,
    };
  }

  if (latestSignal?.executable && latestSignal.direction) {
    const slPips = Math.max(
      1,
      Math.round((latestSignal.riskDistance ?? config.fixedStopLossPips * market.pipSize) / market.pipSize)
    );
    const tpPips = Math.max(
      1,
      Math.round((latestSignal.rewardDistance ?? config.fixedTakeProfitPips * market.pipSize) / market.pipSize)
    );
    const lots = computeConfiguredLots(latestSignal.riskDistance, slPips);

    return {
      symbol: market.symbol,
      score: 9,
      bias: latestSignal.direction === 'BUY' ? 'Bullish' : 'Bearish',
      signal: latestSignal.direction,
      reason: latestSignal.reason,
      slPips,
      tpPips,
      lots,
      spreadPoints,
      serverHour: sessionInfo.serverHour,
      inSession: sessionInfo.inSession,
      evaluation,
    };
  }

  const awaitingDetail =
    latestSignal?.reason ||
    `Awaiting MACD(12,26,9) crossover on bar [1] | EMA${config.emaPeriod}=${Number.isFinite(ema1) ? ema1.toFixed(market.decimals) : '—'} RSI[2]=${Number.isFinite(rsi2) ? rsi2.toFixed(1) : '—'} MACD[1]=${Number.isFinite(macd1) && Number.isFinite(macdSig1) ? (macd1 - macdSig1).toFixed(market.decimals) : '—'}`;

  return {
    symbol: market.symbol,
    score: latestSignal ? 5 : score,
    bias,
    signal: null,
    reason: awaitingDetail,
    slPips: config.fixedStopLossPips,
    tpPips: config.fixedTakeProfitPips,
    lots: defaultLots,
    spreadPoints,
    serverHour: sessionInfo.serverHour,
    inSession: sessionInfo.inSession,
    evaluation,
  };
}

export type TrendPullbackDiagnosticCode =
  | 'SIGNAL READY'
  | 'WAITING FOR CANDLES'
  | 'WAITING FOR QUOTE'
  | 'OUTSIDE SESSION'
  | 'SPREAD BLOCKED'
  | 'NO MACD CROSSOVER'
  | 'EMA FILTER FAILED'
  | 'RSI FILTER FAILED'
  | 'MAX TRADES REACHED'
  | 'POSITION ALREADY OPEN'
  | 'MARKET CLOSED'
  | 'TRADING DISABLED'
  | 'MARKETWATCH FAILED'
  | 'UNAVAILABLE'
  | 'COST / STRUCTURE FILTER'
  | 'DISABLED';

export interface TrendPullbackSymbolDiagnostic {
  base: string;
  resolvedSymbol: string;
  decimals: number;
  statusCode: TrendPullbackDiagnosticCode;
  signal: OrderSide | null;
  candleCount: number;
  requiredCandles: number;
  indicatorsReady: boolean;
  serverTimeSec: number | null;
  serverTimeFormatted: string;
  serverHour: number | null;
  sessionStatus: 'UNRESTRICTED' | 'IN SESSION' | 'OUTSIDE SESSION' | 'UNKNOWN';
  spreadPoints: number;
  maxSpreadPoints: number;
  spreadOk: boolean;
  close1: number | null;
  ema200_1: number | null;
  emaStatus: 'ABOVE EMA200' | 'BELOW EMA200' | 'AT EMA200' | 'WARMING';
  rsi2: number | null;
  rsiStatus: string;
  macdMain1: number | null;
  macdSignal1: number | null;
  macdMain2: number | null;
  macdSignal2: number | null;
  macdStatus: 'BULL CROSS' | 'BEAR CROSS' | 'NO CROSS' | 'WARMING';
  openPositionCount: number;
  positionRestriction: string;
  reason: string;
}

export interface BuildTrendPullbackDiagnosticsParams {
  markets: readonly MarketSymbol[];
  config: TrendPullbackConfig;
  openTrades: readonly OpenTrade[];
  maxOpenTrades: number;
  bridgeServerTimeSec?: number;
  accountBalance?: number;
  fallbackLots?: number;
}

export function buildTrendPullbackDiagnostics({
  markets,
  config,
  openTrades,
  maxOpenTrades,
  bridgeServerTimeSec,
  accountBalance = 500,
  fallbackLots = 0.01,
}: BuildTrendPullbackDiagnosticsParams): TrendPullbackSymbolDiagnostic[] {
  const requiredCandles = Math.max(
    config.emaPeriod + 2,
    config.macdSlowPeriod + config.macdSignalPeriod + 2,
    config.rsiPeriod + 3
  );
  const totalOpenCount = openTrades.length;
  const maxReached = totalOpenCount >= maxOpenTrades;

  return markets.map((market) => {
    const base = resolveApprovedInstrumentBase(market.symbol) ?? market.symbol;
    const availability = classifyMarketAvailability(market);
    const isUnavailable = availability.status === 'MISSING';
    const resolvedSymbol = isUnavailable ? 'Unavailable' : market.symbol;
    const candleCount = market.candles?.length ?? 0;
    const rawServerTs = resolveMarketBrokerTimestampSec(market, bridgeServerTimeSec);
    const serverTimeFormatted = rawServerTs > 0 ? formatBrokerServerTime(rawServerTs, false) : '--:--';
    const sessionCheck =
      rawServerTs > 0
        ? isWithinBrokerSessionHours(rawServerTs, config.startHour, config.endHour)
        : { inSession: !config.enableSessionFilter, serverHour: null as number | null };

    const sessionStatus: TrendPullbackSymbolDiagnostic['sessionStatus'] = !config.enableSessionFilter
      ? 'UNRESTRICTED'
      : rawServerTs <= 0
      ? 'UNKNOWN'
      : sessionCheck.inSession
      ? 'IN SESSION'
      : 'OUTSIDE SESSION';

    const spreadPoints = computeSymbolSpreadPoints(market);
    const lastCandleClose = candleCount > 0 ? market.candles[candleCount - 1]?.close : undefined;
    const effectiveMaxSpreadPoints = resolveEffectiveMaxSpreadPoints(config, {
      symbol: market.symbol,
      category: market.category,
      point: market.point,
      decimals: market.decimals,
      referencePrice: market.bid > 0 ? market.bid : lastCandleClose,
    });
    const spreadOk = !config.enableSpreadFilter || spreadPoints <= effectiveMaxSpreadPoints;

    const matchingTrades = openTrades.filter((t) => symbolsMatchCanonical(t.symbol, market.symbol));
    const openPositionCount = matchingTrades.length;
    const alreadyOpen = openPositionCount > 0;
    const positionRestriction = alreadyOpen
      ? `Position Open (${matchingTrades[0].symbol} ${matchingTrades[0].type})`
      : maxReached
      ? `Max Trades (${totalOpenCount}/${maxOpenTrades})`
      : 'None';

    // Always evaluate indicator series whenever sufficient candles are present, even if market is paused/open
    let indicatorsReady = false;
    let close1: number | null = null;
    let ema200_1: number | null = null;
    let rsi2: number | null = null;
    let macdMain1: number | null = null;
    let macdSignal1: number | null = null;
    let macdMain2: number | null = null;
    let macdSignal2: number | null = null;
    let emaStatus: TrendPullbackSymbolDiagnostic['emaStatus'] = 'WARMING';
    let rsiStatus = 'Warming';
    let macdStatus: TrendPullbackSymbolDiagnostic['macdStatus'] = 'WARMING';

    const hasBars = candleCount >= requiredCandles;
    let evalRes: TrendPullbackEvaluationResult | null = null;
    let idx1 = -1;

    if (hasBars) {
      const bars = candlesToStrategyBars(
        market.candles,
        config.entryTimeframe,
        config.assumeLatestCandleForming
      );
      idx1 = config.assumeLatestCandleForming ? bars.length - 2 : bars.length - 1;
      const idx2 = idx1 - 1;
      if (idx1 >= 1 && idx2 >= 0) {
        const costSpec: TradingCostSpec = {
          pipSize: market.pipSize,
          decimals: market.decimals,
          contractSize: market.contractSize,
          spreadPips: market.spreadPips,
          slippagePipsPerSide: market.category === 'Forex' ? 0.2 : 0.3,
          commissionPerLotRoundTrip: 7.0,
          referenceLots: fallbackLots,
        };
        evalRes = evaluateTrendPullbackStrategy(bars, config, costSpec, {
          symbol: market.symbol,
          serverTimeSec: rawServerTs > 0 ? rawServerTs : undefined,
          currentSpreadPoints: spreadPoints,
        });

        const c1 = bars[idx1]?.close;
        const e1 = evalRes.series.ema200Series[idx1];
        const r2 = evalRes.series.rsiSeries[idx2];
        const m1 = evalRes.series.macdMainSeries[idx1];
        const s1 = evalRes.series.macdSignalSeries[idx1];
        const m2 = evalRes.series.macdMainSeries[idx2];
        const s2 = evalRes.series.macdSignalSeries[idx2];

        close1 = Number.isFinite(c1) ? c1 : null;
        ema200_1 = Number.isFinite(e1) ? e1 : null;
        rsi2 = Number.isFinite(r2) ? r2 : null;
        macdMain1 = Number.isFinite(m1) ? m1 : null;
        macdSignal1 = Number.isFinite(s1) ? s1 : null;
        macdMain2 = Number.isFinite(m2) ? m2 : null;
        macdSignal2 = Number.isFinite(s2) ? s2 : null;

        indicatorsReady =
          close1 !== null &&
          ema200_1 !== null &&
          rsi2 !== null &&
          macdMain1 !== null &&
          macdSignal1 !== null &&
          macdMain2 !== null &&
          macdSignal2 !== null;

        if (close1 !== null && ema200_1 !== null) {
          emaStatus =
            close1 > ema200_1 ? 'ABOVE EMA200' : close1 < ema200_1 ? 'BELOW EMA200' : 'AT EMA200';
        }
        if (rsi2 !== null) {
          if (rsi2 < config.rsiBuyMax) rsiStatus = `${rsi2.toFixed(1)} (<${config.rsiBuyMax} BUY ok)`;
          else if (rsi2 > config.rsiSellMin) rsiStatus = `${rsi2.toFixed(1)} (>${config.rsiSellMin} SELL ok)`;
          else rsiStatus = `${rsi2.toFixed(1)} (Neutral)`;
        }
        if (macdMain1 !== null && macdSignal1 !== null && macdMain2 !== null && macdSignal2 !== null) {
          if (macdMain1 > macdSignal1 && macdMain2 <= macdSignal2) macdStatus = 'BULL CROSS';
          else if (macdMain1 < macdSignal1 && macdMain2 >= macdSignal2) macdStatus = 'BEAR CROSS';
          else macdStatus = 'NO CROSS';
        }
      }
    }

    const marketAssess = evaluateTrendPullbackForMarket(
      market,
      config,
      accountBalance,
      fallbackLots,
      bridgeServerTimeSec
    );

    let statusCode: TrendPullbackDiagnosticCode;
    let reason: string;
    let signal: OrderSide | null = marketAssess.signal;

    if (availability.status === 'MISSING') {
      statusCode = 'UNAVAILABLE';
      signal = null;
      reason = availability.detail;
    } else if (availability.status === 'SELECT_FAILED') {
      statusCode = 'MARKETWATCH FAILED';
      signal = null;
      reason = availability.detail;
    } else if (availability.status === 'TRADING_DISABLED' || availability.status === 'CLOSE_ONLY') {
      statusCode = 'TRADING DISABLED';
      signal = null;
      reason = availability.detail;
    } else if (market.enabled === false) {
      statusCode = 'DISABLED';
      signal = null;
      reason = 'Symbol auto-scan disabled by user';
    } else if (!indicatorsReady || !hasBars) {
      if (availability.status === 'WAITING_QUOTE') {
        statusCode = candleCount === 0 ? 'WAITING FOR QUOTE' : 'WAITING FOR CANDLES';
        reason =
          candleCount === 0
            ? availability.detail
            : `Waiting for candles (${candleCount}/${requiredCandles} bars loaded; quote pending)`;
      } else if (market.tradable === false && candleCount === 0) {
        statusCode = 'MARKET CLOSED';
        reason = availability.detail;
      } else {
        statusCode = 'WAITING FOR CANDLES';
        reason = `Waiting for candles (${candleCount}/${requiredCandles} bars loaded for EMA${config.emaPeriod}/RSI${config.rsiPeriod}/MACD)`;
      }
      signal = null;
    } else if (availability.status === 'WAITING_QUOTE') {
      statusCode = 'WAITING FOR QUOTE';
      signal = null;
      reason = availability.detail;
    } else if (market.tradable === false) {
      statusCode = 'MARKET CLOSED';
      signal = null;
      reason = availability.detail;
    } else if (config.enableSessionFilter && rawServerTs > 0 && !sessionCheck.inSession) {
      statusCode = 'OUTSIDE SESSION';
      signal = null;
      reason = `Server ${serverTimeFormatted} outside session ${String(config.startHour).padStart(2, '0')}:00–${String(config.endHour).padStart(2, '0')}:00`;
    } else if (config.enableSpreadFilter && spreadPoints > effectiveMaxSpreadPoints) {
      statusCode = 'SPREAD BLOCKED';
      signal = null;
      reason = `Spread ${spreadPoints} pts exceeds limit (${effectiveMaxSpreadPoints} pts)`;
    } else if (alreadyOpen) {
      statusCode = 'POSITION ALREADY OPEN';
      signal = null;
      reason = `Blocked: existing open ${matchingTrades[0].type} position on ${matchingTrades[0].symbol}`;
    } else if (maxReached) {
      statusCode = 'MAX TRADES REACHED';
      signal = null;
      reason = `Max open trades reached (${totalOpenCount}/${maxOpenTrades})${
        marketAssess.signal ? ` — ${marketAssess.signal} setup waiting` : ''
      }`;
    } else if (marketAssess.signal) {
      statusCode = 'SIGNAL READY';
      signal = marketAssess.signal;
      reason = `SIGNAL READY (${marketAssess.signal} @ ${marketAssess.lots} lots, SL ${marketAssess.slPips}p / TP ${marketAssess.tpPips}p)`;
    } else {
      const latestSignal = evalRes?.signals.find((s) => s.barIndex === idx1);
      if (macdStatus === 'BULL CROSS' || macdStatus === 'BEAR CROSS') {
        const isBull = macdStatus === 'BULL CROSS';
        const trendOk =
          close1 !== null &&
          ema200_1 !== null &&
          (isBull ? close1 > ema200_1 : close1 < ema200_1);
        const rsiOk =
          rsi2 !== null && (isBull ? rsi2 < config.rsiBuyMax : rsi2 > config.rsiSellMin);
        if (!trendOk) {
          statusCode = 'EMA FILTER FAILED';
          reason = latestSignal?.reason || `${macdStatus} rejected: Close[1] on wrong side of EMA200[1]`;
        } else if (!rsiOk) {
          statusCode = 'RSI FILTER FAILED';
          reason =
            latestSignal?.reason ||
            `${macdStatus} rejected: RSI[2]=${rsi2?.toFixed(1) ?? '—'} outside ${isBull ? `< ${config.rsiBuyMax}` : `> ${config.rsiSellMin}`}`;
        } else {
          statusCode = 'COST / STRUCTURE FILTER';
          reason = latestSignal?.reason || 'Blocked by Pivot SL/TP structure or Net R:R check';
        }
      } else {
        statusCode = 'NO MACD CROSSOVER';
        if (emaStatus === 'ABOVE EMA200') {
          reason =
            rsi2 !== null && rsi2 < config.rsiBuyMax
              ? `Uptrend & RSI[2]=${rsi2.toFixed(1)} pullback ready — awaiting bullish MACD cross`
              : `No MACD crossover | Uptrend (Close[1] > EMA200), RSI[2]=${rsi2?.toFixed(1) ?? '—'} (>= ${config.rsiBuyMax})`;
        } else if (emaStatus === 'BELOW EMA200') {
          reason =
            rsi2 !== null && rsi2 > config.rsiSellMin
              ? `Downtrend & RSI[2]=${rsi2.toFixed(1)} pullback ready — awaiting bearish MACD cross`
              : `No MACD crossover | Downtrend (Close[1] < EMA200), RSI[2]=${rsi2?.toFixed(1) ?? '—'} (<= ${config.rsiSellMin})`;
        } else {
          reason = 'No MACD(12,26,9) crossover on closed bar [1] vs bar [2]';
        }
      }
    }

    return {
      base,
      resolvedSymbol,
      decimals: market.decimals,
      statusCode,
      signal,
      candleCount,
      requiredCandles,
      indicatorsReady,
      serverTimeSec: rawServerTs > 0 ? rawServerTs : null,
      serverTimeFormatted,
      serverHour: sessionCheck.serverHour,
      sessionStatus,
      spreadPoints,
      maxSpreadPoints: effectiveMaxSpreadPoints,
      spreadOk,
      close1,
      ema200_1,
      emaStatus,
      rsi2,
      rsiStatus,
      macdMain1,
      macdSignal1,
      macdMain2,
      macdSignal2,
      macdStatus,
      openPositionCount,
      positionRestriction,
      reason,
    };
  });
}
