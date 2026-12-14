import {
  AccountMarginMode,
  AutomaticRecoveryConfig,
  ClosedTrade,
  DataSourceMode,
  HedgeBasket,
  MarketSymbol,
  OpenTrade,
  OrderSide,
  RecoveryBasket,
  RecoveryLegRecord,
  RecoveryLossTriggerMode,
  RecoveryLotSizingMode,
  RecoveryOrphanAction,
  RecoveryStatusState,
} from '../types/trading';
import {
  resolveApprovedInstrumentBase,
  symbolsMatchCanonical,
} from './instrumentUniverse';
import {
  assertOppositeDirection,
  BOT_AUTO_COMMENT,
  BOT_MANUAL_COMMENT,
  calculateAdverseMovePips,
  computeTradeNetPnL,
  getOppositeSide,
  isBotAutoComment,
  isHedgeOrderComment,
  isHedgingSupportedAccount,
} from './immediateHedgeManager';
import {
  computeSymbolSpreadPoints,
  resolveEffectiveMaxSpreadPoints,
} from './trendPullbackStrategy';
import type { PersistedBotTradeRecord } from './botTradeRegistry';

export const RECOVERY_MIN_TRADES_PER_BATCH = 2;
export const RECOVERY_MAX_TRADES_PER_BATCH = 10;
export const RECOVERY_DEFAULT_TRADES_PER_BATCH = 5;
export const RECOVERY_MIN_BATCHES = 1;
export const RECOVERY_MAX_BATCHES_CAP = 10;
export const RECOVERY_DEFAULT_MAX_BATCHES = 3;

export const BOT_RECOVERY_COMMENT_PREFIX = 'MT5-REC-';

export const VALID_RECOVERY_TRIGGER_MODES: readonly RecoveryLossTriggerMode[] = [
  'LOSS_AMOUNT',
  'ADVERSE_PIPS',
];

export const VALID_RECOVERY_LOT_MODES: readonly RecoveryLotSizingMode[] = [
  'MATCH_ORIGINAL',
  'FIXED_LOTS',
];

export const VALID_RECOVERY_ORPHAN_ACTIONS: readonly RecoveryOrphanAction[] = [
  'CLOSE_IMMEDIATELY',
  'KEEP_UNTIL_TARGET',
];

export const DEFAULT_AUTOMATIC_RECOVERY_CONFIG: AutomaticRecoveryConfig = {
  enabled: false,
  martingaleEnabled: false,
  lossTriggerMode: 'LOSS_AMOUNT',
  triggerLossAmount: 10,
  triggerAdversePips: 15,
  tradesPerBatch: RECOVERY_DEFAULT_TRADES_PER_BATCH,
  lotSizingMode: 'MATCH_ORIGINAL',
  fixedRecoveryLots: 0.01,
  maxBatches: RECOVERY_DEFAULT_MAX_BATCHES,
  batchStepLossAmount: 10,
  batchStepPips: 15,
  basketProfitTarget: 5,
  enableMaxBasketLoss: true,
  maxBasketLoss: 100,
  maxTotalOpenPositions: 25,
  maxSpreadPoints: 30,
  minFreeMargin: 50,
  includeManualTrades: false,
  orphanAction: 'CLOSE_IMMEDIATELY',
};

export function createDefaultAutomaticRecoveryConfig(): AutomaticRecoveryConfig {
  return { ...DEFAULT_AUTOMATIC_RECOVERY_CONFIG };
}

export function formatRecoveryStatusLabel(status: RecoveryStatusState): string {
  switch (status) {
    case 'MONITORING_ORIGINAL':
      return 'Monitoring original trade';
    case 'LOSS_TRIGGER_REACHED':
      return 'Loss trigger reached';
    case 'RECOVERY_SUBMITTED':
      return 'Recovery batch submitted';
    case 'RECOVERY_ACTIVE':
      return 'Recovery basket active';
    case 'RECOVERY_REJECTED':
      return 'Recovery rejected';
    case 'RECOVERY_CLOSED':
      return 'Recovery basket closed';
  }
}

export interface AutomaticRecoveryValidation {
  valid: boolean;
  errors: Record<string, string>;
  normalized: AutomaticRecoveryConfig;
}

