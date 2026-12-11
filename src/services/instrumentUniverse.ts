import { MarketSymbol } from '../types/trading';

export const APPROVED_INSTRUMENT_BASES = [
  'EURUSD',
  'USDJPY',
  'GBPUSD',
  'AUDUSD',
  'USDCAD',
  'XAUUSD',
] as const;

export type ApprovedInstrumentBase = (typeof APPROVED_INSTRUMENT_BASES)[number];

export interface InstrumentMetadata {
  base: ApprovedInstrumentBase;
  defaultSymbol: string;
  displayName: string;
  category: 'Forex' | 'Metals';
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
};

export const DEFAULT_APPROVED_BROKER_SYMBOLS: readonly string[] = APPROVED_INSTRUMENT_BASES.map(
  (base) => APPROVED_INSTRUMENT_METADATA[base].defaultSymbol
);

/**
 * Strips known broker/MT5 suffixes (e.g. `m`, `c`, `r`, `z`, `.m`, `_m`, `pro`, `raw`, `ecn`, `.a`, `+`, `#`)
 * cleanly without stripping base currency characters.
 */
export function canonicalInstrumentBase(rawSymbol: string): string {
  const cleaned = rawSymbol.trim().toUpperCase();
  if (!cleaned) return '';

  for (const base of APPROVED_INSTRUMENT_BASES) {
    if (cleaned === base) return base;
  }

  // Exact prefix followed purely by non-cross suffix characters (no trailing pair codes like JPY/GBP)
  for (const base of APPROVED_INSTRUMENT_BASES) {
    if (cleaned.startsWith(base)) {
      const rest = cleaned.slice(base.length);
      if (
        /^([._-]?(M|C|R|Z|A|B|E|I|S|P|PRO|RAW|ECN|STD|CENT|MINI|MICRO|ZERO|PRIME|#|\+|\d+))$/i.test(
          rest
        )
      ) {
        return base;
      }
    }
  }

  return cleaned.replace(/([._-]?(M|C|R|Z))$/i, '');
}

export function resolveApprovedInstrumentBase(rawSymbol: string): ApprovedInstrumentBase | null {
  const base = canonicalInstrumentBase(rawSymbol);
  if ((APPROVED_INSTRUMENT_BASES as readonly string[]).includes(base)) {
    return base as ApprovedInstrumentBase;
  }
  return null;
}

export function isApprovedInstrumentSymbol(rawSymbol: string): boolean {
  return resolveApprovedInstrumentBase(rawSymbol) !== null;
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
  const rest = symbolName.toUpperCase().slice(base.length);
  if (preferredSuffix && rest.toLowerCase() === preferredSuffix.toLowerCase()) return 0;
  const order = [
    '.M',
    '_M',
    'M',
    '',
    'C',
    'R',
    'Z',
    '.C',
    '.R',
    '.Z',
    '.A',
    '.B',
    '.E',
    '.I',
    '.S',
    '.P',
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
    '+',
    '#',
  ];
  const idx = order.indexOf(rest);
  if (idx !== -1) return idx + 1;
  return 45 + rest.length;
}

export function inferPreferredSuffix(liveSymbols: readonly MarketSymbol[], preferredSymbol?: string): string {
  if (preferredSymbol) {
    const prefBase = resolveApprovedInstrumentBase(preferredSymbol);
    if (prefBase) {
      return preferredSymbol.trim().slice(prefBase.length);
    }
  }
  for (const sym of liveSymbols) {
    const base = resolveApprovedInstrumentBase(sym.symbol);
    if (base) {
      return sym.symbol.trim().slice(base.length);
    }
  }
  return 'm';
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
    tradable: false,
    untradableReason: `Unavailable: ${base} could not be resolved on connected MT5 account`,
    enabled: false,
  };
}

/**
 * Restricts any live MT5 symbol payload strictly to the 6 approved instruments,
 * automatically resolving broker suffixes (e.g. `m`, `c`, `r`, `z`, plain) without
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
        return suffixRank(a.symbol, base, preferredSuffix) - suffixRank(b.symbol, base, preferredSuffix);
      });

    if (matches.length > 0) {
      const chosen = matches[0];
      resolvedByBase[base] = chosen;
      markets.push({
        ...chosen,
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
    list.push(
      `${base}m`,
      `${base}.m`,
      `${base}_m`,
      base,
      `${base}.r`,
      `${base}.a`,
      `${base}.i`,
      `${base}c`,
      `${base}r`,
      `${base}z`,
      `${base}pro`,
      `${base}.pro`,
      `${base}raw`,
      `${base}.raw`,
      `${base}ecn`,
      `${base}.ecn`,
      `${base}micro`,
      `${base}+`,
      `${base}#`
    );
  }
  return Array.from(new Set(list));
}
