import { MarketSymbol, SymbolAvailabilityStatus } from '../types/trading';

export const APPROVED_INSTRUMENT_BASES = [
  'EURUSD',
  'USDJPY',
  'GBPUSD',
  'AUDUSD',
  'USDCAD',
  'XAUUSD',
  'BTCUSD',
  'ETHUSD',
] as const;

export type ApprovedInstrumentBase = (typeof APPROVED_INSTRUMENT_BASES)[number];

export interface InstrumentMetadata {
  base: ApprovedInstrumentBase;
  defaultSymbol: string;
  displayName: string;
  category: 'Forex' | 'Metals' | 'Crypto';
  decimals: number;
  pipSize: number;
  contractSize: number;
  defaultSpreadPips: number;
}

export const APPROVED_INSTRUMENT_METADATA: Record<ApprovedInstrumentBase, InstrumentMetadata> = {
  EURUSD: {
    base: 'EURUSD',
    defaultSymbol: 'EURUSDm',
    displayName: 'Euro / US Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    defaultSpreadPips: 0.8,
  },
  USDJPY: {
    base: 'USDJPY',
    defaultSymbol: 'USDJPYm',
    displayName: 'US Dollar / Japanese Yen',
    category: 'Forex',
    decimals: 3,
    pipSize: 0.01,
    contractSize: 100000,
    defaultSpreadPips: 1.0,
  },
  GBPUSD: {
    base: 'GBPUSD',
    defaultSymbol: 'GBPUSDm',
    displayName: 'British Pound / US Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    defaultSpreadPips: 1.0,
  },
  AUDUSD: {
    base: 'AUDUSD',
    defaultSymbol: 'AUDUSDm',
    displayName: 'Australian Dollar / US Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    defaultSpreadPips: 1.0,
  },
  USDCAD: {
    base: 'USDCAD',
    defaultSymbol: 'USDCADm',
    displayName: 'US Dollar / Canadian Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    defaultSpreadPips: 1.1,
  },
  XAUUSD: {
    base: 'XAUUSD',
    defaultSymbol: 'XAUUSDm',
    displayName: 'Gold / US Dollar',
    category: 'Metals',
    decimals: 2,
    pipSize: 0.1,
    contractSize: 100,
    defaultSpreadPips: 2.0,
  },
  BTCUSD: {
    base: 'BTCUSD',
    defaultSymbol: 'BTCUSDm',
    displayName: 'Bitcoin / US Dollar',
    category: 'Crypto',
    decimals: 2,
    pipSize: 1.0,
    contractSize: 1,
    defaultSpreadPips: 18.0,
  },
  ETHUSD: {
    base: 'ETHUSD',
    defaultSymbol: 'ETHUSDm',
    displayName: 'Ethereum / US Dollar',
    category: 'Crypto',
    decimals: 2,
    pipSize: 1.0,
    contractSize: 1,
    defaultSpreadPips: 2.0,
  },
};

export const DEFAULT_APPROVED_BROKER_SYMBOLS: readonly string[] = APPROVED_INSTRUMENT_BASES.map(
  (base) => APPROVED_INSTRUMENT_METADATA[base].defaultSymbol
);

