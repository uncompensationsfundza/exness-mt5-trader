import {
  AccountMarginMode,
  BasketExitPolicy,
  ClosedTrade,
  DataSourceMode,
  HedgeBasket,
  HedgeLegRecord,
  HedgeStatusState,
  ImmediateHedgeConfig,
  MarketSymbol,
  OpenTrade,
  OrderSide,
  OrphanHedgeAction,
} from '../types/trading';
import {
  APPROVED_INSTRUMENT_BASES,
  resolveApprovedInstrumentBase,
  symbolsMatchCanonical,
} from './instrumentUniverse';
import { resolveSymbolPipSize } from './riskProtection';
import {
  computeSymbolSpreadPoints,
  resolveEffectiveMaxSpreadPoints,
} from './trendPullbackStrategy';
import type { PersistedBotTradeRecord } from './botTradeRegistry';

export const OBSERVATION_MIN_SECONDS = 5;
export const OBSERVATION_MAX_SECONDS = 10;
export const DEFAULT_OBSERVATION_SECONDS = 5;
export const MIN_HEDGE_RATIO = 0.05;
export const MAX_HEDGE_RATIO = 1.0;
export const DEFAULT_HEDGE_RATIO = 0.5;
export const MAX_HEDGES_PER_POSITION_CAP = 3;
export const MAX_HEDGE_RETRY_LIMIT = 5;

export const BOT_AUTO_COMMENT = 'ExnessMT5Trader-AUTO';
export const BOT_MANUAL_COMMENT = 'ExnessMT5Trader-MANUAL';
export const BOT_HEDGE_COMMENT_PREFIX = 'MT5Trader-HEDGE-';

export const DEFAULT_ADVERSE_TRIGGER_PIPS_BY_BASE: Record<string, number> = {
  EURUSD: 8,
  USDJPY: 8,
  GBPUSD: 10,
  AUDUSD: 8,
  USDCAD: 8,
  XAUUSD: 15,
  BTCUSD: 150,
  ETHUSD: 12,
};

export const VALID_BASKET_EXIT_POLICIES: readonly BasketExitPolicy[] = [
  'CLOSE_ALL',
  'CLOSE_ORIGINAL_FIRST',
  'CLOSE_HEDGE_FIRST',
];

export const VALID_ORPHAN_HEDGE_ACTIONS: readonly OrphanHedgeAction[] = [
  'CLOSE_IMMEDIATELY',
  'KEEP_OPEN',
];

export const DEFAULT_IMMEDIATE_HEDGE_CONFIG: ImmediateHedgeConfig = {
  enabled: false,
  observationSeconds: DEFAULT_OBSERVATION_SECONDS,
  adverseTriggerPipsByBase: { ...DEFAULT_ADVERSE_TRIGGER_PIPS_BY_BASE },
  hedgeRatio: DEFAULT_HEDGE_RATIO,
  maxHedgesPerPosition: 1,
  maxTotalOpenPositions: 10,
  maxSpreadPoints: 30,
  minFreeMargin: 50,
  retryLimit: 2,
  basketNetProfitTarget: 2.5,
  basketExitPolicy: 'CLOSE_ALL',
  enableMaxBasketLoss: true,
  maxBasketLoss: 50,
  orphanHedgeAction: 'CLOSE_IMMEDIATELY',
};

export function createDefaultImmediateHedgeConfig(): ImmediateHedgeConfig {
  return {
    ...DEFAULT_IMMEDIATE_HEDGE_CONFIG,
    adverseTriggerPipsByBase: { ...DEFAULT_ADVERSE_TRIGGER_PIPS_BY_BASE },
  };
}

export function formatHedgeStatusLabel(status: HedgeStatusState): string {
  switch (status) {
    case 'MONITORING_ORIGINAL':
      return 'Monitoring original position';
    case 'ADVERSE_DETECTED':
      return 'Adverse movement detected';
    case 'HEDGE_SUBMITTED':
      return 'Hedge order submitted';
    case 'HEDGE_CONFIRMED':
      return 'Hedge confirmed';
    case 'HEDGE_REJECTED':
      return 'Hedge rejected';
    case 'BASKET_ACTIVE':
      return 'Basket management active';
    case 'BASKET_CLOSED':
      return 'Basket closed';
  }
}

export interface ImmediateHedgeValidation {
  valid: boolean;
  errors: Record<string, string>;
  normalized: ImmediateHedgeConfig;
}