export function validateAutomaticRecoveryConfig(raw: unknown): AutomaticRecoveryValidation {
  const defaults = createDefaultAutomaticRecoveryConfig();
  const errors: Record<string, string> = {};

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: true, errors, normalized: defaults };
  }

  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : defaults.enabled;

  // Keep Martingale strictly OFF regardless of payload manipulation
  if (obj.martingaleEnabled === true) {
    errors.martingaleEnabled = 'Martingale must remain OFF in Automatic Recovery Trade System';
  }

  const lossTriggerMode: RecoveryLossTriggerMode =
    typeof obj.lossTriggerMode === 'string' &&
    (VALID_RECOVERY_TRIGGER_MODES as readonly string[]).includes(obj.lossTriggerMode)
      ? (obj.lossTriggerMode as RecoveryLossTriggerMode)
      : defaults.lossTriggerMode;

  let triggerLossAmount = defaults.triggerLossAmount;
  if (obj.triggerLossAmount !== undefined) {
    if (
      typeof obj.triggerLossAmount === 'number' &&
      Number.isFinite(obj.triggerLossAmount) &&
      obj.triggerLossAmount > 0 &&
      obj.triggerLossAmount <= 1_000_000
    ) {
      triggerLossAmount = Number(obj.triggerLossAmount.toFixed(2));
    } else {
      errors.triggerLossAmount = 'Loss trigger amount must be greater than 0';
      if (typeof obj.triggerLossAmount === 'number' && Number.isFinite(obj.triggerLossAmount)) {
        triggerLossAmount = obj.triggerLossAmount;
      }
    }
  }

  let triggerAdversePips = defaults.triggerAdversePips;
  if (obj.triggerAdversePips !== undefined) {
    if (
      typeof obj.triggerAdversePips === 'number' &&
      Number.isFinite(obj.triggerAdversePips) &&
      obj.triggerAdversePips > 0 &&
      obj.triggerAdversePips <= 50000
    ) {
      triggerAdversePips = Number(obj.triggerAdversePips.toFixed(2));
    } else {
      errors.triggerAdversePips = 'Adverse trigger pips must be greater than 0';
      if (typeof obj.triggerAdversePips === 'number' && Number.isFinite(obj.triggerAdversePips)) {
        triggerAdversePips = obj.triggerAdversePips;
      }
    }
  }

  let tradesPerBatch = defaults.tradesPerBatch;
  if (obj.tradesPerBatch !== undefined) {
    if (
      typeof obj.tradesPerBatch === 'number' &&
      Number.isInteger(obj.tradesPerBatch) &&
      obj.tradesPerBatch >= RECOVERY_MIN_TRADES_PER_BATCH &&
      obj.tradesPerBatch <= RECOVERY_MAX_TRADES_PER_BATCH
    ) {
      tradesPerBatch = obj.tradesPerBatch;
    } else {
      errors.tradesPerBatch = `Recovery trades per batch must be between ${RECOVERY_MIN_TRADES_PER_BATCH} and ${RECOVERY_MAX_TRADES_PER_BATCH}`;
      if (typeof obj.tradesPerBatch === 'number' && Number.isFinite(obj.tradesPerBatch)) {
        tradesPerBatch = obj.tradesPerBatch;
      }
    }
  }

  const lotSizingMode: RecoveryLotSizingMode =
    typeof obj.lotSizingMode === 'string' &&
    (VALID_RECOVERY_LOT_MODES as readonly string[]).includes(obj.lotSizingMode)
      ? (obj.lotSizingMode as RecoveryLotSizingMode)
      : defaults.lotSizingMode;

  let fixedRecoveryLots = defaults.fixedRecoveryLots;
  if (obj.fixedRecoveryLots !== undefined) {
    if (
      typeof obj.fixedRecoveryLots === 'number' &&
      Number.isFinite(obj.fixedRecoveryLots) &&
      obj.fixedRecoveryLots >= 0.01 &&
      obj.fixedRecoveryLots <= 100
    ) {
      fixedRecoveryLots = Number(obj.fixedRecoveryLots.toFixed(2));
    } else {
      errors.fixedRecoveryLots = 'Fixed recovery lot size must be between 0.01 and 100.00';
      if (typeof obj.fixedRecoveryLots === 'number' && Number.isFinite(obj.fixedRecoveryLots)) {
        fixedRecoveryLots = obj.fixedRecoveryLots;
      }
    }
  }

  let maxBatches = defaults.maxBatches;
  if (obj.maxBatches !== undefined) {
    if (
      typeof obj.maxBatches === 'number' &&
      Number.isInteger(obj.maxBatches) &&
      obj.maxBatches >= RECOVERY_MIN_BATCHES &&
      obj.maxBatches <= RECOVERY_MAX_BATCHES_CAP
    ) {
      maxBatches = obj.maxBatches;
    } else {
      errors.maxBatches = `Max recovery batches must be between ${RECOVERY_MIN_BATCHES} and ${RECOVERY_MAX_BATCHES_CAP}`;
      if (typeof obj.maxBatches === 'number' && Number.isFinite(obj.maxBatches)) {
        maxBatches = obj.maxBatches;
      }
    }
  }

  let batchStepLossAmount = defaults.batchStepLossAmount;
  if (obj.batchStepLossAmount !== undefined) {
    if (
      typeof obj.batchStepLossAmount === 'number' &&
      Number.isFinite(obj.batchStepLossAmount) &&
      obj.batchStepLossAmount > 0 &&
      obj.batchStepLossAmount <= 1_000_000
    ) {
      batchStepLossAmount = Number(obj.batchStepLossAmount.toFixed(2));
    } else {
      errors.batchStepLossAmount = 'Additional loss step between batches must be greater than 0';
      if (typeof obj.batchStepLossAmount === 'number' && Number.isFinite(obj.batchStepLossAmount)) {
        batchStepLossAmount = obj.batchStepLossAmount;
      }
    }
  }

  let batchStepPips = defaults.batchStepPips;
  if (obj.batchStepPips !== undefined) {
    if (
      typeof obj.batchStepPips === 'number' &&
      Number.isFinite(obj.batchStepPips) &&
      obj.batchStepPips > 0 &&
      obj.batchStepPips <= 50000
    ) {
      batchStepPips = Number(obj.batchStepPips.toFixed(2));
    } else {
      errors.batchStepPips = 'Additional pip step between batches must be greater than 0';
      if (typeof obj.batchStepPips === 'number' && Number.isFinite(obj.batchStepPips)) {
        batchStepPips = obj.batchStepPips;
      }
    }
  }

  let basketProfitTarget = defaults.basketProfitTarget;
  if (obj.basketProfitTarget !== undefined) {
    if (
      typeof obj.basketProfitTarget === 'number' &&
      Number.isFinite(obj.basketProfitTarget) &&
      obj.basketProfitTarget > 0 &&
      obj.basketProfitTarget <= 1_000_000
    ) {
      basketProfitTarget = Number(obj.basketProfitTarget.toFixed(2));
    } else {
      errors.basketProfitTarget = 'Combined basket profit target must be greater than 0';
      if (typeof obj.basketProfitTarget === 'number' && Number.isFinite(obj.basketProfitTarget)) {
        basketProfitTarget = obj.basketProfitTarget;
      }
    }
  }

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
      errors.maxBasketLoss = 'Max basket loss limit must be greater than 0';
      if (typeof obj.maxBasketLoss === 'number' && Number.isFinite(obj.maxBasketLoss)) {
        maxBasketLoss = obj.maxBasketLoss;
      }
    }
  }

  let maxTotalOpenPositions = defaults.maxTotalOpenPositions;
  if (obj.maxTotalOpenPositions !== undefined) {
    if (
      typeof obj.maxTotalOpenPositions === 'number' &&
      Number.isInteger(obj.maxTotalOpenPositions) &&
      obj.maxTotalOpenPositions >= 3 &&
      obj.maxTotalOpenPositions <= 200
    ) {
      maxTotalOpenPositions = obj.maxTotalOpenPositions;
    } else {
      errors.maxTotalOpenPositions = 'Max total open positions must be between 3 and 200';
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
      obj.maxSpreadPoints <= 50000
    ) {
      maxSpreadPoints = obj.maxSpreadPoints;
    } else {
      errors.maxSpreadPoints = 'Max permitted spread must be between 1 and 50000 points';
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

  const includeManualTrades =
    typeof obj.includeManualTrades === 'boolean'
      ? obj.includeManualTrades
      : defaults.includeManualTrades;

  const orphanAction: RecoveryOrphanAction =
    typeof obj.orphanAction === 'string' &&
    (VALID_RECOVERY_ORPHAN_ACTIONS as readonly string[]).includes(obj.orphanAction)
      ? (obj.orphanAction as RecoveryOrphanAction)
      : defaults.orphanAction;

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    normalized: {
      enabled,
      martingaleEnabled: false,
      lossTriggerMode,
      triggerLossAmount,
      triggerAdversePips,
      tradesPerBatch,
      lotSizingMode,
      fixedRecoveryLots,
      maxBatches,
      batchStepLossAmount,
      batchStepPips,
      basketProfitTarget,
      enableMaxBasketLoss,
      maxBasketLoss,
      maxTotalOpenPositions,
      maxSpreadPoints,
      minFreeMargin,
      includeManualTrades,
      orphanAction,
    },
  };
}