const APPROVED_SUFFIX_RE =
  /^(?:\.|[._-]?(?:M|C|R|Z|A|B|E|I|S|P|F|K|V|X|PRO|RAW|ECN|STD|CENT|MINI|MICRO|ZERO|PRIME|VIP|CASH|CFD|\d+)(?:\.[A-Z0-9]+)?|#|\+)$/i;

const SPLIT_PAIR_RE = /^([A-Z]{3})[/-]?([A-Z]{3})(.*)$/;

function splitApprovedBaseAndSuffix(
  rawSymbol: string
): { base: ApprovedInstrumentBase; suffix: string } | null {
  const cleaned = rawSymbol.trim().toUpperCase();
  if (!cleaned) return null;

  for (const base of APPROVED_INSTRUMENT_BASES) {
    if (cleaned === base) {
      return { base, suffix: '' };
    }
    if (cleaned.startsWith(base)) {
      const rest = cleaned.slice(base.length);
      if (APPROVED_SUFFIX_RE.test(rest)) {
        return { base, suffix: rest };
      }
    }
  }

  const m = SPLIT_PAIR_RE.exec(cleaned);
  if (m) {
    const joined = `${m[1]}${m[2]}`;
    const rest = m[3] || '';
    if (
      (APPROVED_INSTRUMENT_BASES as readonly string[]).includes(joined) &&
      (rest === '' || APPROVED_SUFFIX_RE.test(rest))
    ) {
      return { base: joined as ApprovedInstrumentBase, suffix: rest };
    }
  }

  return null;
}

/**
 * Strips known broker/MT5 suffixes (e.g. `m`, `c`, `r`, `z`, `.`, `.m`, `_m`, `pro`, `raw`, `ecn`, `.a`, `+`, `#`)
 * and slash/dash separators (`BTC/USD`, `ETH-USD`) cleanly without stripping base currency characters.
 */
export function canonicalInstrumentBase(rawSymbol: string): string {
  const split = splitApprovedBaseAndSuffix(rawSymbol);
  if (split) return split.base;
  const cleaned = rawSymbol.trim().toUpperCase();
  if (!cleaned) return '';
  return cleaned.replace(/([._-]?(M|C|R|Z))$/i, '');
}

export function resolveApprovedInstrumentBase(rawSymbol: string): ApprovedInstrumentBase | null {
  const split = splitApprovedBaseAndSuffix(rawSymbol);
  return split ? split.base : null;
}

export function isApprovedInstrumentSymbol(rawSymbol: string): boolean {
  return resolveApprovedInstrumentBase(rawSymbol) !== null;
}

export function isCryptoInstrumentSymbol(rawSymbol: string): boolean {
  const base = resolveApprovedInstrumentBase(rawSymbol);
  if (base === 'BTCUSD' || base === 'ETHUSD') return true;
  const upper = rawSymbol.trim().toUpperCase();
  return upper.includes('BTC') || upper.includes('ETH');
}

export function symbolsMatchCanonical(a: string, b: string): boolean {
  const aBase = resolveApprovedInstrumentBase(a);
  const bBase = resolveApprovedInstrumentBase(b);
  if (aBase && bBase) {
    return aBase === bBase;
  }
  return a.trim().toUpperCase() === b.trim().toUpperCase();
}

export function normalizeApprovedSymbolList(symbols: readonly string[]): string[] {
  const out: string[] = [];
  const seenBases = new Set<ApprovedInstrumentBase>();
  for (const raw of symbols) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) continue;
    const base = resolveApprovedInstrumentBase(clean);
    if (!base || seenBases.has(base)) continue;
    seenBases.add(base);
    out.push(clean);
  }
  return out;
}

function suffixRank(symbolName: string, base: ApprovedInstrumentBase, preferredSuffix?: string): number {
  const split = splitApprovedBaseAndSuffix(symbolName);
  const rest = split ? split.suffix : symbolName.toUpperCase().slice(base.length);
  if (preferredSuffix && rest.toLowerCase() === preferredSuffix.toLowerCase()) return 0;
  const order = [
    '.M',
    '_M',
    'M',
    '',
    'C',
    'R',
    'Z',
    '.',
    '.C',
    '.R',
    '.Z',
    '.A',
    '.B',
    '.E',
    '.I',
    '.S',
    '.P',
    '.F',
    '.V',
    '.X',
    'PRO',
    '.PRO',
    '_PRO',
    '-PRO',
    'RAW',
    '.RAW',
    '_RAW',
    '-RAW',
    'ECN',
    '.ECN',
    '_ECN',
    '-ECN',
    'STD',
    '.STD',
    'MICRO',
    '.MICRO',
    'MINI',
    'CASH',
    '.CASH',
    'VIP',
    '+',
    '#',
  ];
  const idx = order.indexOf(rest);
  if (idx !== -1) return idx + 1;
  return 55 + rest.length;
}

