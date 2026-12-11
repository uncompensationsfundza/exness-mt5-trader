import { Candle, MarketSymbol, Timeframe } from '../types/trading';
import { timeframeToSeconds } from './pivotEngulfingStrategy';

/**
 * Returns true if the MT5 bridge should fetch candles for this symbol.
 * Unavailable placeholders and permanently disabled symbols are skipped,
 * whereas newly activated MarketWatch symbols still awaiting their first tick quote
 * remain eligible so historical indicator warmup begins immediately.
 */
export function isMarketEligibleForCandleFetch(market: MarketSymbol): boolean {
  if (market.untradableReason?.startsWith('Unavailable:')) {
    return false;
  }
  if (
    market.untradableReason?.startsWith('Trading disabled') ||
    market.untradableReason?.startsWith('Close-only') ||
    market.untradableReason?.startsWith('Market closed')
  ) {
    return false;
  }
  if (market.tradable === false && !market.quotePending && market.bid <= 0) {
    return false;
  }
  return true;
}

/**
 * Determines whether a market's cached candle series must be refreshed from MT5:
 * - Always refresh the currently active chart symbol
 * - Always refresh when timeframe changed or candles are below indicator warmup length
 * - Always refresh whenever broker server time has entered a newer timeframe bar bucket
 *   (so non-selected scanner symbols never evaluate stale closed bars [1] and [2]).
 */
export function areMarketCandlesStale(
  candles: readonly Candle[] | undefined,
  timeframe: Timeframe,
  requiredBars: number,
  brokerNowSec: number,
  isTargetSymbol: boolean
): boolean {
  if (isTargetSymbol) {
    return true;
  }
  if (!candles || candles.length < requiredBars) {
    return true;
  }
  const lastCandleTime = candles[candles.length - 1]?.time ?? 0;
  if (lastCandleTime <= 0) {
    return true;
  }
  if (brokerNowSec > 1_000_000_000) {
    const tfSec = Math.max(60, timeframeToSeconds(timeframe));
    const currentBucket = Math.floor(brokerNowSec / tfSec);
    const lastLoadedBucket = Math.floor(lastCandleTime / tfSec);
    if (currentBucket > lastLoadedBucket) {
      return true;
    }
  }
  return false;
}

export interface SelectSymbolsForRefreshParams {
  universeMarkets: readonly MarketSymbol[];
  prevMarkets: readonly MarketSymbol[];
  targetSymbol: string;
  timeframe: Timeframe;
  timeframeChanged: boolean;
  requiredBars: number;
  brokerNowSec: number;
  roundRobinIdx: number;
}

export interface SelectSymbolsForRefreshResult {
  symbolsToFetch: string[];
  nextRoundRobinIdx: number;
}

/**
 * Selects every approved symbol that needs fresh closed/live candles on this poll cycle
 * (missing history, timeframe change, or closed-bar rollover) plus a rotating safety-net symbol.
 */
export function selectSymbolsForCandleRefresh({
  universeMarkets,
  prevMarkets,
  targetSymbol,
  timeframe,
  timeframeChanged,
  requiredBars,
  brokerNowSec,
  roundRobinIdx,
}: SelectSymbolsForRefreshParams): SelectSymbolsForRefreshResult {
  const prevBySymbol = new Map<string, MarketSymbol>(
    prevMarkets.map((m) => [m.symbol, m])
  );
  const eligible = universeMarkets.filter(isMarketEligibleForCandleFetch);
  const toFetchSet = new Set<string>();
  const secondaryPool: string[] = [];

  for (const sym of eligible) {
    const isTarget = sym.symbol === targetSymbol;
    const prevSym = prevBySymbol.get(sym.symbol);
    const prevCandles = timeframeChanged ? [] : prevSym?.candles;
    const effectiveBrokerNow =
      sym.tickTime && sym.tickTime > 1_000_000_000 ? sym.tickTime : brokerNowSec;

    if (
      timeframeChanged ||
      areMarketCandlesStale(prevCandles, timeframe, requiredBars, effectiveBrokerNow, isTarget)
    ) {
      toFetchSet.add(sym.symbol);
    } else if (!isTarget) {
      secondaryPool.push(sym.symbol);
    }
  }

  let nextRoundRobinIdx = roundRobinIdx;
  if (secondaryPool.length > 0) {
    const idx = Math.abs(roundRobinIdx) % secondaryPool.length;
    toFetchSet.add(secondaryPool[idx]);
    nextRoundRobinIdx = (idx + 1) % Math.max(1, secondaryPool.length);
  }

  return {
    symbolsToFetch: Array.from(toFetchSet),
    nextRoundRobinIdx,
  };
}
