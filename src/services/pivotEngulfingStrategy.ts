export type SignalDirection = 'BUY' | 'SELL';

export type SignalStatus =
  | 'ACCEPTED_BUY'
  | 'ACCEPTED_SELL'
  | 'REJECTED_TREND'
  | 'REJECTED_VOLUME'
  | 'REJECTED_WEAK_CANDLE'
  | 'REJECTED_COST_OR_STRUCTURE'
  | 'UNFINISHED_CANDLE_IGNORED';

export type SignalMarkerShape = 'FILLED_TRIANGLE' | 'HOLLOW_TRIANGLE' | 'GREY_TRIANGLE' | 'NONE';

export type SignalMarkerColor = 'GREEN' | 'RED' | 'GREY' | 'NONE';

export interface StrategyBar {
  /** Unix epoch timestamp in seconds (required for causal hourly pivot bucketing). */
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
  /** Unix hour bucket index (Math.floor(time / 3600)) for the bar using these levels. */
  hourBucket: number;
  /** Source completed hour bucket (hourBucket - 1) used to calculate P/R1/R2/S1/S2. */
  sourceHourBucket: number;
  p: number;
  r1: number;
  r2: number;
  s1: number;
  s2: number;
}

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

export interface PivotEngulfingConfig {
  fastEmaPeriod: number;
  slowEmaPeriod: number;
  smaTrendPeriod: number;
  smaSlopeLookback: number;
  atrPeriod: number;
  volumeSmaPeriod: number;
  minVolumeRatio: number;
  minEmaSeparationAtr: number;
  minSmaSlopeAtr: number;
  minCandleRangeAtr: number;
  minBodyToRangeRatio: number;
  minEngulfBodyRatio: number;
  slAtrBuffer: number;
  minSlAtr: number;
  rewardRiskRatio: number;
  minNetRewardRisk: number;
  /**
   * When true, the final bar in a live array is treated as still forming unless
   * bar.isClosed === true explicitly confirms closure.
   */
  assumeLatestCandleForming: boolean;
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
  ignoredUnfinishedCandles: number;
}

export interface StrategyEvaluationResult {
  config: PivotEngulfingConfig;
  costSpec: TradingCostSpec;
  signals: PivotEngulfingSignal[];
  executableSignals: PivotEngulfingSignal[];
  summary: SignalSummary;
}

export const DEFAULT_PIVOT_ENGULFING_CONFIG: PivotEngulfingConfig = {
  fastEmaPeriod: 9,
  slowEmaPeriod: 21,
  smaTrendPeriod: 50,
  smaSlopeLookback: 5,
  atrPeriod: 14,
  volumeSmaPeriod: 20,
  minVolumeRatio: 1.2,
  minEmaSeparationAtr: 0.12,
  minSmaSlopeAtr: 0.05,
  minCandleRangeAtr: 0.55,
  minBodyToRangeRatio: 0.5,
  minEngulfBodyRatio: 1.05,
  slAtrBuffer: 0.25,
  minSlAtr: 1.0,
  rewardRiskRatio: 2.0,
  minNetRewardRisk: 1.3,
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
 * Computes causal Hourly Floor Pivot Levels (P, R1, R2, S1, S2) for each bar using
 * ONLY the most recent completed UTC hour strictly before the bar's current hour.
 * Zero future information from the active hour is ever exposed.
 */
export function calculateCausalHourlyPivots(bars: StrategyBar[], decimals: number): Array<HourlyPivots | null> {
  const out = new Array<HourlyPivots | null>(bars.length).fill(null);
  if (bars.length === 0) {
    return out;
  }

  let activeHourBucket = Math.floor(bars[0].time / 3600);
  let activeHourHigh = bars[0].high;
  let activeHourLow = bars[0].low;
  let activeHourClose = bars[0].close;

  let lastCompletedPivots: Omit<HourlyPivots, 'hourBucket'> | null = null;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const hourBucket = Math.floor(bar.time / 3600);

    if (hourBucket > activeHourBucket) {
      const range = activeHourHigh - activeHourLow;
      const p = (activeHourHigh + activeHourLow + activeHourClose) / 3;
      const r1 = 2 * p - activeHourLow;
      const s1 = 2 * p - activeHourHigh;
      const r2 = p + range;
      const s2 = p - range;

      lastCompletedPivots = {
        sourceHourBucket: activeHourBucket,
        p: roundPrice(p, decimals),
        r1: roundPrice(r1, decimals),
        r2: roundPrice(r2, decimals),
        s1: roundPrice(s1, decimals),
        s2: roundPrice(s2, decimals),
      };

      activeHourBucket = hourBucket;
      activeHourHigh = bar.high;
      activeHourLow = bar.low;
      activeHourClose = bar.close;
    } else {
      activeHourHigh = Math.max(activeHourHigh, bar.high);
      activeHourLow = Math.min(activeHourLow, bar.low);
      activeHourClose = bar.close;
    }

    if (lastCompletedPivots) {
      out[i] = {
        hourBucket,
        ...lastCompletedPivots,
      };
    }
  }

  return out;
}