export function validateImmediateHedgeConfig(raw: unknown): ImmediateHedgeValidation {
  const defaults = createDefaultImmediateHedgeConfig();
  const errors: Record<string, string> = {};

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: true, errors, normalized: defaults };
  }

  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : defaults.enabled;

  let observationSeconds = defaults.observationSeconds;
  if (obj.observationSeconds !== undefined) {
    if (
      typeof obj.observationSeconds === 'number' &&
      Number.isFinite(obj.observationSeconds) &&
      obj.observationSeconds >= OBSERVATION_MIN_SECONDS &&
      obj.observationSeconds <= OBSERVATION_MAX_SECONDS
    ) {
      observationSeconds = Number(obj.observationSeconds.toFixed(1));
    } else {
      errors.observationSeconds = `Observation period must be between ${OBSERVATION_MIN_SECONDS} and ${OBSERVATION_MAX_SECONDS} seconds`;
      if (typeof obj.observationSeconds === 'number' && Number.isFinite(obj.observationSeconds)) {
        observationSeconds = obj.observationSeconds;
      }
    }
  }

  const adverseTriggerPipsByBase: Record<string, number> = {
    ...DEFAULT_ADVERSE_TRIGGER_PIPS_BY_BASE,
  };
  if (
    obj.adverseTriggerPipsByBase &&
    typeof obj.adverseTriggerPipsByBase === 'object' &&
    !Array.isArray(obj.adverseTriggerPipsByBase)
  ) {
    const rawMap = obj.adverseTriggerPipsByBase as Record<string, unknown>;
    for (const base of APPROVED_INSTRUMENT_BASES) {
      const candidateVal = rawMap[base];
      if (candidateVal !== undefined) {
        if (
          typeof candidateVal === 'number' &&
          Number.isFinite(candidateVal) &&
          candidateVal > 0 &&
          candidateVal <= 50000
        ) {
          adverseTriggerPipsByBase[base] = Number(candidateVal.toFixed(2));
        } else {
          errors[`trigger_${base}`] = `${base} adverse trigger pips must be > 0`;
          if (typeof candidateVal === 'number' && Number.isFinite(candidateVal)) {
            adverseTriggerPipsByBase[base] = candidateVal;
          }
        }
      }
    }
  }

  let hedgeRatio = defaults.hedgeRatio;
  if (obj.hedgeRatio !== undefined) {
    if (
      typeof obj.hedgeRatio === 'number' &&
      Number.isFinite(obj.hedgeRatio) &&
      obj.hedgeRatio >= MIN_HEDGE_RATIO &&
      obj.hedgeRatio <= MAX_HEDGE_RATIO
    ) {
      hedgeRatio = Number(obj.hedgeRatio.toFixed(2));
    } else {
      errors.hedgeRatio = `Hedge Ratio must be between ${MIN_HEDGE_RATIO.toFixed(2)} and ${MAX_HEDGE_RATIO.toFixed(2)} (non-martingale)`;
      if (typeof obj.hedgeRatio === 'number' && Number.isFinite(obj.hedgeRatio)) {
        hedgeRatio = obj.hedgeRatio;
      }
    }
  }

  let maxHedgesPerPosition = defaults.maxHedgesPerPosition;
  if (obj.maxHedgesPerPosition !== undefined) {
    if (
      typeof obj.maxHedgesPerPosition === 'number' &&
      Number.isInteger(obj.maxHedgesPerPosition) &&
      obj.maxHedgesPerPosition >= 1 &&
      obj.maxHedgesPerPosition <= MAX_HEDGES_PER_POSITION_CAP
    ) {
      maxHedgesPerPosition = obj.maxHedgesPerPosition;
    } else {
      errors.maxHedgesPerPosition = `Max hedge positions per original must be 1–${MAX_HEDGES_PER_POSITION_CAP}`;
      if (typeof obj.maxHedgesPerPosition === 'number' && Number.isFinite(obj.maxHedgesPerPosition)) {
        maxHedgesPerPosition = obj.maxHedgesPerPosition;
      }
    }
  }

  let maxTotalOpenPositions = defaults.maxTotalOpenPositions;
  if (obj.maxTotalOpenPositions !== undefined) {
    if (
      typeof obj.maxTotalOpenPositions === 'number' &&
      Number.isInteger(obj.maxTotalOpenPositions) &&
      obj.maxTotalOpenPositions >= 2 &&
      obj.maxTotalOpenPositions <= 100
    ) {
      maxTotalOpenPositions = obj.maxTotalOpenPositions;
    } else {
      errors.maxTotalOpenPositions = 'Max total open positions must be between 2 and 100';
      if (
        typeof obj.maxTotalOpenPositions === 'number' &&
        Number.isFinite(obj.maxTotalOpenPositions)
      ) {
        maxTotalOpenPositions = obj.maxTotalOpenPositions;
      }
    }
  }

  let maxSpreadPoints = defaults.maxSpreadPoints;
  if (obj.maxSpreadPoints !== undefined) {
    if (
      typeof obj.maxSpreadPoints === 'number' &&
      Number.isInteger(obj.maxSpreadPoints) &&
      obj.maxSpreadPoints >= 1 &&
      obj.maxSpreadPoints <= 5000
    ) {
      maxSpreadPoints = obj.maxSpreadPoints;
    } else {
      errors.maxSpreadPoints = 'Max permitted spread must be between 1 and 5000 points';
      if (typeof obj.maxSpreadPoints === 'number' && Number.isFinite(obj.maxSpreadPoints)) {
        maxSpreadPoints = obj.maxSpreadPoints;
      }
    }
  }

  let minFreeMargin = defaults.minFreeMargin;
  if (obj.minFreeMargin !== undefined) {
    if (
      typeof obj.minFreeMargin === 'number' &&
      Number.isFinite(obj.minFreeMargin) &&
      obj.minFreeMargin >= 0 &&
      obj.minFreeMargin <= 1_000_000
    ) {
      minFreeMargin = Number(obj.minFreeMargin.toFixed(2));
    } else {
      errors.minFreeMargin = 'Minimum free margin must be >= 0';
      if (typeof obj.minFreeMargin === 'number' && Number.isFinite(obj.minFreeMargin)) {
        minFreeMargin = obj.minFreeMargin;
      }
    }
  }

  let retryLimit = defaults.retryLimit;
  if (obj.retryLimit !== undefined) {
    if (
      typeof obj.retryLimit === 'number' &&
      Number.isInteger(obj.retryLimit) &&
      obj.retryLimit >= 0 &&
      obj.retryLimit <= MAX_HEDGE_RETRY_LIMIT
    ) {
      retryLimit = obj.retryLimit;
    } else {
      errors.retryLimit = `Hedge retry limit must be 0–${MAX_HEDGE_RETRY_LIMIT}`;
      if (typeof obj.retryLimit === 'number' && Number.isFinite(obj.retryLimit)) {
        retryLimit = obj.retryLimit;
      }
    }
  }

  let basketNetProfitTarget = defaults.basketNetProfitTarget;
  if (obj.basketNetProfitTarget !== undefined) {
    if (
      typeof obj.basketNetProfitTarget === 'number' &&
      Number.isFinite(obj.basketNetProfitTarget) &&
      obj.basketNetProfitTarget > 0 &&
      obj.basketNetProfitTarget <= 1_000_000
    ) {
      basketNetProfitTarget = Number(obj.basketNetProfitTarget.toFixed(2));
    } else {
      errors.basketNetProfitTarget = 'Basket net profit target must be greater than 0';
      if (
        typeof obj.basketNetProfitTarget === 'number' &&
        Number.isFinite(obj.basketNetProfitTarget)
      ) {
        basketNetProfitTarget = obj.basketNetProfitTarget;
      }
    }
  }

  const basketExitPolicy: BasketExitPolicy =
    typeof obj.basketExitPolicy === 'string' &&
    (VALID_BASKET_EXIT_POLICIES as readonly string[]).includes(obj.basketExitPolicy)
      ? (obj.basketExitPolicy as BasketExitPolicy)
      : defaults.basketExitPolicy;

  const enableMaxBasketLoss =
    typeof obj.enableMaxBasketLoss === 'boolean'
      ? obj.enableMaxBasketLoss
      : defaults.enableMaxBasketLoss;

  let maxBasketLoss = defaults.maxBasketLoss;
  if (obj.maxBasketLoss !== undefined) {
    if (
      typeof obj.maxBasketLoss === 'number' &&
      Number.isFinite(obj.maxBasketLoss) &&
      obj.maxBasketLoss > 0 &&
      obj.maxBasketLoss <= 1_000_000
    ) {
      maxBasketLoss = Number(obj.maxBasketLoss.toFixed(2));
    } else if (enableMaxBasketLoss) {
      errors.maxBasketLoss = 'Max basket loss protection must be greater than 0';
      if (typeof obj.maxBasketLoss === 'number' && Number.isFinite(obj.maxBasketLoss)) {
        maxBasketLoss = obj.maxBasketLoss;
      }
    }
  }

  const orphanHedgeAction: OrphanHedgeAction =
    typeof obj.orphanHedgeAction === 'string' &&
    (VALID_ORPHAN_HEDGE_ACTIONS as readonly string[]).includes(obj.orphanHedgeAction)
      ? (obj.orphanHedgeAction as OrphanHedgeAction)
      : defaults.orphanHedgeAction;

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      enabled,
      observationSeconds,
      adverseTriggerPipsByBase,
      hedgeRatio,
      maxHedgesPerPosition,
      maxTotalOpenPositions,
      maxSpreadPoints,
      minFreeMargin,
      retryLimit,
      basketNetProfitTarget,
      basketExitPolicy,
      enableMaxBasketLoss,
      maxBasketLoss,
      orphanHedgeAction,
    },
  };
}

