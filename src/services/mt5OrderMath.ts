import { MarketSymbol, OrderSide } from '../types/trading';

export const SL_TP_MIN_PIPS = 1;
export const SL_TP_MAX_PIPS = 100;

export interface SlTpValidationResult {
  valid: boolean;
  errors: {
    takeProfitPips?: string;
    stopLossPips?: string;
  };
  effectiveTakeProfitPips: number;
}

export function validateSlTpSettings(
  enableTakeProfit: boolean,
  takeProfitPips: number,
  stopLossPips: number
): SlTpValidationResult {
  const errors: SlTpValidationResult['errors'] = {};

  if (
    typeof stopLossPips !== 'number' ||
    !Number.isFinite(stopLossPips) ||
    !Number.isInteger(stopLossPips) ||
    stopLossPips < SL_TP_MIN_PIPS ||
    stopLossPips > SL_TP_MAX_PIPS
  ) {
    errors.stopLossPips = `Stop Loss must be a whole number between ${SL_TP_MIN_PIPS} and ${SL_TP_MAX_PIPS} pips`;
  }

  if (enableTakeProfit) {
    if (
      typeof takeProfitPips !== 'number' ||
      !Number.isFinite(takeProfitPips) ||
      !Number.isInteger(takeProfitPips) ||
      takeProfitPips < SL_TP_MIN_PIPS ||
      takeProfitPips > SL_TP_MAX_PIPS
    ) {
      errors.takeProfitPips = `Take Profit must be a whole number between ${SL_TP_MIN_PIPS} and ${SL_TP_MAX_PIPS} pips`;
    }
  } else if (
    typeof takeProfitPips !== 'number' ||
    !Number.isFinite(takeProfitPips) ||
    !Number.isInteger(takeProfitPips) ||
    takeProfitPips < 0 ||
    takeProfitPips > SL_TP_MAX_PIPS
  ) {
    errors.takeProfitPips = `Stored Take Profit preference must be between ${SL_TP_MIN_PIPS} and ${SL_TP_MAX_PIPS} pips`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    effectiveTakeProfitPips: enableTakeProfit ? takeProfitPips : 0,
  };
}

export interface SymbolStopSpec {
  symbol: string;
  decimals: number;
  point: number;
  tickSize?: number;
  tickValue?: number;
  tickValueProfit?: number;
  contractSize?: number;
  tradeStopsLevel?: number; // in points
  pipSize?: number;
  bid?: number;
}

export interface OrderStopPricesResult {
  ok: boolean;
  error?: string;
  entryPrice: number;
  sl: number;
  tp: number;
  slPips: number;
  tpPips: number;
  pipSize: number;
}

export function resolveSymbolPipSize(spec: SymbolStopSpec): number {
  if (typeof spec.pipSize === 'number' && Number.isFinite(spec.pipSize) && spec.pipSize > 0) {
    return spec.pipSize;
  }
  const upper = String(spec.symbol || '').toUpperCase();
  if (upper.includes('BTC') || upper.includes('ETH')) {
    return spec.point > 1 ? spec.point : 1.0;
  }
  if (upper.includes('XAU') || upper.includes('XAG')) {
    if (spec.decimals === 3) return spec.point * 100;
    return spec.point * 10;
  }
  if (spec.decimals === 4 || (spec.decimals === 2 && upper.includes('JPY'))) {
    return spec.point;
  }
  return spec.point * 10;
}

export function roundVolumeToStep(
  volume: number,
  minVol = 0.01,
  maxVol = 100,
  step = 0.01
): number {
  const safeMin = minVol > 0 ? minVol : 0.01;
  const safeMax = maxVol >= safeMin ? maxVol : safeMin;
  const safeStep = step > 0 ? step : 0.01;
  const clamped = Math.min(safeMax, Math.max(safeMin, volume));
  const stepped = Math.round(clamped / safeStep) * safeStep;
  const stepStr = safeStep.toFixed(8).replace(/0+$/, '').replace(/\.$/, '');
  const dec = stepStr.includes('.') ? Math.min(6, Math.max(2, stepStr.split('.')[1].length)) : 2;
  return Number(Math.max(safeMin, Math.min(safeMax, stepped)).toFixed(dec));
}

export function normalizeBrokerPrice(price: number, tickSize: number, decimals: number): number {
  const safeTick = tickSize > 0 ? tickSize : Math.pow(10, -decimals);
  const steps = Math.round(price / safeTick);
  return Number((steps * safeTick).toFixed(decimals));
}

