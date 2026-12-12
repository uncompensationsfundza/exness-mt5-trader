import {
  DataSourceMode,
  EmergencyEquityStopConfig,
  EquityGoalTargetAction,
  EquityKillSwitchConfig,
  EquityKillSwitchTargetType,
  FastProfitProtectionConfig,
  MarketSymbol,
  OpenTrade,
  OrderSide,
} from '../types/trading';

export const SL_TP_MIN_PIPS = 1;
export const SL_TP_MAX_PIPS = 100;

export const PROFIT_TARGET_BANNER_TEXT = 'PROFIT TARGET REACHED – TRADING STOPPED';
export const EMERGENCY_EQUITY_STOP_BANNER_TEXT =
  'EMERGENCY EQUITY STOP TRIGGERED – TRADING STOPPED';

export const DEFAULT_EQUITY_KILL_SWITCH: EquityKillSwitchConfig = {
  enabled: false,
  targetType: 'ACCOUNT_EQUITY',
  targetAmount: 1000,
  targetAction: 'PAUSE_NEW_ENTRIES',
  baselineEquity: null,
  triggered: false,
  triggeredAt: null,
  triggeredEquity: null,
  triggeredReason: null,
};

export const DEFAULT_EMERGENCY_EQUITY_STOP: EmergencyEquityStopConfig = {
  enabled: false,
  stopBelowEquity: 250,
  triggered: false,
  triggeredAt: null,
  triggeredEquity: null,
  triggeredReason: null,
};

export const DEFAULT_FAST_PROFIT_PROTECTION: FastProfitProtectionConfig = {
  enableQuickTakeProfit: false,
  quickProfitPips: 10,
  enableTrailingProfit: false,
  trailingActivationPips: 15,
  trailingDistancePips: 8,
  enableBreakEven: false,
  breakEvenActivationPips: 10,
};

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

export interface EquityKillSwitchValidation {
  valid: boolean;
  errors: {
    targetType?: string;
    targetAmount?: string;
    targetAction?: string;
  };
  normalized: EquityKillSwitchConfig;
}

export function validateEquityKillSwitchConfig(raw: unknown): EquityKillSwitchValidation {
  const defaults: EquityKillSwitchConfig = { ...DEFAULT_EQUITY_KILL_SWITCH };
  const errors: EquityKillSwitchValidation['errors'] = {};

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: true, errors, normalized: defaults };
  }

  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : defaults.enabled;

  let targetType: EquityKillSwitchTargetType = defaults.targetType;
  if (obj.targetType === 'ACCOUNT_EQUITY' || obj.targetType === 'PROFIT_TARGET') {
    targetType = obj.targetType;
  } else if (obj.targetType !== undefined) {
    errors.targetType = 'Equity Goal target type must be ACCOUNT_EQUITY or PROFIT_TARGET';
  }

  let targetAction: EquityGoalTargetAction = defaults.targetAction ?? 'PAUSE_NEW_ENTRIES';
  if (obj.targetAction === 'PAUSE_NEW_ENTRIES' || obj.targetAction === 'CLOSE_BOT_POSITIONS') {
    targetAction = obj.targetAction;
  } else if (obj.targetAction !== undefined) {
    errors.targetAction = 'Target action must be PAUSE_NEW_ENTRIES or CLOSE_BOT_POSITIONS';
  }

  let targetAmount = defaults.targetAmount;
  if (obj.targetAmount !== undefined) {
    if (typeof obj.targetAmount === 'number' && Number.isFinite(obj.targetAmount) && obj.targetAmount > 0) {
      targetAmount = Number(obj.targetAmount.toFixed(2));
    } else {
      errors.targetAmount = 'Target amount must be a positive monetary value';
      if (typeof obj.targetAmount === 'number' && Number.isFinite(obj.targetAmount)) {
        targetAmount = obj.targetAmount;
      }
    }
  }

  let baselineEquity: number | null = defaults.baselineEquity;
  if (obj.baselineEquity === null) {
    baselineEquity = null;
  } else if (typeof obj.baselineEquity === 'number' && Number.isFinite(obj.baselineEquity)) {
    baselineEquity = Number(obj.baselineEquity.toFixed(2));
  }

  const triggered = typeof obj.triggered === 'boolean' ? obj.triggered : false;
  const triggeredAt =
    typeof obj.triggeredAt === 'string' && obj.triggeredAt.trim().length > 0
      ? obj.triggeredAt.trim()
      : null;
  const triggeredEquity =
    typeof obj.triggeredEquity === 'number' && Number.isFinite(obj.triggeredEquity)
      ? Number(obj.triggeredEquity.toFixed(2))
      : null;
  const triggeredReason =
    typeof obj.triggeredReason === 'string' && obj.triggeredReason.trim().length > 0
      ? obj.triggeredReason.trim()
      : null;

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      enabled,
      targetType,
      targetAmount,
      targetAction,
      baselineEquity,
      triggered,
      triggeredAt,
      triggeredEquity,
      triggeredReason,
    },
  };
}

