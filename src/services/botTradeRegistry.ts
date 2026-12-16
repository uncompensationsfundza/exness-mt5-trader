import { OrderSide } from '../types/trading';

export type BotTradeRole = 'AUTO' | 'MANUAL';

export interface PersistedBotTradeRecord {
  ticket: number;
  symbol: string;
  side: OrderSide;
  role: BotTradeRole;
  comment?: string;
  openedAt: string;
}

export interface KnownBotTicketSets {
  autoOriginalTickets: Set<number>;
  manualAppTickets: Set<number>;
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
    const role = obj.role === 'AUTO' || obj.role === 'MANUAL' ? obj.role : null;
    if (!Number.isInteger(ticket) || ticket <= 0 || !symbol || !side || !role) {
      continue;
    }
    dedup.set(ticket, {
      ticket,
      symbol,
      side,
      role,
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
}): KnownBotTicketSets {
  const autoOriginalTickets = new Set<number>();
  const manualAppTickets = new Set<number>();
  const allBotManagedTickets = new Set<number>();

  for (const rec of params.persistedRecords ?? []) {
    if (!Number.isInteger(rec.ticket) || rec.ticket <= 0) continue;
    if (rec.role === 'AUTO') {
      autoOriginalTickets.add(rec.ticket);
      allBotManagedTickets.add(rec.ticket);
    } else if (rec.role === 'MANUAL') {
      manualAppTickets.add(rec.ticket);
    }
  }

  return {
    autoOriginalTickets,
    manualAppTickets,
    allBotManagedTickets,
  };
}