export function calculateOrderStopsFromPips(params: {
  side: OrderSide;
  bid: number;
  ask: number;
  stopLossPips: number;
  takeProfitPips: number;
  enableTakeProfit: boolean;
  symbolSpec: SymbolStopSpec;
}): OrderStopPricesResult {
  const { side, bid, ask, stopLossPips, takeProfitPips, enableTakeProfit, symbolSpec } = params;

  const slTpCheck = validateSlTpSettings(enableTakeProfit, takeProfitPips, stopLossPips);
  if (!slTpCheck.valid) {
    const firstError =
      slTpCheck.errors.stopLossPips ||
      slTpCheck.errors.takeProfitPips ||
      'Invalid Stop Loss / Take Profit pips configuration';
    return {
      ok: false,
      error: firstError,
      entryPrice: 0,
      sl: 0,
      tp: 0,
      slPips: stopLossPips,
      tpPips: enableTakeProfit ? takeProfitPips : 0,
      pipSize: resolveSymbolPipSize(symbolSpec),
    };
  }

  const rawEntry = side === 'BUY' ? ask : bid;
  if (!Number.isFinite(rawEntry) || rawEntry <= 0) {
    return {
      ok: false,
      error: `Invalid quote price for ${symbolSpec.symbol}`,
      entryPrice: 0,
      sl: 0,
      tp: 0,
      slPips: stopLossPips,
      tpPips: slTpCheck.effectiveTakeProfitPips,
      pipSize: resolveSymbolPipSize(symbolSpec),
    };
  }

  const tickSize =
    typeof symbolSpec.tickSize === 'number' && symbolSpec.tickSize > 0
      ? symbolSpec.tickSize
      : symbolSpec.point;
  const pipSize = resolveSymbolPipSize(symbolSpec);
  const entryPrice = normalizeBrokerPrice(rawEntry, tickSize, symbolSpec.decimals);

  const rawSl =
    side === 'BUY' ? entryPrice - stopLossPips * pipSize : entryPrice + stopLossPips * pipSize;
  const sl = normalizeBrokerPrice(rawSl, tickSize, symbolSpec.decimals);

  const effectiveTpPips = slTpCheck.effectiveTakeProfitPips;
  let tp = 0;
  if (enableTakeProfit && effectiveTpPips > 0) {
    const rawTp =
      side === 'BUY'
        ? entryPrice + effectiveTpPips * pipSize
        : entryPrice - effectiveTpPips * pipSize;
    tp = normalizeBrokerPrice(rawTp, tickSize, symbolSpec.decimals);
  }

  const stopsLevel =
    typeof symbolSpec.tradeStopsLevel === 'number' && symbolSpec.tradeStopsLevel > 0
      ? symbolSpec.tradeStopsLevel
      : 0;
  const minStopDist = stopsLevel * symbolSpec.point;
  if (minStopDist > 0) {
    if (Math.abs(entryPrice - sl) + 1e-12 < minStopDist) {
      return {
        ok: false,
        error: `Requested Stop Loss (${stopLossPips} pips) is below broker minimum stops level (${stopsLevel} points)`,
        entryPrice,
        sl,
        tp,
        slPips: stopLossPips,
        tpPips: effectiveTpPips,
        pipSize,
      };
    }
    if (tp > 0 && Math.abs(tp - entryPrice) + 1e-12 < minStopDist) {
      return {
        ok: false,
        error: `Requested Take Profit (${effectiveTpPips} pips) is below broker minimum stops level (${stopsLevel} points)`,
        entryPrice,
        sl,
        tp,
        slPips: stopLossPips,
        tpPips: effectiveTpPips,
        pipSize,
      };
    }
  }

  return {
    ok: true,
    entryPrice,
    sl,
    tp,
    slPips: stopLossPips,
    tpPips: effectiveTpPips,
    pipSize,
  };
}

export function symbolSpecFromMarket(market: MarketSymbol): SymbolStopSpec {
  const fallbackPoint =
    typeof market.point === 'number' && Number.isFinite(market.point) && market.point > 0
      ? market.point
      : market.decimals === 4
      ? market.pipSize
      : market.pipSize / 10;
  return {
    symbol: market.symbol,
    decimals: market.decimals,
    point: fallbackPoint,
    tickSize: market.tickSize && market.tickSize > 0 ? market.tickSize : fallbackPoint,
    tickValue: market.tickValue,
    tickValueProfit: market.tickValueProfit,
    contractSize: market.contractSize,
    tradeStopsLevel: market.tradeStopsLevel,
    pipSize: market.pipSize,
    bid: market.bid,
  };
}