export interface EquitySnapshotInput {
  dataSourceMode: DataSourceMode;
  mt5Connected: boolean;
  equity: number | null | undefined;
}

export interface EquityKillSwitchEvaluation {
  enabled: boolean;
  triggered: boolean;
  targetType: EquityKillSwitchTargetType;
  targetAmount: number;
  baselineEquity: number | null;
  currentEquity: number | null;
  targetEquityEquivalent: number | null;
  currentProfit: number | null;
  remainingAmount: number | null;
  reachedNow: boolean;
  failSafeBlocked: boolean;
  canExecuteAutoTrade: boolean;
  statusMessage: string | null;
}

export function evaluateEquityKillSwitch(
  config: EquityKillSwitchConfig,
  snapshot: EquitySnapshotInput
): EquityKillSwitchEvaluation {
  const rawEquity = snapshot.equity;
  const equityAvailable =
    typeof rawEquity === 'number' &&
    Number.isFinite(rawEquity) &&
    (snapshot.dataSourceMode !== 'LIVE_MT5' || snapshot.mt5Connected);
  const currentEquity = equityAvailable ? Number(rawEquity.toFixed(2)) : null;

  const hasRecordedBaseline =
    config.baselineEquity !== null && Number.isFinite(config.baselineEquity);
  const baselineEquity = hasRecordedBaseline
    ? Number((config.baselineEquity as number).toFixed(2))
    : null;

  const targetEquityEquivalent =
    config.targetType === 'ACCOUNT_EQUITY'
      ? Number(config.targetAmount.toFixed(2))
      : baselineEquity !== null
      ? Number((baselineEquity + config.targetAmount).toFixed(2))
      : currentEquity !== null && !config.enabled
      ? Number((currentEquity + config.targetAmount).toFixed(2))
      : null;

  const currentProfit =
    currentEquity !== null && baselineEquity !== null
      ? Number((currentEquity - baselineEquity).toFixed(2))
      : null;

  let remainingAmount: number | null = null;
  if (config.targetType === 'ACCOUNT_EQUITY') {
    if (currentEquity !== null) {
      remainingAmount = Math.max(0, Number((config.targetAmount - currentEquity).toFixed(2)));
    }
  } else if (currentProfit !== null) {
    remainingAmount = Math.max(0, Number((config.targetAmount - currentProfit).toFixed(2)));
  } else if (!config.enabled) {
    remainingAmount = Number(config.targetAmount.toFixed(2));
  }

  // Latched trigger always blocks automatic trading until explicit manual reset
  if (config.triggered) {
    return {
      enabled: config.enabled,
      triggered: true,
      targetType: config.targetType,
      targetAmount: config.targetAmount,
      baselineEquity,
      currentEquity,
      targetEquityEquivalent,
      currentProfit,
      remainingAmount: 0,
      reachedNow: false,
      failSafeBlocked: false,
      canExecuteAutoTrade: false,
      statusMessage: PROFIT_TARGET_BANNER_TEXT,
    };
  }

  if (!config.enabled) {
    return {
      enabled: false,
      triggered: false,
      targetType: config.targetType,
      targetAmount: config.targetAmount,
      baselineEquity,
      currentEquity,
      targetEquityEquivalent,
      currentProfit,
      remainingAmount,
      reachedNow: false,
      failSafeBlocked: false,
      canExecuteAutoTrade: true,
      statusMessage: null,
    };
  }

  // Fail-safe: when kill-switch is enabled, unavailability of verified account equity blocks new auto trades
  if (currentEquity === null) {
    return {
      enabled: true,
      triggered: false,
      targetType: config.targetType,
      targetAmount: config.targetAmount,
      baselineEquity,
      currentEquity: null,
      targetEquityEquivalent,
      currentProfit: null,
      remainingAmount: null,
      reachedNow: false,
      failSafeBlocked: true,
      canExecuteAutoTrade: false,
      statusMessage:
        'MT5 account equity unavailable — Auto-Trade paused until equity protection can be verified.',
    };
  }

  // Fail-safe: Profit Target requires a recorded activation baseline equity before evaluating gain
  if (config.targetType === 'PROFIT_TARGET' && baselineEquity === null) {
    return {
      enabled: true,
      triggered: false,
      targetType: config.targetType,
      targetAmount: config.targetAmount,
      baselineEquity: null,
      currentEquity,
      targetEquityEquivalent: Number((currentEquity + config.targetAmount).toFixed(2)),
      currentProfit: null,
      remainingAmount: Number(config.targetAmount.toFixed(2)),
      reachedNow: false,
      failSafeBlocked: true,
      canExecuteAutoTrade: false,
      statusMessage:
        'Recording activation baseline equity for Profit Target — Auto-Trade paused until baseline is saved.',
    };
  }

  if (!Number.isFinite(config.targetAmount) || config.targetAmount <= 0) {
    return {
      enabled: true,
      triggered: false,
      targetType: config.targetType,
      targetAmount: config.targetAmount,
      baselineEquity,
      currentEquity,
      targetEquityEquivalent,
      currentProfit,
      remainingAmount: null,
      reachedNow: false,
      failSafeBlocked: true,
      canExecuteAutoTrade: false,
      statusMessage: 'Invalid kill-switch target amount — Auto-Trade blocked until corrected.',
    };
  }

  const reachedNow =
    config.targetType === 'ACCOUNT_EQUITY'
      ? currentEquity >= config.targetAmount
      : currentProfit !== null && currentProfit >= config.targetAmount;

  if (reachedNow) {
    return {
      enabled: true,
      triggered: false,
      targetType: config.targetType,
      targetAmount: config.targetAmount,
      baselineEquity,
      currentEquity,
      targetEquityEquivalent,
      currentProfit,
      remainingAmount: 0,
      reachedNow: true,
      failSafeBlocked: false,
      canExecuteAutoTrade: false,
      statusMessage: PROFIT_TARGET_BANNER_TEXT,
    };
  }

  return {
    enabled: true,
    triggered: false,
    targetType: config.targetType,
    targetAmount: config.targetAmount,
    baselineEquity,
    currentEquity,
    targetEquityEquivalent,
    currentProfit,
    remainingAmount,
    reachedNow: false,
    failSafeBlocked: false,
    canExecuteAutoTrade: true,
    statusMessage: null,
  };
}