export function buildRecoveryOrderComment(originalTicket: number, batchNumber: number): string {
  return `${BOT_RECOVERY_COMMENT_PREFIX}${originalTicket}-B${batchNumber}`.slice(0, 31);
}

export function isRecoveryOrderComment(comment?: string | null): boolean {
  const c = String(comment || '').trim();
  if (!c) return false;
  return (
    c.startsWith(BOT_RECOVERY_COMMENT_PREFIX) ||
    c.startsWith('MT5Trader-REC-') ||
    c.startsWith('ExnessMT5Trader-REC')
  );
}

export function parseRecoveryOrderComment(
  comment?: string | null
): { originalTicket: number; batchNumber: number } | null {
  const c = String(comment || '').trim();
  const match = c.match(/(?:MT5-REC-|MT5Trader-REC-|ExnessMT5Trader-REC-)(\d+)(?:-B(\d+))?/);
  if (!match) return null;
  const originalTicket = Number(match[1]);
  const batchNumber = match[2] ? Number(match[2]) : 1;
  if (!Number.isInteger(originalTicket) || originalTicket <= 0) return null;
  return {
    originalTicket,
    batchNumber: Number.isInteger(batchNumber) && batchNumber > 0 ? batchNumber : 1,
  };
}

/**
 * Only eligible original trades opened by this bot (verified by bot AUTO order comment,
 * persisted bot ticket record, or active recovery basket originalTicket+basketId — or manual
 * app/terminal trades ONLY when includeManualTrades is explicitly enabled) can start Recovery.
 * Never manages hedge legs, recovery legs, or unrelated third-party EA positions.
 */
