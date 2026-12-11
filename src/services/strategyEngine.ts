import { MarketBias, MarketSymbol, OrderSide, TradingSettings } from '../types/trading';

export interface StrategyEvaluation {
  symbol: string;
  score: number; // 0..9
  bias: MarketBias;
  signal: OrderSide | null;
  reason: string;
}

/**
 * Evaluates the existing Exness MT5 Trader strategy (Confluence, EMA Cross, Breakout, Scalping)
 * using real or simulated OHLC candles + EMA 200 and existing risk/filter settings.
 */
export function evaluateMarketStrategy(
  market: MarketSymbol,
  settings: TradingSettings
): StrategyEvaluation {
  if (market.tradable === false) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: market.untradableReason || 'Instrument not tradable',
    };
  }

  if (market.enabled === false) {
    return {
      symbol: market.symbol,
      score: 0,
      bias: 'Waiting',
      signal: null,
      reason: 'Market disabled by user',
    };
  }

  const candles = market.candles;
  if (!candles || candles.length < 5) {
    return {
      symbol: market.symbol,
      score: market.confluenceScore,
      bias: 'Waiting',
      signal: null,
      reason: 'Insufficient candle history',
    };
  }

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const lookback = candles.slice(-10);
  const recentHigh = Math.max(...lookback.slice(0, -1).map((c) => c.high));
  const recentLow = Math.min(...lookback.slice(0, -1).map((c) => c.low));

  let bullPoints = 0;
  let bearPoints = 0;

  // 1. EMA 200 Trend Filter
  const aboveEma = last.close > last.ema200;
  const emaRising = last.ema200 >= candles[Math.max(0, candles.length - 5)].ema200;
  if (aboveEma) bullPoints += 2;
  else bearPoints += 2;

  if (emaRising) bullPoints += 1;
  else bearPoints += 1;

  // 2. Candle Momentum
  if (last.close > last.open) bullPoints += 2;
  else if (last.close < last.open) bearPoints += 2;

  if (last.close > prev.close) bullPoints += 1;
  else if (last.close < prev.close) bearPoints += 1;

  // 3. Multi-candle structure
  const bullishBodies = lookback.filter((c) => c.close >= c.open).length;
  if (bullishBodies >= 6) bullPoints += 2;
  else if (bullishBodies <= 3) bearPoints += 2;
  else {
    bullPoints += 1;
    bearPoints += 1;
  }

  // 4. Volume filter confirmation
  if (!settings.useVolumeFilter || (last.volume ?? 100) > 0) {
    if (last.close >= prev.close) bullPoints += 1;
    else bearPoints += 1;
  }

  const score = Math.min(9, Math.max(bullPoints, bearPoints));
  let bias: MarketBias = 'Waiting';
  let signal: OrderSide | null = null;
  let reason = 'Awaiting stronger confluence';

  if (settings.strategy === 'Confluence') {
    if (bullPoints >= 7 && (!settings.useTrendFilter || aboveEma)) {
      bias = 'Bullish';
      signal = 'BUY';
      reason = `Confluence BUY (${bullPoints}/9)`;
    } else if (bearPoints >= 7 && (!settings.useTrendFilter || !aboveEma)) {
      bias = 'Bearish';
      signal = 'SELL';
      reason = `Confluence SELL (${bearPoints}/9)`;
    } else if (bullPoints >= 6) {
      bias = 'Bullish';
    } else if (bearPoints >= 6) {
      bias = 'Bearish';
    }
  } else if (settings.strategy === 'EMA Cross') {
    if (prev.close <= prev.ema200 && last.close > last.ema200) {
      bias = 'Bullish';
      signal = 'BUY';
      reason = 'Price crossed above EMA 200';
    } else if (prev.close >= prev.ema200 && last.close < last.ema200) {
      bias = 'Bearish';
      signal = 'SELL';
      reason = 'Price crossed below EMA 200';
    } else {
      bias = aboveEma ? 'Bullish' : 'Bearish';
    }
  } else if (settings.strategy === 'Breakout') {
    if (last.close > recentHigh && (!settings.useTrendFilter || aboveEma)) {
      bias = 'Bullish';
      signal = 'BUY';
      reason = '10-bar high breakout';
    } else if (last.close < recentLow && (!settings.useTrendFilter || !aboveEma)) {
      bias = 'Bearish';
      signal = 'SELL';
      reason = '10-bar low breakdown';
    } else {
      bias = aboveEma ? 'Bullish' : 'Bearish';
    }
  } else if (settings.strategy === 'Scalping') {
    if (last.close > prev.high && (!settings.useTrendFilter || aboveEma)) {
      bias = 'Bullish';
      signal = 'BUY';
      reason = 'Scalp momentum burst UP';
    } else if (last.close < prev.low && (!settings.useTrendFilter || !aboveEma)) {
      bias = 'Bearish';
      signal = 'SELL';
      reason = 'Scalp momentum burst DOWN';
    }
  }

  return { symbol: market.symbol, score, bias, signal, reason };
}

/**
 * Calculates a broker-compliant lot size from risk percentage, balance, and SL pips.
 * Uses MT5 tickValueProfit/tickValue when available so non-USD account currencies size accurately.
 */
export function calculateCompliantLotSize(
  balance: number,
  riskPctStr: string,
  stopLossPips: number,
  market: MarketSymbol,
  fallbackLots: number
): number {
  const pct = parseFloat(riskPctStr.replace('%', '')) || 1;
  const riskAmount = Math.max(0.5, (balance * pct) / 100);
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
  const pipValuePerLot =
    tickVal > 0 && tickSize > 0
      ? (market.pipSize / tickSize) * tickVal
      : market.category === 'Forex'
      ? 10
      : market.category === 'Metals'
      ? 10
      : 1;
  const rawLots = riskAmount / Math.max(1, stopLossPips * pipValuePerLot);

  const minVol = market.volumeMin ?? 0.01;
  const maxVol = market.volumeMax ?? 100;
  const step = market.volumeStep ?? 0.01;

  const candidate = Number.isFinite(rawLots) && rawLots >= minVol ? rawLots : fallbackLots;
  const clamped = Math.min(maxVol, Math.max(minVol, candidate));
  const stepped = Math.round(clamped / step) * step;
  return Number(Math.max(minVol, stepped).toFixed(2));
}