export function captureKillSwitchBaselineIfMissing(
  config: EquityKillSwitchConfig,
  currentEquity: number | null
): EquityKillSwitchConfig {
  if (
    !config.enabled ||
    config.triggered ||
    config.baselineEquity !== null ||
    currentEquity === null ||
    !Number.isFinite(currentEquity)
  ) {
    return config;
  }
  return {
    ...config,
    baselineEquity: Number(currentEquity.toFixed(2)),
  };
}

export function triggerEquityKillSwitchState(
  config: EquityKillSwitchConfig,
  equityAtTrigger: number,
  triggeredAtIso = new Date().toISOString()
): EquityKillSwitchConfig {
  const roundedEquity = Number(equityAtTrigger.toFixed(2));
  const baseline =
    config.baselineEquity !== null && Number.isFinite(config.baselineEquity)
      ? config.baselineEquity
      : roundedEquity;
  const reason =
    config.targetType === 'ACCOUNT_EQUITY'
      ? `${PROFIT_TARGET_BANNER_TEXT} (Equity $${roundedEquity.toFixed(2)} >= Target $${config.targetAmount.toFixed(2)})`
      : `${PROFIT_TARGET_BANNER_TEXT} (Profit $${(roundedEquity - baseline).toFixed(2)} >= Target $${config.targetAmount.toFixed(2)})`;

  return {
    ...config,
    triggered: true,
    triggeredAt: triggeredAtIso,
    triggeredEquity: roundedEquity,
    triggeredReason: reason,
  };
}

export function resetEquityKillSwitchState(
  config: EquityKillSwitchConfig,
  currentEquity: number | null
): EquityKillSwitchConfig {
  return {
    ...config,
    baselineEquity:
      currentEquity !== null && Number.isFinite(currentEquity)
        ? Number(currentEquity.toFixed(2))
        : null,
    triggered: false,
    triggeredAt: null,
    triggeredEquity: null,
    triggeredReason: null,
  };
}

/**
 * Allows the user to enable/disable, edit, raise, lower, change action, or set a new
 * Equity Goal at ANY time (including after a target was reached) without permanently
 * locking trading.
 */