export function isEligibleRecoveryOriginalTrade(
  trade: OpenTrade,
  recoveryBaskets: RecoveryBasket[],
  hedgeBaskets: HedgeBasket[],
  includeManualTrades: boolean,
  persistedAutoTickets?: ReadonlySet<number>
): boolean {
  if (isHedgeOrderComment(trade.comment) || isRecoveryOrderComment(trade.comment)) {
    return false;
  }

  for (const hb of hedgeBaskets) {
    if (
      hb.status !== 'BASKET_CLOSED' &&
      (hb.originalTicket === trade.id || hb.hedges.some((h) => h.ticket === trade.id))
    ) {
      return false;
    }
  }

  for (const rb of recoveryBaskets) {
    if (rb.legs.some((leg) => leg.ticket === trade.id)) {
      return false;
    }
  }

  const trimmed = trade.comment !== undefined ? trade.comment.trim() : undefined;
  if (trimmed !== undefined && trimmed.length > 0) {
    const isAllowedBotOrManualComment =
      isBotAutoComment(trimmed) || trimmed.startsWith(BOT_MANUAL_COMMENT);
    if (!isAllowedBotOrManualComment) {
      return false;
    }
  }

  const hasPersistedRecoveryBasket = recoveryBaskets.some(
    (rb) => Boolean(rb.basketId) && rb.originalTicket === trade.id
  );
  if (hasPersistedRecoveryBasket) {
    return true;
  }

  if (persistedAutoTickets?.has(trade.id)) {
    return !trimmed || isBotAutoComment(trimmed);
  }

  if (trade.source === 'AUTO') {
    if (trimmed !== undefined) {
      if (trimmed.length === 0) {
        return false;
      }
      return isBotAutoComment(trimmed);
    }
    return true;
  }

  if (includeManualTrades && trade.source === 'MANUAL') {
    const manualComment = trimmed ?? '';
    return manualComment.length === 0 || manualComment.startsWith(BOT_MANUAL_COMMENT);
  }

  return false;
}

/**
 * Flat non-martingale recovery volume: either matches original trade's lots
 * or uses the user's fixed recovery lot size, normalized to broker constraints.
 */
export function calculateRecoveryLegVolume(
  originalLots: number,
  config: Pick<AutomaticRecoveryConfig, 'lotSizingMode' | 'fixedRecoveryLots' | 'martingaleEnabled'>,
  market: Pick<MarketSymbol, 'volumeMin' | 'volumeMax' | 'volumeStep'>
): { ok: boolean; lots: number; reason?: string } {
  const rawTarget =
    config.lotSizingMode === 'FIXED_LOTS' ? config.fixedRecoveryLots : originalLots;
  if (!Number.isFinite(rawTarget) || rawTarget <= 0) {
    return { ok: false, lots: 0, reason: 'Recovery lot size must be greater than 0' };
  }

  const volMin = market.volumeMin && market.volumeMin > 0 ? market.volumeMin : 0.01;
  const volMax = market.volumeMax && market.volumeMax > 0 ? market.volumeMax : 100;
  const volStep = market.volumeStep && market.volumeStep > 0 ? market.volumeStep : 0.01;
  const precision =
    volStep >= 1
      ? 0
      : Math.min(8, Math.max(2, (String(volStep).split('.')[1] || '').length));

  const clamped = Math.min(volMax, Math.max(volMin, rawTarget));
  const steps = Math.floor((clamped + 1e-9) / volStep);
  let normalized = Number((steps * volStep).toFixed(precision));
  if (normalized + 1e-9 < volMin) {
    normalized = Number(volMin.toFixed(precision));
  }
  if (normalized > volMax) {
    normalized = Number(volMax.toFixed(precision));
  }

  if (normalized <= 0) {
    return { ok: false, lots: 0, reason: 'Normalized recovery volume is zero' };
  }
  return { ok: true, lots: normalized };
}