export function inferPreferredSuffix(liveSymbols: readonly MarketSymbol[], preferredSymbol?: string): string {
  if (preferredSymbol) {
    const split = splitApprovedBaseAndSuffix(preferredSymbol);
    if (split) {
      return split.suffix;
    }
  }
  for (const sym of liveSymbols) {
    const split = splitApprovedBaseAndSuffix(sym.symbol);
    if (split) {
      return split.suffix;
    }
  }
  return 'm';
}

export interface MarketAvailabilityClassification {
  status: SymbolAvailabilityStatus;
  shortLabel: string;
  detail: string;
  available: boolean;
  foundOnBroker: boolean;
}

export function classifyMarketAvailability(market: {
  symbol: string;
  tradable?: boolean;
  quotePending?: boolean;
  untradableReason?: string | null;
  availabilityStatus?: SymbolAvailabilityStatus;
}): MarketAvailabilityClassification {
  const reason = market.untradableReason || '';
  if (market.availabilityStatus === 'MISSING' || reason.startsWith('Unavailable:')) {
    return {
      status: 'MISSING',
      shortLabel: 'Not on MT5',
      detail: reason || `${market.symbol} not found on connected MT5 terminal`,
      available: false,
      foundOnBroker: false,
    };
  }
  if (
    market.availabilityStatus === 'SELECT_FAILED' ||
    /MarketWatch selection failed|symbol_select/i.test(reason)
  ) {
    return {
      status: 'SELECT_FAILED',
      shortLabel: 'MW Blocked',
      detail: reason || 'MarketWatch selection failed',
      available: false,
      foundOnBroker: true,
    };
  }
  if (market.availabilityStatus === 'TRADING_DISABLED' || /Trading disabled/i.test(reason)) {
    return {
      status: 'TRADING_DISABLED',
      shortLabel: 'Disabled',
      detail: reason || 'Trading disabled on symbol by broker',
      available: false,
      foundOnBroker: true,
    };
  }
  if (market.availabilityStatus === 'CLOSE_ONLY' || /Close-only/i.test(reason)) {
    return {
      status: 'CLOSE_ONLY',
      shortLabel: 'Close-Only',
      detail: reason || 'Close-only mode active',
      available: false,
      foundOnBroker: true,
    };
  }
  if (
    market.availabilityStatus === 'WAITING_QUOTE' ||
    market.quotePending ||
    /Waiting for initial quote/i.test(reason)
  ) {
    return {
      status: 'WAITING_QUOTE',
      shortLabel: 'Waiting Quote',
      detail: reason || 'Waiting for initial quote after MarketWatch activation',
      available: false,
      foundOnBroker: true,
    };
  }
  if (market.availabilityStatus === 'MARKET_CLOSED' || market.tradable === false) {
    return {
      status: 'MARKET_CLOSED',
      shortLabel: 'Closed',
      detail: reason || 'Market closed or no live quote',
      available: false,
      foundOnBroker: true,
    };
  }
  return {
    status: 'AVAILABLE',
    shortLabel: 'Available',
    detail: 'Connected & tradable on MT5',
    available: true,
    foundOnBroker: true,
  };
}

export interface UniverseResolutionResult {
  markets: MarketSymbol[];
  resolvedByBase: Record<ApprovedInstrumentBase, MarketSymbol | null>;
  unavailableBases: ApprovedInstrumentBase[];
}