export function updateEquityGoalAndRearm(
  config: EquityKillSwitchConfig,
  patch: Partial<
    Pick<EquityKillSwitchConfig, 'enabled' | 'targetType' | 'targetAmount' | 'targetAction'>
  > & {
    rearm?: boolean;
    resetBaseline?: boolean;
  },
  currentEquity: number | null
): EquityKillSwitchConfig {
  const nextEnabled = patch.enabled !== undefined ? patch.enabled : config.enabled;
  const nextType = patch.targetType !== undefined ? patch.targetType : config.targetType;
  const nextAmount =
    patch.targetAmount !== undefined && Number.isFinite(patch.targetAmount) && patch.targetAmount > 0
      ? Number(patch.targetAmount.toFixed(2))
      : config.targetAmount;
  const nextAction =
    patch.targetAction !== undefined
      ? patch.targetAction
      : (config.targetAction ?? 'PAUSE_NEW_ENTRIES');

  const changedTarget =
    patch.targetAmount !== undefined ||
    patch.targetType !== undefined ||
    patch.enabled !== undefined ||
    patch.rearm === true;

  const shouldClearTrigger = changedTarget || patch.resetBaseline === true;

  let nextBaseline = config.baselineEquity;
  if (patch.enabled === false) {
    nextBaseline = null;
  } else if (
    patch.resetBaseline ||
    (config.triggered && shouldClearTrigger && nextType === 'PROFIT_TARGET') ||
    (nextEnabled && nextType === 'PROFIT_TARGET' && (nextBaseline === null || patch.targetType === 'PROFIT_TARGET'))
  ) {
    nextBaseline =
      currentEquity !== null && Number.isFinite(currentEquity)
        ? Number(currentEquity.toFixed(2))
        : null;
  }

  return {
    ...config,
    enabled: nextEnabled,
    targetType: nextType,
    targetAmount: nextAmount,
    targetAction: nextAction,
    baselineEquity: nextBaseline,
    triggered: shouldClearTrigger ? false : config.triggered,
    triggeredAt: shouldClearTrigger ? null : config.triggeredAt,
    triggeredEquity: shouldClearTrigger ? null : config.triggeredEquity,
    triggeredReason: shouldClearTrigger ? null : config.triggeredReason,
  };
}

export function isBotManagedTrade(trade: Pick<OpenTrade, 'source'>): boolean {
  return trade.source === 'AUTO';
}

export interface EmergencyEquityStopValidation {
  valid: boolean;
  errors: {
    stopBelowEquity?: string;
  };
  normalized: EmergencyEquityStopConfig;
}

export function validateEmergencyEquityStopConfig(raw: unknown): EmergencyEquityStopValidation {
  const defaults: EmergencyEquityStopConfig = { ...DEFAULT_EMERGENCY_EQUITY_STOP };
  const errors: EmergencyEquityStopValidation['errors'] = {};

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: true, errors, normalized: defaults };
  }

  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : defaults.enabled;

  let stopBelowEquity = defaults.stopBelowEquity;
  if (obj.stopBelowEquity !== undefined) {
    if (
      typeof obj.stopBelowEquity === 'number' &&
      Number.isFinite(obj.stopBelowEquity) &&
      obj.stopBelowEquity >= 0
    ) {
      stopBelowEquity = Number(obj.stopBelowEquity.toFixed(2));
    } else {
      errors.stopBelowEquity = 'Emergency stop floor must be a non-negative monetary value';
      if (typeof obj.stopBelowEquity === 'number' && Number.isFinite(obj.stopBelowEquity)) {
        stopBelowEquity = obj.stopBelowEquity;
      }
    }
  }

  const triggered = typeof obj.triggered === 'boolean' ? obj.triggered : false;
  const triggeredAt =
    typeof obj.triggeredAt === 'string' && obj.triggeredAt.trim().length > 0
      ? obj.triggeredAt.trim()
      : null;
  const triggeredEquity =
    typeof obj.triggeredEquity === 'number' && Number.isFinite(obj.triggeredEquity)
      ? Number(obj.triggeredEquity.toFixed(2))
      : null;
  const triggeredReason =
    typeof obj.triggeredReason === 'string' && obj.triggeredReason.trim().length > 0
      ? obj.triggeredReason.trim()
      : null;

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      enabled,
      stopBelowEquity,
      triggered,
      triggeredAt,
      triggeredEquity,
      triggeredReason,
    },
  };
}

export interface EmergencyEquityStopEvaluation {
  enabled: boolean;
  triggered: boolean;
  stopBelowEquity: number;
  currentEquity: number | null;
  reachedNow: boolean;
  canExecuteAutoTrade: boolean;
  statusMessage: string | null;
}