export function reconcileRecoveryBaskets(params: {
  existingBaskets: RecoveryBasket[];
  openTrades: OpenTrade[];
  closedTrades: ClosedTrade[];
  markets: MarketSymbol[];
  dataSourceMode: DataSourceMode;
  config: AutomaticRecoveryConfig;
  persistedBotRecords?: PersistedBotTradeRecord[];
  nowIso?: string;
}): RecoveryBasket[] {
  const {
    existingBaskets,
    openTrades,
    closedTrades,
    markets,
    dataSourceMode,
    config,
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
  const persistedRecoveryByTicket = new Map<number, PersistedBotTradeRecord>();
  for (const rec of persistedBotRecords ?? []) {
    if (rec.role === 'RECOVERY' && rec.originalTicket && rec.originalTicket > 0) {
      persistedRecoveryByTicket.set(rec.ticket, rec);
    }
  }

  const basketMap = new Map<number, RecoveryBasket>();
  for (const b of existingBaskets) {
    basketMap.set(b.originalTicket, {
      ...b,
      legs: b.legs.map((l) => ({ ...l })),
    });
  }

  // Re-discover recovery legs from MT5 position comments or persisted recovery ticket records after restart
  for (const t of openTrades) {
    const parsed = parseRecoveryOrderComment(t.comment);
    const persistedLeg = persistedRecoveryByTicket.get(t.id);
    const originalTicket = parsed?.originalTicket ?? persistedLeg?.originalTicket ?? null;
    const batchNumber = parsed?.batchNumber ?? 1;
    if (!originalTicket) continue;

    let basket = basketMap.get(originalTicket);
    if (!basket) {
      const origOpen = openByTicket.get(originalTicket);
      const origClosed = closedByTicket.get(originalTicket);
      const base = resolveApprovedInstrumentBase(t.symbol) ?? t.symbol;
      basket = {
        basketId: persistedLeg?.basketId || `recovery-${originalTicket}`,
        dataSourceMode,
        symbol: origOpen?.symbol ?? origClosed?.symbol ?? t.symbol,
        canonicalBase: base,
        originalTicket,
        originalSide: origOpen?.type ?? origClosed?.type ?? getOppositeSide(t.type),
        originalLots: origOpen?.lots ?? origClosed?.lots ?? t.lots,
        originalEntryPrice: origOpen?.entryPrice ?? origClosed?.entryPrice ?? t.entryPrice,
        originalCurrentPrice:
          origOpen?.currentPrice ?? origOpen?.entryPrice ?? t.currentPrice ?? t.entryPrice,
        originalFloatingProfit: origOpen ? computeTradeNetPnL(origOpen) : origClosed?.profit ?? 0,
        originalOpenTimeSec: origOpen?.openTimeSec,
        originalOpenedAt: origOpen?.openedAt ?? nowIso,
        originalComment: origOpen?.comment ?? BOT_AUTO_COMMENT,
        originalOpen: Boolean(origOpen),
        batchesOpened: batchNumber,
        legs: [],
        status: 'RECOVERY_ACTIVE',
        statusDetail: 'Recovered active recovery basket from MT5 positions',
        rejectionReason: null,
        adverseMovePips: 0,
        combinedNetPnL: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      basketMap.set(originalTicket, basket);
    }

    if (!basket.legs.some((l) => l.ticket === t.id)) {
      const batchLegs = basket.legs.filter((l) => l.batchNumber === batchNumber);
      const legRec: RecoveryLegRecord = {
        ticket: t.id,
        batchNumber,
        legIndex: batchLegs.length + 1,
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
        comment: t.comment || buildRecoveryOrderComment(originalTicket, batchNumber),
        isOpen: true,
      };
      basket.legs.push(legRec);
      basket.batchesOpened = Math.max(basket.batchesOpened, batchNumber);
    }
  }

  const updated: RecoveryBasket[] = [];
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

    let totalLegsPnL = 0;
    let openLegsCount = 0;
    let maxBatchSeen = basket.batchesOpened;
    basket.legs = basket.legs.map((leg) => {
      maxBatchSeen = Math.max(maxBatchSeen, leg.batchNumber);
      const openLeg = openByTicket.get(leg.ticket);
      const closedLeg = closedByTicket.get(leg.ticket);
      if (openLeg) {
        openLegsCount += 1;
        const net = computeTradeNetPnL(openLeg);
        totalLegsPnL += net;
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
      totalLegsPnL += closedNet;
      return {
        ...leg,
        currentPrice: closedLeg?.closePrice ?? leg.currentPrice,
        floatingProfit: closedNet,
        isOpen: false,
      };
    });

    basket.batchesOpened = maxBatchSeen;
    basket.combinedNetPnL = Number((basket.originalFloatingProfit + totalLegsPnL).toFixed(2));
    basket.updatedAt = nowIso;

    if (!basket.originalOpen && openLegsCount === 0) {
      basket.status = 'RECOVERY_CLOSED';
      basket.closedAt = basket.closedAt ?? nowIso;
      if (!basket.closeReason) {
        basket.closeReason = 'Positions closed';
      }
      basket.statusDetail = basket.closeReason;
    } else if (openLegsCount > 0 && basket.originalOpen) {
      if (basket.status !== 'RECOVERY_SUBMITTED') {
        basket.status = 'RECOVERY_ACTIVE';
      }
      basket.statusDetail = `Batch ${basket.batchesOpened}/${config.maxBatches} active (${openLegsCount} open recovery leg${openLegsCount === 1 ? '' : 's'})`;
    } else if (openLegsCount > 0 && !basket.originalOpen) {
      basket.status = 'RECOVERY_ACTIVE';
      basket.statusDetail =
        config.orphanAction === 'CLOSE_IMMEDIATELY'
          ? 'Original closed — closing remaining recovery legs'
          : `Original closed — tracking ${openLegsCount} leg(s) toward target`;
    }

    updated.push(basket);
  }

  return updated;
}

export interface RecoveryEvaluationContext {
  config: AutomaticRecoveryConfig;
  dataSourceMode: DataSourceMode;
  marginMode?: AccountMarginMode;
  tradeAllowed: boolean;
  freeMargin: number | null;
  openTrades: OpenTrade[];
  markets: MarketSymbol[];
  baskets: RecoveryBasket[];
  hedgeBaskets: HedgeBasket[];
  nowMs: number;
  inFlightOriginals: Set<number>;
  persistedAutoTickets?: ReadonlySet<number>;
  emergencyStopped: boolean;
}

export interface RecoveryCandidateDecision {
  originalTrade: OpenTrade;
  basket: RecoveryBasket;
  action:
    | 'MONITORING_NO_TRIGGER'
    | 'READY_FOR_BATCH'
    | 'BLOCKED'
    | 'MAX_BATCHES_REACHED';
  nextBatchNumber: number;
  tradesToOpen: number;
  oppositeSide: OrderSide;
  lotsPerTrade: number;
  adversePips: number;
  status: RecoveryStatusState;
  reason: string;
}

export function evaluateRecoveryCandidates(
  ctx: RecoveryEvaluationContext
): {
  decisions: RecoveryCandidateDecision[];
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
    hedgeBaskets,
    nowMs,
    inFlightOriginals,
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
      accountBlockedReason: `Automatic Recovery Trade System is disabled on ${marginMode} accounts because opposite trades net/close the original position instead of forming a recovery basket.`,
    };
  }

  if (emergencyStopped) {
    return {
      decisions: [],
      accountBlockedReason: 'Emergency Stop is active — new recovery batches paused',
    };
  }

  const decisions: RecoveryCandidateDecision[] = [];
  const basketByOrig = new Map<number, RecoveryBasket>();
  for (const b of baskets) {
    basketByOrig.set(b.originalTicket, b);
  }

  for (const trade of openTrades) {
    if (
      !isEligibleRecoveryOriginalTrade(
        trade,
        baskets,
        hedgeBaskets,
        config.includeManualTrades,
        persistedAutoTickets
      )
    ) {
      continue;
    }

    const market =
      markets.find((m) => m.symbol === trade.symbol) ||
      markets.find((m) => symbolsMatchCanonical(m.symbol, trade.symbol));
    const oppositeSide = getOppositeSide(trade.type);
    assertOppositeDirection(trade.type, oppositeSide, 'Automatic Recovery');
    const base = resolveApprovedInstrumentBase(trade.symbol) ?? trade.symbol;
    const origNetPnL = computeTradeNetPnL(trade);

    const existing = basketByOrig.get(trade.id);
    const basket: RecoveryBasket = existing
      ? {
          ...existing,
          symbol: trade.symbol,
          originalSide: trade.type,
          originalLots: trade.lots,
          originalEntryPrice: trade.entryPrice,
          originalFloatingProfit: origNetPnL,
          originalOpen: true,
          legs: existing.legs.map((l) => ({ ...l })),
        }
      : {
          basketId: `recovery-${trade.id}`,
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
          originalFloatingProfit: origNetPnL,
          originalOpenTimeSec: trade.openTimeSec,
          originalOpenedAt: trade.openedAt,
          originalComment: trade.comment || BOT_AUTO_COMMENT,
          originalOpen: true,
          batchesOpened: 0,
          legs: [],
          status: 'MONITORING_ORIGINAL',
          statusDetail: 'Monitoring original position',
          rejectionReason: null,
          adverseMovePips: 0,
          combinedNetPnL: origNetPnL,
          createdAt: new Date(nowMs).toISOString(),
          updatedAt: new Date(nowMs).toISOString(),
        };

    if (basket.status === 'RECOVERY_CLOSED') {
      continue;
    }

    const adversePips =
      market && market.bid > 0 && market.ask > 0
        ? calculateAdverseMovePips(trade, market).adversePips
        : basket.adverseMovePips;
    basket.adverseMovePips = adversePips;

    // Max batches reached guard
    if (basket.batchesOpened >= config.maxBatches) {
      basket.status = basket.legs.some((l) => l.isOpen) ? 'RECOVERY_ACTIVE' : 'MONITORING_ORIGINAL';
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'MAX_BATCHES_REACHED',
        nextBatchNumber: basket.batchesOpened,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: basket.status,
        reason: `Max recovery batches (${config.maxBatches}) active`,
      });
      continue;
    }

    const nextBatchNumber = basket.batchesOpened + 1;

    // Anti-spam cooldown between batches
    if (
      basket.batchesOpened > 0 &&
      typeof basket.lastBatchAtMs === 'number' &&
      nowMs - basket.lastBatchAtMs < 2000
    ) {
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'MONITORING_NO_TRIGGER',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: basket.status,
        reason: 'Batch cooldown active',
      });
      continue;
    }

    // Check trigger threshold for Batch 1 vs Batch 2..N
    let triggered = false;
    let triggerDescription = '';
    if (config.lossTriggerMode === 'ADVERSE_PIPS') {
      const requiredPips =
        config.triggerAdversePips + (nextBatchNumber - 1) * config.batchStepPips;
      const minStepFromPrev =
        nextBatchNumber === 1
          ? requiredPips
          : Math.max(
              requiredPips,
              (basket.lastBatchAdversePips ?? config.triggerAdversePips) + config.batchStepPips
            );
      triggered = adversePips >= minStepFromPrev;
      triggerDescription = triggered
        ? `Adverse move ${adversePips.toFixed(1)} pips >= ${minStepFromPrev.toFixed(1)} pips`
        : `Adverse move ${adversePips.toFixed(1)} / ${minStepFromPrev.toFixed(1)} pips`;
    } else {
      const requiredLoss =
        config.triggerLossAmount + (nextBatchNumber - 1) * config.batchStepLossAmount;
      if (nextBatchNumber === 1) {
        triggered = origNetPnL <= -requiredLoss;
        triggerDescription = triggered
          ? `Original loss ${origNetPnL.toFixed(2)} <= -${requiredLoss.toFixed(2)}`
          : `Original P&L ${origNetPnL >= 0 ? '+' : ''}${origNetPnL.toFixed(2)} (trigger -${requiredLoss.toFixed(2)})`;
      } else {
        const prevAnchor = basket.lastBatchEntryCombinedPnL ?? -config.triggerLossAmount;
        const worsenedCombined =
          basket.combinedNetPnL <= -requiredLoss &&
          basket.combinedNetPnL <= prevAnchor - config.batchStepLossAmount;
        const worsenedOriginal = origNetPnL <= -requiredLoss;
        triggered = worsenedCombined || worsenedOriginal;
        triggerDescription = triggered
          ? `Batch ${nextBatchNumber} drawdown triggered (Net ${basket.combinedNetPnL.toFixed(2)}, Orig ${origNetPnL.toFixed(2)}, threshold -${requiredLoss.toFixed(2)})`
          : `Monitoring for Batch ${nextBatchNumber} (threshold -${requiredLoss.toFixed(2)})`;
      }
    }

    if (!triggered) {
      if (basket.batchesOpened === 0) {
        basket.status = 'MONITORING_ORIGINAL';
      } else {
        basket.status = 'RECOVERY_ACTIVE';
      }
      basket.statusDetail = triggerDescription;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'MONITORING_NO_TRIGGER',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: basket.status,
        reason: triggerDescription,
      });
      continue;
    }

    // In-flight duplicate guard
    if (inFlightOriginals.has(trade.id) || basket.status === 'RECOVERY_SUBMITTED') {
      basket.status = 'RECOVERY_SUBMITTED';
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: 'RECOVERY_SUBMITTED',
        reason: 'Recovery batch submission already in flight',
      });
      continue;
    }

    basket.status = 'LOSS_TRIGGER_REACHED';
    basket.statusDetail = triggerDescription;

    if (!market || market.bid <= 0 || market.ask <= 0) {
      const reason = `Live bid/ask quotes unavailable for ${trade.symbol}`;
      basket.status = 'RECOVERY_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: 'RECOVERY_REJECTED',
        reason,
      });
      continue;
    }

    if (dataSourceMode === 'LIVE_MT5' && (!tradeAllowed || market.tradable === false)) {
      const reason = !tradeAllowed
        ? 'MT5 AutoTrading disabled'
        : market.untradableReason || `${market.symbol} not tradable`;
      basket.status = 'RECOVERY_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: 'RECOVERY_REJECTED',
        reason,
      });
      continue;
    }

    if (openTrades.length + config.tradesPerBatch > config.maxTotalOpenPositions) {
      const reason = `Batch of ${config.tradesPerBatch} would exceed Max Total Open Positions (${openTrades.length}/${config.maxTotalOpenPositions})`;
      basket.status = 'RECOVERY_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: 'RECOVERY_REJECTED',
        reason,
      });
      continue;
    }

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
      basket.status = 'RECOVERY_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: 'RECOVERY_REJECTED',
        reason,
      });
      continue;
    }

    if (
      config.minFreeMargin > 0 &&
      (freeMargin === null || !Number.isFinite(freeMargin) || freeMargin < config.minFreeMargin)
    ) {
      const availStr = freeMargin !== null && Number.isFinite(freeMargin) ? freeMargin.toFixed(2) : 'N/A';
      const reason = `Insufficient free margin (${availStr} < required ${config.minFreeMargin.toFixed(2)})`;
      basket.status = 'RECOVERY_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: 'RECOVERY_REJECTED',
        reason,
      });
      continue;
    }

    const volCalc = calculateRecoveryLegVolume(trade.lots, config, market);
    if (!volCalc.ok) {
      const reason = volCalc.reason || 'Invalid recovery lot size';
      basket.status = 'RECOVERY_REJECTED';
      basket.rejectionReason = reason;
      basket.statusDetail = reason;
      decisions.push({
        originalTrade: trade,
        basket,
        action: 'BLOCKED',
        nextBatchNumber,
        tradesToOpen: 0,
        oppositeSide,
        lotsPerTrade: 0,
        adversePips,
        status: 'RECOVERY_REJECTED',
        reason,
      });
      continue;
    }

    decisions.push({
      originalTrade: trade,
      basket,
      action: 'READY_FOR_BATCH',
      nextBatchNumber,
      tradesToOpen: config.tradesPerBatch,
      oppositeSide,
      lotsPerTrade: volCalc.lots,
      adversePips,
      status: 'LOSS_TRIGGER_REACHED',
      reason: `${triggerDescription} — opening Batch ${nextBatchNumber}/${config.maxBatches} (${config.tradesPerBatch}x ${oppositeSide} @ ${volCalc.lots.toFixed(2)} lots)`,
    });
  }

  return { decisions, accountBlockedReason: null };
}