interface EngulfingCheck {
  direction: SignalDirection;
  currBody: number;
  prevBody: number;
  currRange: number;
  bodyToRange: number;
  bodyEngulfRatio: number;
}

function detectClassicalEngulfing(prev: StrategyBar, curr: StrategyBar): EngulfingCheck | null {
  const prevDiff = prev.close - prev.open;
  const currDiff = curr.close - curr.open;
  const prevBody = Math.abs(prevDiff);
  const currBody = Math.abs(currDiff);
  const currRange = curr.high - curr.low;

  if (prevBody <= 0 || currBody <= 0 || currRange <= 0) {
    return null;
  }

  const tol = currRange * 1e-6;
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

function estimateTotalCostPriceUnits(costSpec: TradingCostSpec): number {
  const spreadPrice = costSpec.spreadPips * costSpec.pipSize;
  const slippageRoundTripPrice = 2 * costSpec.slippagePipsPerSide * costSpec.pipSize;
  const commissionPriceEq =
    costSpec.contractSize > 0
      ? costSpec.commissionPerLotRoundTrip / costSpec.contractSize
      : 0;
  return spreadPrice + slippageRoundTripPrice + commissionPriceEq;
}

function computeStopAndTarget(
  direction: SignalDirection,
  prev: StrategyBar,
  curr: StrategyBar,
  atr: number,
  pivots: HourlyPivots,
  config: PivotEngulfingConfig,
  decimals: number
): { stopLoss: number; takeProfit: number; riskDistance: number; rewardDistance: number } {
  const entry = curr.close;
  const minRisk = config.minSlAtr * atr;
  const buffer = config.slAtrBuffer * atr;

  if (direction === 'BUY') {
    const structuralLow = Math.min(curr.low, prev.low);
    const rawSl = structuralLow - buffer;
    const riskDistance = Math.max(entry - rawSl, minRisk);
    const stopLoss = roundPrice(entry - riskDistance, decimals);

    const baseTp = entry + riskDistance * config.rewardRiskRatio;
    const minPivotSnap = entry + riskDistance * 1.6;
    const maxPivotSnap = entry + riskDistance * 2.6;
    const candidatePivots = [pivots.p, pivots.r1, pivots.r2].filter(
      (lvl) => lvl >= minPivotSnap && lvl <= maxPivotSnap
    );
    const snappedTp =
      candidatePivots.length > 0 ? candidatePivots[0] - 0.05 * atr : baseTp;
    const takeProfit = roundPrice(Math.max(snappedTp, minPivotSnap), decimals);
    return {
      stopLoss,
      takeProfit,
      riskDistance: entry - stopLoss,
      rewardDistance: takeProfit - entry,
    };
  }

  const structuralHigh = Math.max(curr.high, prev.high);
  const rawSl = structuralHigh + buffer;
  const riskDistance = Math.max(rawSl - entry, minRisk);
  const stopLoss = roundPrice(entry + riskDistance, decimals);

  const baseTp = entry - riskDistance * config.rewardRiskRatio;
  const maxPivotSnap = entry - riskDistance * 1.6;
  const minPivotSnap = entry - riskDistance * 2.6;
  const candidatePivots = [pivots.p, pivots.s1, pivots.s2]
    .filter((lvl) => lvl <= maxPivotSnap && lvl >= minPivotSnap)
    .sort((a, b) => b - a);
  const snappedTp =
    candidatePivots.length > 0 ? candidatePivots[0] + 0.05 * atr : baseTp;
  const takeProfit = roundPrice(Math.min(snappedTp, maxPivotSnap), decimals);
  return {
    stopLoss,
    takeProfit,
    riskDistance: stopLoss - entry,
    rewardDistance: entry - takeProfit,
  };
}

/**
 * Evaluates closed historical/intraday bars with the isolated Pivot Engulfing strategy.
 * Classifies every pattern as:
 * - FILLED_TRIANGLE (GREEN / RED): Accepted BUY / SELL setup
 * - HOLLOW_TRIANGLE (GREEN / RED): Engulfing rejected by trend-bias / sideways / pivot confirmation
 * - GREY_TRIANGLE (GREY): Engulfing rejected by volume confirmation
 */
export function evaluatePivotEngulfingStrategy(
  bars: StrategyBar[],
  configOverrides: Partial<PivotEngulfingConfig> = {},
  costOverrides: Partial<TradingCostSpec> = {}
): StrategyEvaluationResult {
  const config: PivotEngulfingConfig = {
    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
    ...configOverrides,
  };
  const costSpec: TradingCostSpec = {
    ...DEFAULT_XAUUSD_COST_SPEC,
    ...costOverrides,
  };

  const closes = bars.map((b) => b.close);
  const volumes = bars.map((b) => b.volume);

  const fastEmaSeries = calculateEmaSeries(closes, config.fastEmaPeriod);
  const slowEmaSeries = calculateEmaSeries(closes, config.slowEmaPeriod);
  const smaTrendSeries = calculateSmaSeries(closes, config.smaTrendPeriod);
  const atrSeries = calculateAtrSeries(bars, config.atrPeriod);
  const volumeSmaSeries = calculateSmaSeries(volumes, config.volumeSmaPeriod);
  const pivotSeries = calculateCausalHourlyPivots(bars, costSpec.decimals);

  const warmupBars = Math.max(
    config.fastEmaPeriod,
    config.slowEmaPeriod,
    config.smaTrendPeriod + config.smaSlopeLookback,
    config.atrPeriod + 1,
    config.volumeSmaPeriod
  );

  const signals: PivotEngulfingSignal[] = [];
  const summary: SignalSummary = {
    totalEvaluatedBars: bars.length,
    acceptedBuy: 0,
    acceptedSell: 0,
    rejectedTrendHollow: 0,
    rejectedVolumeGrey: 0,
    rejectedWeakCandle: 0,
    rejectedCostOrStructure: 0,
    ignoredUnfinishedCandles: 0,
  };

  const totalCostPrice = estimateTotalCostPriceUnits(costSpec);

  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1];
    const curr = bars[i];
    const timeLabel = curr.timeLabel || formatIsoTime(curr.time);

    const fastEma = fastEmaSeries[i];
    const slowEma = slowEmaSeries[i];
    const smaTrend = smaTrendSeries[i];
    const prevSma =
      i >= config.smaSlopeLookback ? smaTrendSeries[i - config.smaSlopeLookback] : NaN;
    const smaSlope =
      Number.isFinite(smaTrend) && Number.isFinite(prevSma) ? smaTrend - prevSma : NaN;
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
      const patternPreview = detectClassicalEngulfing(prev, curr);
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
      i < warmupBars ||
      !Number.isFinite(fastEma) ||
      !Number.isFinite(slowEma) ||
      !Number.isFinite(smaTrend) ||
      !Number.isFinite(smaSlope) ||
      !Number.isFinite(atr) ||
      atr <= 0 ||
      !pivots
    ) {
      continue;
    }

    const engulfing = detectClassicalEngulfing(prev, curr);
    if (!engulfing) {
      continue;
    }

    // Step 1: Reject weak / tiny-body / dead-chop engulfings before classification
    const rangeAtrRatio = engulfing.currRange / atr;
    if (
      rangeAtrRatio < config.minCandleRangeAtr ||
      engulfing.bodyToRange < config.minBodyToRangeRatio ||
      engulfing.bodyEngulfRatio < config.minEngulfBodyRatio
    ) {
      summary.rejectedWeakCandle += 1;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: engulfing.direction,
        status: 'REJECTED_WEAK_CANDLE',
        markerShape: 'NONE',
        markerColor: 'NONE',
        executable: false,
        reason: `Rejected (Weak Signal): range=${rangeAtrRatio.toFixed(2)}x ATR (min ${config.minCandleRangeAtr.toFixed(2)}), body/range=${engulfing.bodyToRange.toFixed(2)} (min ${config.minBodyToRangeRatio.toFixed(2)}), engulf=${engulfing.bodyEngulfRatio.toFixed(2)}x (min ${config.minEngulfBodyRatio.toFixed(2)}x).`,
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
      engulfing.direction,
      prev,
      curr,
      atr,
      pivots,
      config,
      costSpec.decimals
    );

    // Step 2: Trend-bias, sideways market filter, and hourly pivot bias confirmation -> HOLLOW TRIANGLE on failure
    const emaDiff = fastEma - slowEma;
    const minSep = config.minEmaSeparationAtr * atr;
    const minSlope = config.minSmaSlopeAtr * atr;
    const trendReasons: string[] = [];

    if (engulfing.direction === 'BUY') {
      if (emaDiff <= 0) {
        trendReasons.push(`Fast EMA(${config.fastEmaPeriod}) <= Slow EMA(${config.slowEmaPeriod})`);
      } else if (emaDiff < minSep) {
        trendReasons.push(
          `Sideways EMA compression (${(emaDiff / atr).toFixed(2)} ATR < ${config.minEmaSeparationAtr.toFixed(2)} ATR)`
        );
      }
      if (curr.close <= smaTrend) {
        trendReasons.push(`Close ${curr.close.toFixed(costSpec.decimals)} <= SMA(${config.smaTrendPeriod}) ${smaTrend.toFixed(costSpec.decimals)}`);
      }
      if (smaSlope < minSlope) {
        trendReasons.push(`SMA slope ${(smaSlope / atr).toFixed(2)} ATR < +${config.minSmaSlopeAtr.toFixed(2)} ATR (flat/downtrend)`);
      }
      if (curr.close < pivots.s1) {
        trendReasons.push(`Price ${curr.close.toFixed(costSpec.decimals)} below hourly S1 ${pivots.s1.toFixed(costSpec.decimals)}`);
      }
      if (curr.close >= pivots.r2 - 0.35 * riskDistance) {
        trendReasons.push(`Chasing into hourly R2 ceiling (${pivots.r2.toFixed(costSpec.decimals)})`);
      }
    } else {
      if (emaDiff >= 0) {
        trendReasons.push(`Fast EMA(${config.fastEmaPeriod}) >= Slow EMA(${config.slowEmaPeriod})`);
      } else if (Math.abs(emaDiff) < minSep) {
        trendReasons.push(
          `Sideways EMA compression (${(Math.abs(emaDiff) / atr).toFixed(2)} ATR < ${config.minEmaSeparationAtr.toFixed(2)} ATR)`
        );
      }
      if (curr.close >= smaTrend) {
        trendReasons.push(`Close ${curr.close.toFixed(costSpec.decimals)} >= SMA(${config.smaTrendPeriod}) ${smaTrend.toFixed(costSpec.decimals)}`);
      }
      if (smaSlope > -minSlope) {
        trendReasons.push(`SMA slope ${(smaSlope / atr).toFixed(2)} ATR > -${config.minSmaSlopeAtr.toFixed(2)} ATR (flat/uptrend)`);
      }
      if (curr.close > pivots.r1) {
        trendReasons.push(`Price ${curr.close.toFixed(costSpec.decimals)} above hourly R1 ${pivots.r1.toFixed(costSpec.decimals)}`);
      }
      if (curr.close <= pivots.s2 + 0.35 * riskDistance) {
        trendReasons.push(`Selling into hourly S2 floor (${pivots.s2.toFixed(costSpec.decimals)})`);
      }
    }

    if (trendReasons.length > 0) {
      summary.rejectedTrendHollow += 1;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: engulfing.direction,
        status: 'REJECTED_TREND',
        markerShape: 'HOLLOW_TRIANGLE',
        markerColor: engulfing.direction === 'BUY' ? 'GREEN' : 'RED',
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

    // Step 3: Volume confirmation -> GREY TRIANGLE on failure
    if (!Number.isFinite(volumeSma) || volumeSma <= 0 || curr.volume <= 0 || volumeRatio < config.minVolumeRatio) {
      summary.rejectedVolumeGrey += 1;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: engulfing.direction,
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

    // Step 4: Cost-adjusted Reward:Risk check (accounts for spread + slippage + commission)
    const netReward = rewardDistance - totalCostPrice;
    const netRisk = riskDistance + totalCostPrice;
    const netRewardRisk = netRisk > 0 ? netReward / netRisk : 0;

    if (netReward <= 0 || netRewardRisk < config.minNetRewardRisk) {
      summary.rejectedCostOrStructure += 1;
      signals.push({
        barIndex: i,
        time: curr.time,
        timeLabel,
        direction: engulfing.direction,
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

    // Step 5: Accepted signal -> FILLED TRIANGLE
    if (engulfing.direction === 'BUY') {
      summary.acceptedBuy += 1;
    } else {
      summary.acceptedSell += 1;
    }

    const pivotContext =
      engulfing.direction === 'BUY'
        ? `P=${pivots.p.toFixed(costSpec.decimals)} R1=${pivots.r1.toFixed(costSpec.decimals)} R2=${pivots.r2.toFixed(costSpec.decimals)}`
        : `P=${pivots.p.toFixed(costSpec.decimals)} S1=${pivots.s1.toFixed(costSpec.decimals)} S2=${pivots.s2.toFixed(costSpec.decimals)}`;

    signals.push({
      barIndex: i,
      time: curr.time,
      timeLabel,
      direction: engulfing.direction,
      status: engulfing.direction === 'BUY' ? 'ACCEPTED_BUY' : 'ACCEPTED_SELL',
      markerShape: 'FILLED_TRIANGLE',
      markerColor: engulfing.direction === 'BUY' ? 'GREEN' : 'RED',
      executable: true,
      reason: `Accepted (${engulfing.direction === 'BUY' ? 'Filled Green' : 'Filled Red'} Triangle): closed ${engulfing.direction === 'BUY' ? 'bullish' : 'bearish'} engulfing (${engulfing.bodyEngulfRatio.toFixed(2)}x body), EMA(${config.fastEmaPeriod}/${config.slowEmaPeriod}) & SMA(${config.smaTrendPeriod}) trend aligned, volume ${volumeRatio.toFixed(2)}x avg, hourly ${pivotContext}, net R:R=${netRewardRisk.toFixed(2)}.`,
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
  };
}