export function evaluateEmergencyEquityStop(
  config: EmergencyEquityStopConfig,
  snapshot: EquitySnapshotInput
): EmergencyEquityStopEvaluation {
  const rawEquity = snapshot.equity;
  const equityAvailable =
    typeof rawEquity === 'number' &&
    Number.isFinite(rawEquity) &&
    (snapshot.dataSourceMode !== 'LIVE_MT5' || snapshot.mt5Connected);
  const currentEquity = equityAvailable ? Number(rawEquity.toFixed(2)) : null;

  if (config.triggered) {
    return {
      enabled: config.enabled,
      triggered: true,
      stopBelowEquity: config.stopBelowEquity,
      currentEquity,
      reachedNow: false,
      canExecuteAutoTrade: false,
      statusMessage: config.triggeredReason || EMERGENCY_EQUITY_STOP_BANNER_TEXT,
    };
  }

  if (!config.enabled) {
    return {
      enabled: false,
      triggered: false,
      stopBelowEquity: config.stopBelowEquity,
      currentEquity,
      reachedNow: false,
      canExecuteAutoTrade: true,
      statusMessage: null,
    };
  }

  if (currentEquity === null) {
    return {
      enabled: true,
      triggered: false,
      stopBelowEquity: config.stopBelowEquity,
      currentEquity: null,
      reachedNow: false,
      canExecuteAutoTrade: true,
      statusMessage: null,
    };
  }

  const reachedNow = currentEquity <= config.stopBelowEquity;
  return {
    enabled: true,
    triggered: false,
    stopBelowEquity: config.stopBelowEquity,
    currentEquity,
    reachedNow,
    canExecuteAutoTrade: !reachedNow,
    statusMessage: reachedNow ? EMERGENCY_EQUITY_STOP_BANNER_TEXT : null,
  };
}

export function triggerEmergencyEquityStopState(
  config: EmergencyEquityStopConfig,
  equityAtTrigger: number,
  triggeredAtIso = new Date().toISOString()
): EmergencyEquityStopConfig {
  const roundedEquity = Number(equityAtTrigger.toFixed(2));
  return {
    ...config,
    triggered: true,
    triggeredAt: triggeredAtIso,
    triggeredEquity: roundedEquity,
    triggeredReason: `${EMERGENCY_EQUITY_STOP_BANNER_TEXT} (Equity ${roundedEquity.toFixed(2)} <= Floor ${config.stopBelowEquity.toFixed(2)})`,
  };
}

export function resetEmergencyEquityStopState(
  config: EmergencyEquityStopConfig
): EmergencyEquityStopConfig {
  return {
    ...config,
    triggered: false,
    triggeredAt: null,
    triggeredEquity: null,
    triggeredReason: null,
  };
}

export interface FastProfitProtectionValidation {
  valid: boolean;
  errors: {
    quickProfitPips?: string;
    trailingActivationPips?: string;
    trailingDistancePips?: string;
    breakEvenActivationPips?: string;
  };
  normalized: FastProfitProtectionConfig;
}

function validateWholePipsField(val: unknown, label: string): { valid: boolean; error?: string; value?: number } {
  if (
    typeof val !== 'number' ||
    !Number.isFinite(val) ||
    !Number.isInteger(val) ||
    val < SL_TP_MIN_PIPS ||
    val > SL_TP_MAX_PIPS
  ) {
    return {
      valid: false,
      error: `${label} must be a whole number between ${SL_TP_MIN_PIPS} and ${SL_TP_MAX_PIPS} pips`,
    };
  }
  return { valid: true, value: val };
}