export interface RecoveryExitDecision {
  shouldExit: boolean;
  reason: string;
  closeCategory:
    | 'Recovery Basket Target'
    | 'Recovery Max Loss Limit'
    | 'Recovery Orphan Close'
    | 'Manual Recovery Close';
  orderedTicketsToClose: number[];
}

export function evaluateRecoveryExitDecision(
  basket: RecoveryBasket,
  config: AutomaticRecoveryConfig
): RecoveryExitDecision {
  const openLegs = basket.legs.filter((l) => l.isOpen);
  if (!basket.originalOpen && openLegs.length === 0) {
    return {
      shouldExit: false,
      reason: 'Recovery basket already closed',
      closeCategory: 'Recovery Basket Target',
      orderedTicketsToClose: [],
    };
  }

  // Only manage basket exit once at least 1 recovery trade has been opened
  if (basket.legs.length === 0 || openLegs.length === 0) {
    return {
      shouldExit: false,
      reason: 'No open recovery legs',
      closeCategory: 'Recovery Basket Target',
      orderedTicketsToClose: [],
    };
  }

  const allOpenTickets = [
    ...(basket.originalOpen ? [basket.originalTicket] : []),
    ...openLegs.map((l) => l.ticket),
  ];

  // Profit Target check first: close ALL trades in that recovery basket (winning & losing)
  if (basket.combinedNetPnL >= config.basketProfitTarget) {
    return {
      shouldExit: true,
      reason: `Recovery basket net profit target reached (${basket.combinedNetPnL.toFixed(
        2
      )} >= +${config.basketProfitTarget.toFixed(2)}) — closing all ${allOpenTickets.length} positions`,
      closeCategory: 'Recovery Basket Target',
      orderedTicketsToClose: allOpenTickets,
    };
  }

  // Max Basket-Loss Limit check: close ALL trades in that recovery basket
  if (
    config.enableMaxBasketLoss &&
    config.maxBasketLoss > 0 &&
    basket.combinedNetPnL <= -config.maxBasketLoss
  ) {
    return {
      shouldExit: true,
      reason: `Recovery max basket-loss limit hit (${basket.combinedNetPnL.toFixed(
        2
      )} <= -${config.maxBasketLoss.toFixed(2)}) — closing all ${allOpenTickets.length} positions`,
      closeCategory: 'Recovery Max Loss Limit',
      orderedTicketsToClose: allOpenTickets,
    };
  }

  // Orphan recovery handling if original trade closed independently
  if (!basket.originalOpen && config.orphanAction === 'CLOSE_IMMEDIATELY') {
    return {
      shouldExit: true,
      reason: `Original trade #${basket.originalTicket} closed — closing remaining recovery leg(s)`,
      closeCategory: 'Recovery Orphan Close',
      orderedTicketsToClose: openLegs.map((l) => l.ticket),
    };
  }

  return {
    shouldExit: false,
    reason: `Recovery basket active (Net P&L: ${basket.combinedNetPnL.toFixed(2)} / Target: +${config.basketProfitTarget.toFixed(2)})`,
    closeCategory: 'Recovery Basket Target',
    orderedTicketsToClose: [],
  };
}