export function buildHedgeOrderComment(originalTicket: number): string {
  return `${BOT_HEDGE_COMMENT_PREFIX}${originalTicket}`.slice(0, 31);
}

export function isHedgeOrderComment(comment?: string | null): boolean {
  const c = String(comment || '').trim();
  if (!c) return false;
  return (
    c.startsWith(BOT_HEDGE_COMMENT_PREFIX) ||
    c.startsWith('ExnessMT5Trader-HEDGE') ||
    c.startsWith('MT5-HG-')
  );
}

export function parseOriginalTicketFromHedgeComment(comment?: string | null): number | null {
  const c = String(comment || '').trim();
  const match = c.match(/(?:MT5Trader-HEDGE-|ExnessMT5Trader-HEDGE-|MT5-HG-)(\d+)/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function isBotAutoComment(comment?: string | null): boolean {
  const c = String(comment || '').trim();
  if (!c) return false;
  return c.startsWith(BOT_AUTO_COMMENT) || c.startsWith('MT5Trader-AUTO');
}

export function isRecoveryTaggedComment(comment?: string | null): boolean {
  const c = String(comment || '').trim();
  if (!c) return false;
  return (
    c.startsWith('MT5-REC-') ||
    c.startsWith('MT5Trader-REC-') ||
    c.startsWith('ExnessMT5Trader-REC')
  );
}

/**
 * Only positions opened automatically by THIS bot (verified by AUTO order comment,
 * persisted bot ticket record, or active hedge basket originalTicket+basketId — never MANUAL,
 * hedge/recovery legs, or unrelated manual/third-party EA positions) may be hedged.
 */
export function isEligibleBotOriginalTrade(
  trade: OpenTrade,
  baskets: HedgeBasket[],
  persistedAutoTickets?: ReadonlySet<number>
): boolean {
  if (isHedgeOrderComment(trade.comment) || isRecoveryTaggedComment(trade.comment)) {
    return false;
  }
  // Never treat a known hedge leg ticket as a new original position
  for (const basket of baskets) {
    if (basket.hedges.some((h) => h.ticket === trade.id)) {
      return false;
    }
  }

  const trimmed = trade.comment !== undefined ? trade.comment.trim() : undefined;
  if (trimmed !== undefined && trimmed.length > 0) {
    // Reject explicit manual trades (ExnessMT5Trader-MANUAL) and any third-party EA comments
    if (!isBotAutoComment(trimmed)) {
      return false;
    }
  }

  const hasPersistedBasketOrigin = baskets.some(
    (b) =>
      Boolean(b.basketId) &&
      b.originalTicket === trade.id &&
      !String(b.originalComment || '').trim().startsWith(BOT_MANUAL_COMMENT)
  );
  const isPersistedBotAuto = Boolean(persistedAutoTickets?.has(trade.id));

  if (trimmed === '') {
    // Blank MT5 comment: only allow if this ticket is tracked as our bot's original position
    return hasPersistedBasketOrigin || isPersistedBotAuto;
  }

  if (trade.source !== 'AUTO') {
    return hasPersistedBasketOrigin || isPersistedBotAuto;
  }

  return true;
}

export function resolveTriggerPipsForSymbol(
  symbol: string,
  config: ImmediateHedgeConfig
): number {
  const base = resolveApprovedInstrumentBase(symbol) ?? symbol.toUpperCase();
  const configured = config.adverseTriggerPipsByBase[base];
  if (typeof configured === 'number' && Number.isFinite(configured) && configured > 0) {
    return configured;
  }
  return DEFAULT_ADVERSE_TRIGGER_PIPS_BY_BASE[base] ?? 10;
}

export function computePositionElapsedSeconds(
  trade: OpenTrade,
  nowMs: number,
  brokerServerTimeSec?: number
): number {
  let elapsed = 0;
  if (
    typeof trade.openTimeSec === 'number' &&
    trade.openTimeSec > 0 &&
    typeof brokerServerTimeSec === 'number' &&
    brokerServerTimeSec > 0
  ) {
    elapsed = Math.max(elapsed, brokerServerTimeSec - trade.openTimeSec);
  }
  if (
    typeof trade.openTimestampMs === 'number' &&
    trade.openTimestampMs > 0 &&
    nowMs >= trade.openTimestampMs
  ) {
    elapsed = Math.max(elapsed, (nowMs - trade.openTimestampMs) / 1000);
  }
  return Number(Math.max(0, elapsed).toFixed(2));
}

export function calculateAdverseMovePips(
  trade: Pick<OpenTrade, 'type' | 'entryPrice'>,
  market: Pick<MarketSymbol, 'symbol' | 'decimals' | 'point' | 'pipSize' | 'bid' | 'ask'>
): {
  adversePriceDiff: number;
  adversePips: number;
  liveExitPrice: number;
  pipSize: number;
} {
  const pipSize =
    market.pipSize > 0
      ? market.pipSize
      : resolveSymbolPipSize({
          symbol: market.symbol,
          decimals: market.decimals,
          point: market.point ?? Math.pow(10, -market.decimals),
        });
  const liveExitPrice = trade.type === 'BUY' ? market.bid : market.ask;
  if (liveExitPrice <= 0 || trade.entryPrice <= 0 || pipSize <= 0) {
    return { adversePriceDiff: 0, adversePips: 0, liveExitPrice, pipSize };
  }
  // BUY suffers adverse move when bid < entryPrice; SELL suffers when ask > entryPrice.
  const adversePriceDiff =
    trade.type === 'BUY' ? trade.entryPrice - liveExitPrice : liveExitPrice - trade.entryPrice;
  const adversePips = Number((adversePriceDiff / pipSize).toFixed(2));
  return {
    adversePriceDiff,
    adversePips,
    liveExitPrice,
    pipSize,
  };
}

export function calculatePermittedHedgeVolume(
  originalLots: number,
  hedgeRatio: number,
  market: Pick<MarketSymbol, 'volumeMin' | 'volumeMax' | 'volumeStep'>
): { ok: boolean; lots: number; reason?: string } {
  if (!Number.isFinite(originalLots) || originalLots <= 0) {
    return { ok: false, lots: 0, reason: 'Original position volume must be positive' };
  }
  const boundedRatio = Math.max(0, Math.min(MAX_HEDGE_RATIO, hedgeRatio));
  if (boundedRatio <= 0) {
    return { ok: false, lots: 0, reason: 'Hedge ratio must be positive' };
  }

  const volMin = market.volumeMin && market.volumeMin > 0 ? market.volumeMin : 0.01;
  const volMax = market.volumeMax && market.volumeMax > 0 ? market.volumeMax : 100;
  const volStep = market.volumeStep && market.volumeStep > 0 ? market.volumeStep : 0.01;
  const precision =
    volStep >= 1
      ? 0
      : Math.min(8, Math.max(2, (String(volStep).split('.')[1] || '').length));

  const targetRaw = originalLots * boundedRatio;
  // Use floor-to-step (with tiny float epsilon) so hedge volume never exceeds ratio * originalLots
  const steps = Math.floor((targetRaw + 1e-9) / volStep);
  let normalized = Number((steps * volStep).toFixed(precision));
  const maxAllowed = Math.min(originalLots, volMax);

  if (normalized > maxAllowed + 1e-9) {
    const cappedSteps = Math.floor((maxAllowed + 1e-9) / volStep);
    normalized = Number((cappedSteps * volStep).toFixed(precision));
  }

  if (normalized + 1e-9 < volMin) {
    // If exact ratio is slightly under broker min lot (e.g. 0.01 * 0.50 = 0.005 < 0.01),
    // allow volMin ONLY if volMin <= originalLots (i.e. ratio effectively <= 1.00, non-martingale).
    if (volMin <= maxAllowed + 1e-9 && boundedRatio >= 0.5) {
      normalized = Number(volMin.toFixed(precision));
    } else {
      return {
        ok: false,
        lots: 0,
        reason: `Calculated hedge lots (${targetRaw.toFixed(precision)}) is below broker minimum volume (${volMin}) without exceeding original size`,
      };
    }
  }

  return { ok: true, lots: normalized };
}

export function isHedgingSupportedAccount(marginMode?: AccountMarginMode): {
  supported: boolean;
  reason?: string;
} {
  if (marginMode === 'NETTING' || marginMode === 'EXCHANGE') {
    return {
      supported: false,
      reason: `Immediate Opposite-Trade Hedge is disabled on ${marginMode} accounts because an opposite order nets/closes the original position instead of opening a separate hedge leg.`,
    };
  }
  return { supported: true };
}

export interface HedgeEvaluationContext {
  config: ImmediateHedgeConfig;
  dataSourceMode: DataSourceMode;
  marginMode?: AccountMarginMode;
  tradeAllowed: boolean;
  freeMargin: number | null;
  openTrades: OpenTrade[];
  markets: MarketSymbol[];
  baskets: HedgeBasket[];
  nowMs: number;
  brokerServerTimeSec?: number;
  inFlightOriginals: Set<number>;
  activeRecoveryOriginals?: Set<number>;
  persistedAutoTickets?: ReadonlySet<number>;
  emergencyStopped: boolean;
}

export interface HedgeCandidateDecision {
  originalTrade: OpenTrade;
  basket: HedgeBasket;
  action:
    | 'MONITORING_OBSERVATION'
    | 'MONITORING_NO_TRIGGER'
    | 'READY_TO_HEDGE'
    | 'BLOCKED'
    | 'ALREADY_HEDGED';
  oppositeSide: OrderSide;
  hedgeLots: number;
  adversePips: number;
  triggerPips: number;
  elapsedSeconds: number;
  status: HedgeStatusState;
  reason: string;
}

export function getOppositeSide(side: OrderSide): OrderSide {
  if (side === 'BUY') return 'SELL';
  if (side === 'SELL') return 'BUY';
  throw new Error(`Invalid trade side for opposite-direction calculation: ${String(side)}`);
}

export function assertOppositeDirection(
  originalSide: OrderSide,
  candidateSide: OrderSide,
  context = 'opposite trade'
): void {
  const expected = getOppositeSide(originalSide);
  if (candidateSide !== expected || candidateSide === originalSide) {
    throw new Error(
      `Invalid ${context} direction: original is ${originalSide}, expected ${expected}, got ${candidateSide}`
    );
  }
}

export function computeTradeNetPnL(trade: Pick<OpenTrade, 'profit' | 'swap' | 'commission' | 'netProfit'>): number {
  if (typeof trade.netProfit === 'number' && Number.isFinite(trade.netProfit)) {
    return Number(trade.netProfit.toFixed(2));
  }
  return Number(((trade.profit || 0) + (trade.swap || 0) + (trade.commission || 0)).toFixed(2));
}

export function reconcileHedgeBaskets(params: {
  existingBaskets: HedgeBasket[];
  openTrades: OpenTrade[];
  closedTrades: ClosedTrade[];
  markets: MarketSymbol[];
  config: ImmediateHedgeConfig;
  dataSourceMode: DataSourceMode;
  persistedBotRecords?: PersistedBotTradeRecord[];
  nowIso?: string;
}): HedgeBasket[] {
  const {
    existingBaskets,
    openTrades,
    closedTrades,
    markets,
    config,
    dataSourceMode,
    persistedBotRecords,
    nowIso = new Date().toISOString(),
  } = params;

  const openByTicket = new Map<number, OpenTrade>();
  for (const t of openTrades) {
    openByTicket.set(t.id, t);
  }
  const closedByTicket = new Map<number, ClosedTrade>();
  for (const c of closedTrades) {
    closedByTicket.set(c.id, c);
  }
  const persistedHedgeByTicket = new Map<number, PersistedBotTradeRecord>();
  for (const rec of persistedBotRecords ?? []) {
    if (rec.role === 'HEDGE' && rec.originalTicket && rec.originalTicket > 0) {
      persistedHedgeByTicket.set(rec.ticket, rec);
    }
  }

  const basketMap = new Map<number, HedgeBasket>();
  for (const b of existingBaskets) {
    basketMap.set(b.originalTicket, {
      ...b,
      hedges: b.hedges.map((h) => ({ ...h })),
    });
  }

  // Re-discover hedge legs from live MT5 comments or persisted hedge ticket records (restart/crash recovery)
  for (const t of openTrades) {
    const persistedLeg = persistedHedgeByTicket.get(t.id);
    const commentOrigTicket = isHedgeOrderComment(t.comment)
      ? parseOriginalTicketFromHedgeComment(t.comment)
      : null;
    const origTicket = commentOrigTicket ?? persistedLeg?.originalTicket ?? null;
    if (!origTicket) continue;

    let basket = basketMap.get(origTicket);
    if (!basket) {
      const origOpen = openByTicket.get(origTicket);
      const origClosed = closedByTicket.get(origTicket);
      const base = resolveApprovedInstrumentBase(t.symbol) ?? t.symbol;
      const oppositeOrigSide = getOppositeSide(t.type);
      basket = {
        basketId: persistedLeg?.basketId || `basket-${origTicket}`,
        dataSourceMode,
        symbol: origOpen?.symbol ?? origClosed?.symbol ?? t.symbol,
        canonicalBase: base,
        originalTicket: origTicket,
        originalSide: origOpen?.type ?? origClosed?.type ?? oppositeOrigSide,
        originalLots: origOpen?.lots ?? origClosed?.lots ?? t.lots,
        originalEntryPrice: origOpen?.entryPrice ?? origClosed?.entryPrice ?? t.entryPrice,
        originalCurrentPrice: origOpen?.currentPrice ?? origOpen?.entryPrice ?? t.currentPrice ?? t.entryPrice,
        originalFloatingProfit: origOpen ? computeTradeNetPnL(origOpen) : origClosed?.profit ?? 0,
        originalOpenTimeSec: origOpen?.openTimeSec,
        originalOpenedAt: origOpen?.openedAt ?? nowIso,
        originalComment: origOpen?.comment ?? BOT_AUTO_COMMENT,
        originalOpen: Boolean(origOpen),
        hedges: [],
        status: 'BASKET_ACTIVE',
        statusDetail: 'Recovered linked hedge basket from active MT5 positions',
        rejectionReason: null,
        retryCount: 0,
        adverseMovePips: 0,
        triggerPips: resolveTriggerPipsForSymbol(t.symbol, config),
        currentHedgeRatio: 0,
        combinedNetPnL: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      basketMap.set(origTicket, basket);
    }

    if (!basket.hedges.some((h) => h.ticket === t.id)) {
      basket.hedges.push({
        ticket: t.id,
        symbol: t.symbol,
        side: t.type,
        requestedLots: t.lots,
        filledLots: t.lots,
        entryPrice: t.entryPrice,
        currentPrice: t.currentPrice ?? t.entryPrice,
        floatingProfit: computeTradeNetPnL(t),
        openedAt: t.openedAt || nowIso,
        openTimeSec: t.openTimeSec,
        partialFill: false,
        comment: t.comment || buildHedgeOrderComment(origTicket),
        isOpen: true,
      });
    }
  }

  // Reconcile each basket's live legs, prices, floating P&Ls, ratio, and status
  const updatedBaskets: HedgeBasket[] = [];
  for (const basket of basketMap.values()) {
    const market =
      markets.find((m) => m.symbol === basket.symbol) ||
      markets.find((m) => symbolsMatchCanonical(m.symbol, basket.symbol));
    const origOpen = openByTicket.get(basket.originalTicket);
    const origClosed = closedByTicket.get(basket.originalTicket);

    basket.originalOpen = Boolean(origOpen);
    if (origOpen) {
      basket.symbol = origOpen.symbol;
      basket.originalSide = origOpen.type;
      basket.originalLots = origOpen.lots;
      basket.originalEntryPrice = origOpen.entryPrice;
      basket.originalCurrentPrice =
        origOpen.currentPrice ??
        (market ? (origOpen.type === 'BUY' ? market.bid : market.ask) : origOpen.entryPrice);
      basket.originalFloatingProfit = computeTradeNetPnL(origOpen);
      if (origOpen.openTimeSec) basket.originalOpenTimeSec = origOpen.openTimeSec;
      if (market) {
        basket.adverseMovePips = calculateAdverseMovePips(origOpen, market).adversePips;
      }
    } else if (origClosed) {
      basket.originalSide = origClosed.type;
      basket.originalCurrentPrice = origClosed.closePrice;
      basket.originalFloatingProfit = computeTradeNetPnL(origClosed);
    }

    let openHedgeLots = 0;
    let totalHedgePnL = 0;
    let anyOpenHedge = false;
    basket.hedges = basket.hedges.map((leg) => {
      const openLeg = openByTicket.get(leg.ticket);
      const closedLeg = closedByTicket.get(leg.ticket);
      if (openLeg) {
        anyOpenHedge = true;
        openHedgeLots += openLeg.lots;
        const net = computeTradeNetPnL(openLeg);
        totalHedgePnL += net;
        return {
          ...leg,
          symbol: openLeg.symbol,
          side: openLeg.type,
          filledLots: openLeg.lots,
          entryPrice: openLeg.entryPrice,
          currentPrice:
            openLeg.currentPrice ??
            (market ? (openLeg.type === 'BUY' ? market.bid : market.ask) : openLeg.entryPrice),
          floatingProfit: net,
          isOpen: true,
        };
      }
      const closedNet = closedLeg ? computeTradeNetPnL(closedLeg) : leg.floatingProfit;
      totalHedgePnL += closedNet;
      return {
        ...leg,
        currentPrice: closedLeg?.closePrice ?? leg.currentPrice,
        floatingProfit: closedNet,
        isOpen: false,
      };
    });

    basket.triggerPips = resolveTriggerPipsForSymbol(basket.symbol, config);
    basket.currentHedgeRatio =
      basket.originalLots > 0
        ? Number((openHedgeLots / basket.originalLots).toFixed(2))
        : 0;
    basket.combinedNetPnL = Number((basket.originalFloatingProfit + totalHedgePnL).toFixed(2));
    basket.updatedAt = nowIso;

    if (!basket.originalOpen && !anyOpenHedge) {
      basket.status = 'BASKET_CLOSED';
      basket.closedAt = basket.closedAt ?? nowIso;
      if (!basket.closeReason) {
        basket.closeReason = 'Positions closed';
      }
      basket.statusDetail = basket.closeReason;
    } else if (anyOpenHedge && basket.originalOpen) {
      if (basket.status === 'HEDGE_CONFIRMED') {
        basket.status = 'BASKET_ACTIVE';
      } else if (
        basket.status !== 'HEDGE_SUBMITTED' &&
        basket.status !== 'BASKET_ACTIVE'
      ) {
        basket.status = 'BASKET_ACTIVE';
      }
      basket.statusDetail = `Monitoring combined basket (${basket.hedges.filter((h) => h.isOpen).length} hedge leg${basket.hedges.filter((h) => h.isOpen).length === 1 ? '' : 's'})`;
    } else if (anyOpenHedge && !basket.originalOpen) {
      basket.status = 'BASKET_ACTIVE';
      basket.statusDetail =
        config.orphanHedgeAction === 'CLOSE_IMMEDIATELY'
          ? 'Original closed — closing orphaned hedge'
          : 'Original closed — keeping hedge leg open per policy';
    }

    updatedBaskets.push(basket);
  }

  return updatedBaskets;
}

export function evaluateImmediateHedgeCandidates(
  ctx: HedgeEvaluationContext
): {
  decisions: HedgeCandidateDecision[];
  accountBlockedReason: string | null;
} {
  const {
    config,
    dataSourceMode,
    marginMode,
    tradeAllowed,
    freeMargin,
    openTrades,
    markets,
    baskets,
    nowMs,
    brokerServerTimeSec,
    inFlightOriginals,
    activeRecoveryOriginals,
    persistedAutoTickets,
    emergencyStopped,
  } = ctx;

  if (!config.enabled) {
    return { decisions: [], accountBlockedReason: null };
  }

  const modeSupport = isHedgingSupportedAccount(marginMode);
  if (!modeSupport.supported) {
    return {
      decisions: [],
      accountBlockedReason: modeSupport.reason ?? 'Account does not support hedging',
    };
  }

  if (emergencyStopped) {
    return {
      decisions: [],
      accountBlockedReason: 'Emergency Stop is active — new hedge orders paused',
    };
  }

  const decisions: HedgeCandidateDecision[] = [];
  const basketByOrig = new Map<number, HedgeBasket>();
  for (const b of baskets) {
    basketByOrig.set(b.originalTicket, b);
  }

  for (const trade of openTrades) {
    if (activeRecoveryOriginals?.has(trade.id)) {
      continue;
    }
    if (!isEligibleBotOriginalTrade(trade, baskets, persistedAutoTickets)) {
      continue;
    }

    const market =
      markets.find((m) => m.symbol === trade.symbol) ||
      markets.find((m) => symbolsMatchCanonical(m.symbol, trade.symbol));
    const triggerPips = resolveTriggerPipsForSymbol(trade.symbol, config);
    const oppositeSide = getOppositeSide(trade.type);
    assertOppositeDirection(trade.type, oppositeSide, 'Immediate Hedge');

    const base = resolveApprovedInstrumentBase(trade.symbol) ?? trade.symbol;
    const existingBasket = basketByOrig.get(trade.id);
    const basket: HedgeBasket = existingBasket
      ? {
          ...existingBasket,
          symbol: trade.symbol,
          originalSide: trade.type,
          originalLots: trade.lots,
          originalEntryPrice: trade.entryPrice,
          originalFloatingProfit: computeTradeNetPnL(trade),
          originalOpen: true,
          hedges: existingBasket.hedges.map((h) => ({ ...h })),
        }
      : {
          basketId: `basket-${trade.id}`,
          dataSourceMode,
          symbol: trade.symbol,
          canonicalBase: base,
          originalTicket: trade.id,
          originalSide: trade.type,
          originalLots: trade.lots,
          originalEntryPrice: trade.entryPrice,
          originalCurrentPrice:
            trade.currentPrice ??
            (market ? (trade.type === 'BUY' ? market.bid : market.ask) : trade.entryPrice),
          originalFloatingProfit: computeTradeNetPnL(trade),
          originalOpenTimeSec: trade.openTimeSec,
          originalOpenedAt: trade.openedAt,
          originalComment: trade.comment || BOT_AUTO_COMMENT,
          originalOpen: true,
          hedges: [],
          status: 'MONITORING_ORIGINAL',
          statusDetail: 'Monitoring original position',
          rejectionReason: null,
          retryCount: 0,
          adverseMovePips: 0,
          triggerPips,
          currentHedgeRatio: 0,
          combinedNetPnL: computeTradeNetPnL(trade),
          createdAt: new Date(nowMs).toISOString(),
          updatedAt: new Date(nowMs).toISOString(),
        };

    const openHedges = basket.hedges.filter((h) => h.isOpen);
    if (openHedges.length >= config.maxHedgesPerPosition) {
      basket.status = 'BASKET_ACTIVE';
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'ALREADY_HEDGED',
        oppositeSide,
        hedgeLots: 0,
        adversePips: basket.adverseMovePips,
        triggerPips,
        elapsedSeconds: computePositionElapsedSeconds(trade, nowMs, brokerServerTimeSec),
        status: 'BASKET_ACTIVE',
        reason: `Max hedges per position (${config.maxHedgesPerPosition}) active`,
      });
      continue;
    }

    if (!market || market.bid <= 0 || market.ask <= 0) {
      basket.status = 'HEDGE_REJECTED';
      basket.rejectionReason = `Live bid/ask quotes unavailable for ${trade.symbol}`;
      basket.statusDetail = basket.rejectionReason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        oppositeSide,
        hedgeLots: 0,
        adversePips: 0,
        triggerPips,
        elapsedSeconds: 0,
        status: 'HEDGE_REJECTED',
        reason: basket.rejectionReason,
      });
      continue;
    }

    const elapsedSeconds = computePositionElapsedSeconds(trade, nowMs, brokerServerTimeSec);
    const { adversePips } = calculateAdverseMovePips(trade, market);
    basket.adverseMovePips = adversePips;
    basket.triggerPips = triggerPips;

    // 1. Respect configured observation period (5-10 seconds)
    if (elapsedSeconds < config.observationSeconds) {
      basket.status = 'MONITORING_ORIGINAL';
      basket.statusDetail = `Observing ${elapsedSeconds.toFixed(1)}s / ${config.observationSeconds}s`;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'MONITORING_OBSERVATION',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'MONITORING_ORIGINAL',
        reason: `Observation window active (${elapsedSeconds.toFixed(1)}s < ${config.observationSeconds}s)`,
      });
      continue;
    }

    // 2. Check adverse movement threshold (favorable or sub-trigger move does NOT hedge)
    if (adversePips < triggerPips) {
      basket.status = 'MONITORING_ORIGINAL';
      basket.statusDetail =
        adversePips <= 0
          ? `Favourable move (+${Math.abs(adversePips).toFixed(1)} pips)`
          : `Drawdown ${adversePips.toFixed(1)} / ${triggerPips} pips`;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'MONITORING_NO_TRIGGER',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'MONITORING_ORIGINAL',
        reason:
          adversePips <= 0
            ? 'Position moving favourably — no hedge required'
            : `Adverse move ${adversePips.toFixed(1)} pips below trigger ${triggerPips} pips`,
      });
      continue;
    }

    // Duplicate prevention: in-flight submission check
    if (inFlightOriginals.has(trade.id) || basket.status === 'HEDGE_SUBMITTED') {
      basket.status = 'HEDGE_SUBMITTED';
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'HEDGE_SUBMITTED',
        reason: 'Hedge submission already in flight — duplicate prevented',
      });
      continue;
    }

    // Adverse trigger reached! Transition status and check remaining safety guards
    basket.status = 'ADVERSE_DETECTED';
    basket.statusDetail = `Adverse move ${adversePips.toFixed(1)} pips >= trigger ${triggerPips} pips`;

    // Retry exhaustion guard
    if (basket.retryCount > config.retryLimit) {
      basket.status = 'HEDGE_REJECTED';
      basket.rejectionReason =
        basket.rejectionReason ||
        `Hedge retry limit exhausted (${config.retryLimit} retries)`;
      basket.statusDetail = basket.rejectionReason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'HEDGE_REJECTED',
        reason: basket.rejectionReason,
      });
      continue;
    }

    // Permission / tradability check
    if (dataSourceMode === 'LIVE_MT5' && (!tradeAllowed || market.tradable === false)) {
      const reason = !tradeAllowed
        ? 'MT5 AutoTrading disabled'
        : market.untradableReason || `${market.symbol} not tradable`;
      basket.status = 'HEDGE_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'HEDGE_REJECTED',
        reason,
      });
      continue;
    }

    // Max total open positions cap
    if (openTrades.length >= config.maxTotalOpenPositions) {
      const reason = `Max total open positions reached (${openTrades.length}/${config.maxTotalOpenPositions})`;
      basket.status = 'HEDGE_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'HEDGE_REJECTED',
        reason,
      });
      continue;
    }

    // Spread check
    const liveSpreadPoints = computeSymbolSpreadPoints(market);
    const effectiveMaxSpreadPoints = resolveEffectiveMaxSpreadPoints(
      { maxSpreadPoints: config.maxSpreadPoints },
      {
        symbol: market.symbol,
        category: market.category,
        point: market.point,
        decimals: market.decimals,
        referencePrice: market.bid || market.ask,
      }
    );
    if (liveSpreadPoints > effectiveMaxSpreadPoints) {
      const reason = `Spread ${liveSpreadPoints} pts exceeds max permitted spread ${effectiveMaxSpreadPoints} pts`;
      basket.status = 'HEDGE_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'HEDGE_REJECTED',
        reason,
      });
      continue;
    }

    // Minimum free margin check
    if (
      config.minFreeMargin > 0 &&
      (freeMargin === null || !Number.isFinite(freeMargin) || freeMargin < config.minFreeMargin)
    ) {
      const availStr = freeMargin !== null && Number.isFinite(freeMargin) ? freeMargin.toFixed(2) : 'N/A';
      const reason = `Insufficient free margin (${availStr} < required ${config.minFreeMargin.toFixed(2)})`;
      basket.status = 'HEDGE_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'HEDGE_REJECTED',
        reason,
      });
      continue;
    }

    // Volume sizing check (respecting symbol min/max/step and ratio <= 1.00)
    const volCalc = calculatePermittedHedgeVolume(trade.lots, config.hedgeRatio, market);
    if (!volCalc.ok) {
      const reason = volCalc.reason || 'Invalid hedge volume';
      basket.status = 'HEDGE_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        oppositeSide,
        hedgeLots: 0,
        adversePips,
        triggerPips,
        elapsedSeconds,
        status: 'HEDGE_REJECTED',
        reason,
      });
      continue;
    }

    decisions.push({
      originalTrade: trade,
      basket,
      action: 'READY_TO_HEDGE',
      oppositeSide,
      hedgeLots: volCalc.lots,
      adversePips,
      triggerPips,
      elapsedSeconds,
      status: 'ADVERSE_DETECTED',
      reason: `Adverse move ${adversePips.toFixed(1)} pips >= ${triggerPips} pips after ${elapsedSeconds.toFixed(
        1
      )}s — preparing ${oppositeSide} hedge (${volCalc.lots} lots)`,
    });
  }

  return { decisions, accountBlockedReason: null };
}