export function validateFastProfitProtectionConfig(raw: unknown): FastProfitProtectionValidation {
  const defaults = { ...DEFAULT_FAST_PROFIT_PROTECTION };
  const errors: FastProfitProtectionValidation['errors'] = {};

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: true, errors, normalized: defaults };
  }

  const obj = raw as Record<string, unknown>;
  const enableQuickTakeProfit =
    typeof obj.enableQuickTakeProfit === 'boolean'
      ? obj.enableQuickTakeProfit
      : defaults.enableQuickTakeProfit;
  const enableTrailingProfit =
    typeof obj.enableTrailingProfit === 'boolean'
      ? obj.enableTrailingProfit
      : defaults.enableTrailingProfit;
  const enableBreakEven =
    typeof obj.enableBreakEven === 'boolean' ? obj.enableBreakEven : defaults.enableBreakEven;

  let quickProfitPips = defaults.quickProfitPips;
  if (obj.quickProfitPips !== undefined) {
    const chk = validateWholePipsField(obj.quickProfitPips, 'Quick Profit Target');
    if (chk.valid && chk.value !== undefined) {
      quickProfitPips = chk.value;
    } else {
      errors.quickProfitPips = chk.error;
      if (typeof obj.quickProfitPips === 'number' && Number.isFinite(obj.quickProfitPips)) {
        quickProfitPips = obj.quickProfitPips;
      }
    }
  }

  let trailingActivationPips = defaults.trailingActivationPips;
  if (obj.trailingActivationPips !== undefined) {
    const chk = validateWholePipsField(obj.trailingActivationPips, 'Trailing Activation');
    if (chk.valid && chk.value !== undefined) {
      trailingActivationPips = chk.value;
    } else {
      errors.trailingActivationPips = chk.error;
      if (typeof obj.trailingActivationPips === 'number' && Number.isFinite(obj.trailingActivationPips)) {
        trailingActivationPips = obj.trailingActivationPips;
      }
    }
  }

  let trailingDistancePips = defaults.trailingDistancePips;
  if (obj.trailingDistancePips !== undefined) {
    const chk = validateWholePipsField(obj.trailingDistancePips, 'Trailing Distance');
    if (chk.valid && chk.value !== undefined) {
      trailingDistancePips = chk.value;
    } else {
      errors.trailingDistancePips = chk.error;
      if (typeof obj.trailingDistancePips === 'number' && Number.isFinite(obj.trailingDistancePips)) {
        trailingDistancePips = obj.trailingDistancePips;
      }
    }
  }

  let breakEvenActivationPips = defaults.breakEvenActivationPips;
  if (obj.breakEvenActivationPips !== undefined) {
    const chk = validateWholePipsField(obj.breakEvenActivationPips, 'Break-Even Activation');
    if (chk.valid && chk.value !== undefined) {
      breakEvenActivationPips = chk.value;
    } else {
      errors.breakEvenActivationPips = chk.error;
      if (typeof obj.breakEvenActivationPips === 'number' && Number.isFinite(obj.breakEvenActivationPips)) {
        breakEvenActivationPips = obj.breakEvenActivationPips;
      }
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      enableQuickTakeProfit,
      quickProfitPips,
      enableTrailingProfit,
      trailingActivationPips,
      trailingDistancePips,
      enableBreakEven,
      breakEvenActivationPips,
    },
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

export function calculatePipMoneyPerLot(spec: SymbolStopSpec): number {
  const pipSize = resolveSymbolPipSize(spec);
  const tickSize = spec.tickSize && spec.tickSize > 0 ? spec.tickSize : spec.point;
  const tickValue =
    spec.tickValueProfit && spec.tickValueProfit > 0
      ? spec.tickValueProfit
      : spec.tickValue && spec.tickValue > 0
      ? spec.tickValue
      : 0;

  if (tickValue > 0 && tickSize > 0) {
    return (pipSize / tickSize) * tickValue;
  }

  if (spec.contractSize && spec.contractSize > 0) {
    const upper = spec.symbol.toUpperCase();
    const raw = pipSize * spec.contractSize;
    if (upper.startsWith('USD') && !upper.includes('XAU') && spec.bid && spec.bid > 0) {
      return raw / spec.bid;
    }
    return raw;
  }

  return 10;
}

export function calculateQuickProfitTargetMoney(
  lots: number,
  quickProfitPips: number,
  spec: SymbolStopSpec
): number {
  if (!Number.isFinite(lots) || lots <= 0 || !Number.isFinite(quickProfitPips) || quickProfitPips <= 0) {
    return 0;
  }
  const perLot = calculatePipMoneyPerLot(spec);
  return Number((quickProfitPips * perLot * lots).toFixed(2));
}

export function calculateBreakEvenSlPrice(params: {
  side: OrderSide;
  entryPrice: number;
  lots: number;
  swap: number;
  commission: number;
  spec: SymbolStopSpec;
}): number {
  const { side, entryPrice, lots, swap, commission, spec } = params;
  const pipSize = resolveSymbolPipSize(spec);
  const tickSize = spec.tickSize && spec.tickSize > 0 ? spec.tickSize : spec.point;
  const pipMoneyPerLot = calculatePipMoneyPerLot(spec);
  const tickVal =
    spec.tickValueProfit && spec.tickValueProfit > 0
      ? spec.tickValueProfit
      : spec.tickValue && spec.tickValue > 0
      ? spec.tickValue
      : pipMoneyPerLot > 0 && pipSize > 0
      ? (pipMoneyPerLot / pipSize) * tickSize
      : 0;

  const moneyPerPriceUnit = tickVal > 0 && tickSize > 0 && lots > 0 ? (tickVal / tickSize) * lots : 0;
  const netCostsMoney = Math.max(0, -(swap + commission));
  const costOffset = netCostsMoney > 0 && moneyPerPriceUnit > 0 ? netCostsMoney / moneyPerPriceUnit : 0;

  if (side === 'BUY') {
    const raw = entryPrice + costOffset;
    if (costOffset > 0) {
      const steps = Math.ceil(raw / tickSize - 1e-9);
      return Number((steps * tickSize).toFixed(spec.decimals));
    }
    return normalizeBrokerPrice(raw, tickSize, spec.decimals);
  }

  const raw = entryPrice - costOffset;
  if (costOffset > 0) {
    const steps = Math.floor(raw / tickSize + 1e-9);
    return Number((steps * tickSize).toFixed(spec.decimals));
  }
  return normalizeBrokerPrice(raw, tickSize, spec.decimals);
}

export type FastProfitProtectionDecision =
  | {
      action: 'NOOP';
      netFloatingProfit: number;
      targetProfitMoney: number | null;
      reason?: string;
    }
  | {
      action: 'CLOSE_QUICK_TP';
      netFloatingProfit: number;
      targetProfitMoney: number;
      reason: string;
    }
  | {
      action: 'MODIFY_SL';
      nextSl: number;
      keepTp: number;
      netFloatingProfit: number;
      reason: string;
      mechanism: 'BREAK_EVEN' | 'TRAILING' | 'BREAK_EVEN_AND_TRAILING';
    }
  | {
      action: 'BLOCKED_STOPS_LEVEL';
      netFloatingProfit: number;
      reason: string;
    };

export function evaluatePositionFastProfitProtection(params: {
  trade: OpenTrade;
  market: MarketSymbol;
  config: FastProfitProtectionConfig;
}): FastProfitProtectionDecision {
  const { trade, market, config } = params;
  const netFloatingProfit =
    typeof trade.netProfit === 'number' && Number.isFinite(trade.netProfit)
      ? Number(trade.netProfit.toFixed(2))
      : Number((trade.profit + (trade.swap ?? 0) + (trade.commission ?? 0)).toFixed(2));

  if (
    !config.enableQuickTakeProfit &&
    !config.enableTrailingProfit &&
    !config.enableBreakEven
  ) {
    return { action: 'NOOP', netFloatingProfit, targetProfitMoney: null };
  }

  const spec = symbolSpecFromMarket(market);
  const pipSize = resolveSymbolPipSize(spec);
  const tickSize = spec.tickSize && spec.tickSize > 0 ? spec.tickSize : spec.point;
  const closeMarketPrice = trade.type === 'BUY' ? market.bid : market.ask;
  if (!Number.isFinite(closeMarketPrice) || closeMarketPrice <= 0 || trade.entryPrice <= 0) {
    return {
      action: 'NOOP',
      netFloatingProfit,
      targetProfitMoney: null,
      reason: 'Live quote unavailable for position protection',
    };
  }

  const targetProfitMoney = config.enableQuickTakeProfit
    ? calculateQuickProfitTargetMoney(trade.lots, config.quickProfitPips, spec)
    : null;

  // 1. Quick Take Profit: compare actual MT5 net floating profit against symbol-exact target
  const favorableMove =
    trade.type === 'BUY'
      ? closeMarketPrice - trade.entryPrice
      : trade.entryPrice - closeMarketPrice;

  if (
    config.enableQuickTakeProfit &&
    targetProfitMoney !== null &&
    targetProfitMoney > 0 &&
    netFloatingProfit + 1e-9 >= targetProfitMoney &&
    favorableMove > 0
  ) {
    return {
      action: 'CLOSE_QUICK_TP',
      netFloatingProfit,
      targetProfitMoney,
      reason: `Quick Take Profit reached (${netFloatingProfit.toFixed(2)} >= ${targetProfitMoney.toFixed(
        2
      )} for ${config.quickProfitPips} pips on ${trade.symbol})`,
    };
  }

  // 2. Break-Even & Trailing Stop Loss protection (choose most protective without ever worsening SL)
  let beCandidate: number | null = null;
  let trailCandidate: number | null = null;

  if (config.enableBreakEven) {
    const beTriggerMove = config.breakEvenActivationPips * pipSize;
    if (favorableMove + 1e-12 >= beTriggerMove && netFloatingProfit > 0) {
      beCandidate = calculateBreakEvenSlPrice({
        side: trade.type,
        entryPrice: trade.entryPrice,
        lots: trade.lots,
        swap: trade.swap ?? 0,
        commission: trade.commission ?? 0,
        spec,
      });
    }
  }

  if (config.enableTrailingProfit) {
    const trailTriggerMove = config.trailingActivationPips * pipSize;
    if (favorableMove + 1e-12 >= trailTriggerMove && netFloatingProfit > 0) {
      const rawTrail =
        trade.type === 'BUY'
          ? closeMarketPrice - config.trailingDistancePips * pipSize
          : closeMarketPrice + config.trailingDistancePips * pipSize;
      trailCandidate = normalizeBrokerPrice(rawTrail, tickSize, spec.decimals);
    }
  }

  let bestSl: number | null = null;
  let mechanism: 'BREAK_EVEN' | 'TRAILING' | 'BREAK_EVEN_AND_TRAILING' | null = null;

  if (beCandidate !== null && trailCandidate !== null) {
    if (trade.type === 'BUY') {
      bestSl = Math.max(beCandidate, trailCandidate);
    } else {
      bestSl = Math.min(beCandidate, trailCandidate);
    }
    mechanism = 'BREAK_EVEN_AND_TRAILING';
  } else if (trailCandidate !== null) {
    bestSl = trailCandidate;
    mechanism = 'TRAILING';
  } else if (beCandidate !== null) {
    bestSl = beCandidate;
    mechanism = 'BREAK_EVEN';
  }

  if (bestSl === null || mechanism === null || bestSl <= 0) {
    return { action: 'NOOP', netFloatingProfit, targetProfitMoney };
  }

  // Strictly enforce never moving SL backwards or worsening existing SL
  const existingSl = trade.sl;
  const eps = tickSize * 0.5;
  if (existingSl > 0) {
    if (trade.type === 'BUY' && bestSl <= existingSl + eps) {
      return { action: 'NOOP', netFloatingProfit, targetProfitMoney };
    }
    if (trade.type === 'SELL' && bestSl >= existingSl - eps) {
      return { action: 'NOOP', netFloatingProfit, targetProfitMoney };
    }
  }

  // Strictly enforce broker direction and minimum trade_stops_level distance
  const stopsLevel = spec.tradeStopsLevel && spec.tradeStopsLevel > 0 ? spec.tradeStopsLevel : 0;
  const minStopDist = Math.max(stopsLevel * spec.point, tickSize);

  if (trade.type === 'BUY') {
    if (bestSl >= closeMarketPrice) {
      return {
        action: 'BLOCKED_STOPS_LEVEL',
        netFloatingProfit,
        reason: `Skipped SL modify #${trade.id} (${trade.symbol}): target SL ${bestSl.toFixed(
          spec.decimals
        )} is not below current bid ${closeMarketPrice.toFixed(spec.decimals)}`,
      };
    }
    if (closeMarketPrice - bestSl + 1e-12 < minStopDist) {
      return {
        action: 'BLOCKED_STOPS_LEVEL',
        netFloatingProfit,
        reason: `Skipped SL modify #${trade.id} (${trade.symbol}): ${bestSl.toFixed(
          spec.decimals
        )} violates broker minimum stops level (${stopsLevel} points)`,
      };
    }
  } else {
    if (bestSl <= closeMarketPrice) {
      return {
        action: 'BLOCKED_STOPS_LEVEL',
        netFloatingProfit,
        reason: `Skipped SL modify #${trade.id} (${trade.symbol}): target SL ${bestSl.toFixed(
          spec.decimals
        )} is not above current ask ${closeMarketPrice.toFixed(spec.decimals)}`,
      };
    }
    if (bestSl - closeMarketPrice + 1e-12 < minStopDist) {
      return {
        action: 'BLOCKED_STOPS_LEVEL',
        netFloatingProfit,
        reason: `Skipped SL modify #${trade.id} (${trade.symbol}): ${bestSl.toFixed(
          spec.decimals
        )} violates broker minimum stops level (${stopsLevel} points)`,
      };
    }
  }

  return {
    action: 'MODIFY_SL',
    nextSl: bestSl,
    keepTp: trade.tp,
    netFloatingProfit,
    mechanism,
    reason:
      mechanism === 'TRAILING'
        ? `Trailing Profit Protection moved ${trade.type} #${trade.id} (${trade.symbol}) SL to ${bestSl.toFixed(
            spec.decimals
          )}`
        : mechanism === 'BREAK_EVEN'
        ? `Break-Even Protection moved ${trade.type} #${trade.id} (${trade.symbol}) SL to ${bestSl.toFixed(
            spec.decimals
          )}`
        : `Profit Protection (BE + Trailing) moved ${trade.type} #${trade.id} (${trade.symbol}) SL to ${bestSl.toFixed(
            spec.decimals
          )}`,
  };
}
