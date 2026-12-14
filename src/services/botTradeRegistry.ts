import { HedgeBasket, OrderSide, RecoveryBasket } from '../types/trading';

export type BotTradeRole = 'AUTO' | 'MANUAL' | 'HEDGE' | 'RECOVERY';

export interface PersistedBotTradeRecord {
  ticket: number;
  symbol: string;
  side: OrderSide;
  role: BotTradeRole;
  originalTicket?: number;
  basketId?: string;
  comment?: string;
  openedAt: string;
}

export interface KnownBotTicketSets {
  autoOriginalTickets: Set<number>;
  manualAppTickets: Set<number>;
  hedgeLegTickets: Set<number>;
  recoveryLegTickets: Set<number>;
  allBotManagedTickets: Set<number>;
}

const STORAGE_KEY = 'exness_mt5_bot_trade_registry_v1';
const MAX_RECORDS = 400;

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in private/restricted environments
  }
  return null;
}

export function sanitizePersistedBotTradeRecords(raw: unknown): PersistedBotTradeRecord[] {
  if (!Array.isArray(raw)) return [];
  const dedup = new Map<number, PersistedBotTradeRecord>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const ticket = Number(obj.ticket);
    const symbol = typeof obj.symbol === 'string' ? obj.symbol.trim() : '';
    const side = obj.side === 'BUY' || obj.side === 'SELL' ? obj.side : null;
    const role =
      obj.role === 'AUTO' ||
      obj.role === 'MANUAL' ||
      obj.role === 'HEDGE' ||
      obj.role === 'RECOVERY'
        ? obj.role
        : null;
    if (!Number.isInteger(ticket) || ticket <= 0 || !symbol || !side || !role) {
      continue;
    }
    const origTicketRaw = Number(obj.originalTicket);
    dedup.set(ticket, {
      ticket,
      symbol,
      side,
      role,
      ...(Number.isInteger(origTicketRaw) && origTicketRaw > 0
        ? { originalTicket: origTicketRaw }
        : {}),
      ...(typeof obj.basketId === 'string' && obj.basketId.trim()
        ? { basketId: obj.basketId.trim() }
        : {}),
      ...(typeof obj.comment === 'string' && obj.comment.trim()
        ? { comment: obj.comment.trim().slice(0, 31) }
        : {}),
      openedAt:
        typeof obj.openedAt === 'string' && obj.openedAt.trim()
          ? obj.openedAt
          : new Date().toISOString(),
    });
  }
  return Array.from(dedup.values()).slice(-MAX_RECORDS);
}

export function loadPersistedBotTradeRecords(): PersistedBotTradeRecord[] {
  const storage = getSafeStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return [];
    return sanitizePersistedBotTradeRecords(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function savePersistedBotTradeRecords(
  records: PersistedBotTradeRecord[]
): PersistedBotTradeRecord[] {
  const sanitized = sanitizePersistedBotTradeRecords(records);
  const storage = getSafeStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore quota/storage errors
    }
  }
  return sanitized;
}

export function upsertPersistedBotTradeRecord(
  existing: PersistedBotTradeRecord[],
  record: PersistedBotTradeRecord
): PersistedBotTradeRecord[] {
  if (!Number.isInteger(record.ticket) || record.ticket <= 0) {
    return existing;
  }
  const filtered = existing.filter((r) => r.ticket !== record.ticket);
  return sanitizePersistedBotTradeRecords([...filtered, record]);
}

export function collectKnownBotTicketSets(params: {
  persistedRecords?: PersistedBotTradeRecord[];
  hedgeBaskets?: HedgeBasket[];
  recoveryBaskets?: RecoveryBasket[];
}): KnownBotTicketSets {
  const autoOriginalTickets = new Set<number>();
  const manualAppTickets = new Set<number>();
  const hedgeLegTickets = new Set<number>();
  const recoveryLegTickets = new Set<number>();
  const allBotManagedTickets = new Set<number>();

  for (const rec of params.persistedRecords ?? []) {
    if (!Number.isInteger(rec.ticket) || rec.ticket <= 0) continue;
    if (rec.role === 'AUTO') {
      autoOriginalTickets.add(rec.ticket);
      allBotManagedTickets.add(rec.ticket);
    } else if (rec.role === 'MANUAL') {
      manualAppTickets.add(rec.ticket);
    } else if (rec.role === 'HEDGE') {
      hedgeLegTickets.add(rec.ticket);
      allBotManagedTickets.add(rec.ticket);
      if (rec.originalTicket && rec.originalTicket > 0 && !manualAppTickets.has(rec.originalTicket)) {
        autoOriginalTickets.add(rec.originalTicket);
        allBotManagedTickets.add(rec.originalTicket);
      }
    } else if (rec.role === 'RECOVERY') {
      recoveryLegTickets.add(rec.ticket);
      allBotManagedTickets.add(rec.ticket);
    }
  }

  for (const hb of params.hedgeBaskets ?? []) {
    if (!hb.basketId) continue;
    const origComment = String(hb.originalComment || '').trim();
    const isManualOrig = origComment.startsWith('ExnessMT5Trader-MANUAL');
    if (Number.isInteger(hb.originalTicket) && hb.originalTicket > 0 && !isManualOrig) {
      autoOriginalTickets.add(hb.originalTicket);
      allBotManagedTickets.add(hb.originalTicket);
    }
    for (const h of hb.hedges) {
      if (Number.isInteger(h.ticket) && h.ticket > 0) {
        hedgeLegTickets.add(h.ticket);
        allBotManagedTickets.add(h.ticket);
      }
    }
  }

  for (const rb of params.recoveryBaskets ?? []) {
    if (!rb.basketId) continue;
    const origComment = String(rb.originalComment || '').trim();
    const isManualOrig = origComment.startsWith('ExnessMT5Trader-MANUAL');
    if (Number.isInteger(rb.originalTicket) && rb.originalTicket > 0) {
      if (isManualOrig || manualAppTickets.has(rb.originalTicket)) {
        manualAppTickets.add(rb.originalTicket);
      } else if (origComment.startsWith('ExnessMT5Trader-AUTO') || origComment.startsWith('MT5Trader-AUTO')) {
        autoOriginalTickets.add(rb.originalTicket);
        allBotManagedTickets.add(rb.originalTicket);
      }
    }
    for (const l of rb.legs) {
      if (Number.isInteger(l.ticket) && l.ticket > 0) {
        recoveryLegTickets.add(l.ticket);
        allBotManagedTickets.add(l.ticket);
      }
    }
  }

  return {
    autoOriginalTickets,
    manualAppTickets,
    hedgeLegTickets,
    recoveryLegTickets,
    allBotManagedTickets,
  };
}