export function createUnavailableMarketPlaceholder(base: ApprovedInstrumentBase): MarketSymbol {
  const meta = APPROVED_INSTRUMENT_METADATA[base];
  return {
    symbol: meta.base,
    canonicalBase: meta.base,
    displayName: meta.displayName,
    category: meta.category,
    decimals: meta.decimals,
    pipSize: meta.pipSize,
    contractSize: meta.contractSize,
    spreadPips: meta.defaultSpreadPips,
    confluenceScore: 0,
    bias: 'Waiting',
    bid: 0,
    ask: 0,
    dayChange: 0,
    dayChangePct: 0,
    candles: [],
    availabilityStatus: 'MISSING',
    tradable: false,
    untradableReason: `Unavailable: ${base} could not be resolved on connected MT5 account`,
    enabled: false,
  };
}

/**
 * Restricts any live MT5 symbol payload strictly to the 8 approved instruments,
 * automatically resolving broker suffixes (e.g. `m`, `c`, `r`, `z`, `.r`, slash/dot, plain) without
 * substituting any other instrument when a pair is missing.
 */
export function resolveUniverseFromLiveSymbols(
  liveSymbols: readonly MarketSymbol[],
  options: {
    preferredSymbol?: string;
    disabledSymbols?: ReadonlySet<string>;
  } = {}
): UniverseResolutionResult {
  const preferredSuffix = inferPreferredSuffix(liveSymbols, options.preferredSymbol);
  const disabledCanonical = new Set<ApprovedInstrumentBase>();
  if (options.disabledSymbols) {
    for (const s of options.disabledSymbols) {
      const b = resolveApprovedInstrumentBase(s);
      if (b) disabledCanonical.add(b);
    }
  }

  const markets: MarketSymbol[] = [];
  const unavailableBases: ApprovedInstrumentBase[] = [];
  const resolvedByBase = {} as Record<ApprovedInstrumentBase, MarketSymbol | null>;

  for (const base of APPROVED_INSTRUMENT_BASES) {
    const matches = liveSymbols
      .filter((s) => resolveApprovedInstrumentBase(s.symbol) === base)
      .sort((a, b) => {
        const aTradable = a.tradable === false ? 1 : 0;
        const bTradable = b.tradable === false ? 1 : 0;
        if (aTradable !== bTradable) return aTradable - bTradable;
        const aDisabled = /Trading disabled/i.test(a.untradableReason || '') ? 1 : 0;
        const bDisabled = /Trading disabled/i.test(b.untradableReason || '') ? 1 : 0;
        if (aDisabled !== bDisabled) return aDisabled - bDisabled;
        return suffixRank(a.symbol, base, preferredSuffix) - suffixRank(b.symbol, base, preferredSuffix);
      });

    if (matches.length > 0) {
      const chosen = matches[0];
      resolvedByBase[base] = chosen;
      markets.push({
        ...chosen,
        canonicalBase: base,
        enabled: !disabledCanonical.has(base),
      });
    } else {
      resolvedByBase[base] = null;
      unavailableBases.push(base);
      markets.push(createUnavailableMarketPlaceholder(base));
    }
  }

  return {
    markets,
    resolvedByBase,
    unavailableBases,
  };
}

export function buildPrioritySymbolRequests(preferredSymbol?: string): string[] {
  const list: string[] = [];
  if (preferredSymbol && isApprovedInstrumentSymbol(preferredSymbol)) {
    list.push(preferredSymbol.trim());
  }
  for (const base of APPROVED_INSTRUMENT_BASES) {
    const slashBase = `${base.slice(0, 3)}/${base.slice(3)}`;
    list.push(
      `${base}m`,
      `${base}.m`,
      `${base}_m`,
      base,
      `${base}c`,
      `${base}.r`,
      `${base}.a`,
      `${base}.i`,
      `${base}r`,
      `${base}z`,
      `${base}.`,
      `${base}pro`,
      `${base}.pro`,
      `${base}raw`,
      `${base}.raw`,
      `${base}ecn`,
      `${base}.ecn`,
      `${base}micro`,
      `${base}+`,
      `${base}#`,
      slashBase
    );
  }
  return Array.from(new Set(list));
}