export interface BasketExitDecision {
  shouldExit: boolean;
  reason: string;
  closeCategory:
    | 'Hedge Basket Target'
    | 'Hedge Basket Protection'
    | 'Hedge Orphan Close'
    | 'Manual Basket Close';
  orderedTicketsToClose: number[];
}

export function evaluateBasketExitDecision(
  basket: HedgeBasket,
  config: ImmediateHedgeConfig
): BasketExitDecision {
  const openHedges = basket.hedges.filter((h) => h.isOpen);
  if (!basket.originalOpen && openHedges.length === 0) {
    return {
      shouldExit: false,
      reason: 'Basket already closed',
      closeCategory: 'Hedge Basket Target',
      orderedTicketsToClose: [],
    };
  }

  // Orphan hedge protection: original position closed (e.g. SL/TP/manual) while hedge remains open
  if (!basket.originalOpen && openHedges.length > 0) {
    if (config.orphanHedgeAction === 'CLOSE_IMMEDIATELY') {
      return {
        shouldExit: true,
        reason: `Orphan hedge protection: original #${basket.originalTicket} closed — closing hedge leg(s)`,
        closeCategory: 'Hedge Orphan Close',
        orderedTicketsToClose: openHedges.map((h) => h.ticket),
      };
    }
    return {
      shouldExit: false,
      reason: 'Original closed — keeping hedge leg open per policy',
      closeCategory: 'Hedge Orphan Close',
      orderedTicketsToClose: [],
    };
  }

  // Basket exit rules apply once at least one hedge leg is open
  if (openHedges.length === 0) {
    return {
      shouldExit: false,
      reason: 'No open hedge legs',
      closeCategory: 'Hedge Basket Target',
      orderedTicketsToClose: [],
    };
  }

  const orderedByPolicy = (): number[] => {
    const hedgeTickets = openHedges.map((h) => h.ticket);
    if (config.basketExitPolicy === 'CLOSE_HEDGE_FIRST') {
      return [...hedgeTickets, ...(basket.originalOpen ? [basket.originalTicket] : [])];
    }
    // Both CLOSE_ALL and CLOSE_ORIGINAL_FIRST close original first (or sequentially fast)
    return [...(basket.originalOpen ? [basket.originalTicket] : []), ...hedgeTickets];
  };

  if (basket.combinedNetPnL >= config.basketNetProfitTarget) {
    return {
      shouldExit: true,
      reason: `Basket net profit target reached (${basket.combinedNetPnL.toFixed(
        2
      )} >= ${config.basketNetProfitTarget.toFixed(2)})`,
      closeCategory: 'Hedge Basket Target',
      orderedTicketsToClose: orderedByPolicy(),
    };
  }

  if (
    config.enableMaxBasketLoss &&
    config.maxBasketLoss > 0 &&
    basket.combinedNetPnL <= -config.maxBasketLoss
  ) {
    return {
      shouldExit: true,
      reason: `Max basket loss protection triggered (${basket.combinedNetPnL.toFixed(
        2
      )} <= -${config.maxBasketLoss.toFixed(2)})`,
      closeCategory: 'Hedge Basket Protection',
      orderedTicketsToClose: orderedByPolicy(),
    };
  }

  return {
    shouldExit: false,
    reason: `Basket active (Net P&L: ${basket.combinedNetPnL.toFixed(2)} / Target: +${config.basketNetProfitTarget.toFixed(2)})`,
    closeCategory: 'Hedge Basket Target',
    orderedTicketsToClose: [],
  };
}
