import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_MARKETS } from '../src/data/initialMarketData';
import {
  APPROVED_INSTRUMENT_BASES,
  buildPrioritySymbolRequests,
  classifyMarketAvailability,
  isApprovedInstrumentSymbol,
  isCryptoInstrumentSymbol,
  resolveApprovedInstrumentBase,
  resolveUniverseFromLiveSymbols,
  symbolsMatchCanonical,
} from '../src/services/instrumentUniverse';
import {
  DEFAULT_PIVOT_ENGULFING_CONFIG,
  StrategyBar,
  evaluatePivotEngulfingForMarket,
  evaluatePivotEngulfingStrategy,
  validatePivotEngulfingConfig,
} from '../src/services/pivotEngulfingStrategy';
import {
  DEFAULT_FAST_PROFIT_PROTECTION,
  evaluatePositionFastProfitProtection,
  resolveSymbolPipSize,
  roundVolumeToStep,
} from '../src/services/riskProtection';
import { calculateCompliantLotSize } from '../src/services/strategyEngine';
import { MarketSymbol, OpenTrade } from '../src/types/trading';

const M15_SEC = 900;
const BASE_TS = Date.UTC(2026, 10, 1, 0, 0, 0) / 1000;

function makeLiveSymbol(overrides: Partial<MarketSymbol> & { symbol: string }): MarketSymbol {
  return {
    displayName: overrides.symbol,
    category: overrides.symbol.toUpperCase().includes('XAU') ? 'Metals' : 'Forex',
    decimals: overrides.symbol.toUpperCase().includes('JPY')
      ? 3
      : overrides.symbol.toUpperCase().includes('XAU')
      ? 2
      : 5,
    pipSize: overrides.symbol.toUpperCase().includes('JPY')
      ? 0.01
      : overrides.symbol.toUpperCase().includes('XAU')
      ? 0.1
      : 0.0001,
    contractSize: overrides.symbol.toUpperCase().includes('XAU') ? 100 : 100000,
    spreadPips: 1.0,
    confluenceScore: 0,
    bias: 'Waiting',
    bid: 1.1,
    ask: 1.1001,
    dayChange: 0,
    dayChangePct: 0,
    candles: [],
    tradable: true,
    enabled: true,
    ...overrides,
  };
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateInstrumentM15Bars(
  totalBars: number,
  startPrice: number,
  atrScale: number,
  decimals: number,
  seed: number
): StrategyBar[] {
  const rng = createRng(seed);
  const bars: StrategyBar[] = [];
  const roundP = (v: number) => {
    const f = Math.pow(10, decimals);
    return Math.round(v * f) / f;
  };

  let price = startPrice;
  for (let i = 0; i < totalBars; i++) {
    const block = Math.floor(i / 72) % 2;
    const pos = i % 72;
    const noise = (rng() - 0.5) * atrScale * 0.85;
    let barBody = (block === 0 ? 0.24 : -0.24) * atrScale + noise;
    let volume = Math.round(85 + rng() * 45);

    if (pos === 24 || pos === 48) {
      barBody = (block === 0 ? -0.75 : 0.75) * atrScale;
      volume = 95;
    } else if ((pos === 25 || pos === 49) && i > 0) {
      const prev = bars[i - 1];
      const prevBody = Math.abs(prev.close - prev.open);
      if (block === 0) {
        const open = roundP(prev.close - atrScale * 0.02);
        const close = roundP(prev.open + Math.max(prevBody * 1.45, atrScale * 1.05));
        const high = roundP(close + atrScale * 0.14);
        const low = roundP(open - atrScale * 0.12);
        bars.push({
          time: BASE_TS + i * M15_SEC,
          open,
          high,
          low,
          close,
          volume: 215,
          isClosed: true,
        });
        price = close;
        continue;
      } else {
        const open = roundP(prev.close + atrScale * 0.02);
        const close = roundP(prev.open - Math.max(prevBody * 1.45, atrScale * 1.05));
        const high = roundP(open + atrScale * 0.12);
        const low = roundP(close - atrScale * 0.14);
        bars.push({
          time: BASE_TS + i * M15_SEC,
          open,
          high,
          low,
          close,
          volume: 220,
          isClosed: true,
        });
        price = close;
        continue;
      }
    }

    const open = roundP(price);
    const close = roundP(Math.max(atrScale * 10, open + barBody));
    const high = roundP(Math.max(open, close) + (0.12 + rng() * 0.3) * atrScale);
    const low = roundP(Math.min(open, close) - (0.12 + rng() * 0.3) * atrScale);
    bars.push({
      time: BASE_TS + i * M15_SEC,
      open,
      high,
      low,
      close,
      volume,
      isClosed: true,
    });
    price = close;
  }
  return bars;
}

test('Task 1: supports all 8 approved instruments including BTCUSDm & ETHUSDm and resolves broker suffixes cleanly without substitution', () => {
  // INITIAL_MARKETS must hold all 8 approved instruments
  assert.equal(INITIAL_MARKETS.length, 8);
  assert.deepEqual(
    INITIAL_MARKETS.map((m) => resolveApprovedInstrumentBase(m.symbol)),
    [...APPROVED_INSTRUMENT_BASES]
  );

  // Suffix matching handles plain, m, c, r, z, .m, _m, pro, raw, ecn, +, /, trailing dot while rejecting unapproved crosses
  assert.equal(resolveApprovedInstrumentBase('EURUSDm'), 'EURUSD');
  assert.equal(resolveApprovedInstrumentBase('EURUSD.m'), 'EURUSD');
  assert.equal(resolveApprovedInstrumentBase('EURUSD'), 'EURUSD');
  assert.equal(resolveApprovedInstrumentBase('USDJPYc'), 'USDJPY');
  assert.equal(resolveApprovedInstrumentBase('USDJPY_m'), 'USDJPY');
  assert.equal(resolveApprovedInstrumentBase('GBPUSD.r'), 'GBPUSD');
  assert.equal(resolveApprovedInstrumentBase('GBPUSDpro'), 'GBPUSD');
  assert.equal(resolveApprovedInstrumentBase('AUDUSDraw'), 'AUDUSD');
  assert.equal(resolveApprovedInstrumentBase('USDCADecn'), 'USDCAD');
  assert.equal(resolveApprovedInstrumentBase('XAUUSDz'), 'XAUUSD');
  assert.equal(resolveApprovedInstrumentBase('XAUUSD+'), 'XAUUSD');
  assert.equal(resolveApprovedInstrumentBase('BTCUSD'), 'BTCUSD');
  assert.equal(resolveApprovedInstrumentBase('BTCUSDm'), 'BTCUSD');
  assert.equal(resolveApprovedInstrumentBase('BTCUSDc'), 'BTCUSD');
  assert.equal(resolveApprovedInstrumentBase('BTCUSD.r'), 'BTCUSD');
  assert.equal(resolveApprovedInstrumentBase('BTC/USD'), 'BTCUSD');
  assert.equal(resolveApprovedInstrumentBase('BTCUSD.'), 'BTCUSD');
  assert.equal(resolveApprovedInstrumentBase('ETHUSD'), 'ETHUSD');
  assert.equal(resolveApprovedInstrumentBase('ETHUSDm'), 'ETHUSD');
  assert.equal(resolveApprovedInstrumentBase('ETHUSDc'), 'ETHUSD');
  assert.equal(resolveApprovedInstrumentBase('ETHUSD.r'), 'ETHUSD');
  assert.equal(resolveApprovedInstrumentBase('ETH/USD'), 'ETHUSD');
  assert.equal(isCryptoInstrumentSymbol('BTCUSDm'), true);
  assert.equal(isCryptoInstrumentSymbol('ETHUSD.r'), true);
  assert.equal(isCryptoInstrumentSymbol('EURUSDm'), false);
  assert.equal(isApprovedInstrumentSymbol('BTCUSDm'), true);
  assert.equal(isApprovedInstrumentSymbol('ETHUSDm'), true);
  assert.equal(isApprovedInstrumentSymbol('BTCUSDT'), false);
  assert.equal(isApprovedInstrumentSymbol('ETHUSDT'), false);
  assert.equal(isApprovedInstrumentSymbol('USOILm'), false);
  assert.equal(isApprovedInstrumentSymbol('EURGBP'), false);
  assert.equal(isApprovedInstrumentSymbol('EURUSDJPY'), false);
  assert.equal(symbolsMatchCanonical('EURUSDm', 'EURUSDc'), true);
  assert.equal(symbolsMatchCanonical('BTCUSDm', 'BTCUSD.r'), true);
  assert.equal(symbolsMatchCanonical('ETHUSDm', 'ETHUSDc'), true);
  assert.equal(symbolsMatchCanonical('EURUSDm', 'GBPUSDm'), false);

  // Simulated broker feed containing unapproved symbols + mixed suffixes + missing AUDUSD & USDCAD
  const mixedFeed: MarketSymbol[] = [
    makeLiveSymbol({ symbol: 'BTCUSD.r', category: 'Crypto', bid: 99000, ask: 99020 }),
    makeLiveSymbol({ symbol: 'ETHUSDc', category: 'Crypto', bid: 3420, ask: 3422 }),
    makeLiveSymbol({ symbol: 'BTCUSDT', category: 'Crypto', bid: 99010, ask: 99030 }),
    makeLiveSymbol({ symbol: 'USOILm', bid: 70.1, ask: 70.15 }),
    makeLiveSymbol({ symbol: 'EURGBPm', bid: 0.85, ask: 0.8502 }),
    makeLiveSymbol({ symbol: 'EURUSDc', bid: 1.167, ask: 1.1671 }),
    makeLiveSymbol({ symbol: 'USDJPYc', bid: 150.25, ask: 150.26 }),
    makeLiveSymbol({ symbol: 'GBPUSD', bid: 1.274, ask: 1.2741 }),
    makeLiveSymbol({ symbol: 'XAUUSDc', bid: 2652.1, ask: 2652.3 }),
  ];

  const resolved = resolveUniverseFromLiveSymbols(mixedFeed, { preferredSymbol: 'XAUUSDc' });
  assert.equal(resolved.markets.length, 8);
  assert.deepEqual(
    resolved.markets.map((m) => m.symbol),
    ['EURUSDc', 'USDJPYc', 'GBPUSD', 'AUDUSD', 'USDCAD', 'XAUUSDc', 'BTCUSD.r', 'ETHUSDc']
  );
  assert.deepEqual(resolved.unavailableBases, ['AUDUSD', 'USDCAD']);

  const aud = resolved.markets.find((m) => m.symbol === 'AUDUSD');
  const cad = resolved.markets.find((m) => m.symbol === 'USDCAD');
  assert.ok(aud && aud.tradable === false && classifyMarketAvailability(aud).status === 'MISSING');
  assert.ok(cad && cad.tradable === false && classifyMarketAvailability(cad).status === 'MISSING');
  // Never includes unapproved instruments
  assert.equal(
    resolved.markets.some((m) => ['BTCUSDT', 'USOILm', 'EURGBPm'].includes(m.symbol)),
    false
  );

  // Availability diagnostics distinguish MarketWatch, Trading Disabled, Waiting Quote, and Market Closed
  assert.equal(
    classifyMarketAvailability(
      makeLiveSymbol({ symbol: 'EURUSDm', tradable: false, availabilityStatus: 'SELECT_FAILED' })
    ).status,
    'SELECT_FAILED'
  );
  assert.equal(
    classifyMarketAvailability(
      makeLiveSymbol({ symbol: 'EURUSDm', tradable: false, untradableReason: 'Trading disabled by broker' })
    ).status,
    'TRADING_DISABLED'
  );
  assert.equal(
    classifyMarketAvailability(
      makeLiveSymbol({ symbol: 'EURUSDm', tradable: false, quotePending: true })
    ).status,
    'WAITING_QUOTE'
  );
  assert.equal(
    classifyMarketAvailability(
      makeLiveSymbol({ symbol: 'EURUSDm', tradable: false, untradableReason: 'Market closed' })
    ).status,
    'MARKET_CLOSED'
  );

  // Priority request builder only asks MT5 for the 8 approved pairs
  const priority = buildPrioritySymbolRequests('USOILm');
  assert.equal(priority.includes('USOILm'), false);
  assert.ok(
    priority.includes('EURUSDm') &&
      priority.includes('USDJPYc') &&
      priority.includes('XAUUSD') &&
      priority.includes('BTCUSDm') &&
      priority.includes('ETHUSDm')
  );
});

test('Task 1: unapproved symbols are blocked from new orders while open positions on removed instruments remain protected', () => {
  // Pivot Engulfing validator rejects lists with no approved instruments
  const badCfg = validatePivotEngulfingConfig({
    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
    tradingSymbols: ['BTCUSDT', 'USOILm'],
  });
  assert.equal(badCfg.valid, false);
  assert.ok(badCfg.errors.tradingSymbols);

  // Strategy evaluation marks unapproved symbol non-executable
  const oilBars = generateInstrumentM15Bars(160, 70.5, 0.45, 2, 101);
  const oilEval = evaluatePivotEngulfingStrategy(oilBars, DEFAULT_PIVOT_ENGULFING_CONFIG, undefined, {
    symbol: 'USOILm',
  });
  assert.equal(oilEval.executableSignals.length, 0);

  // Existing open position on a non-whitelist instrument (e.g. USOILm) still receives Fast Profit Protection
  const legacyOpenTrade: OpenTrade = {
    id: 901,
    symbol: 'USOILm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 99000,
    sl: 98950,
    tp: 99200,
    profit: 2.5,
    swap: 0,
    commission: 0,
    netProfit: 2.5,
    openedAt: '06/12/2026 09:00:00',
    source: 'AUTO',
  };
  const btcMarket = makeLiveSymbol({
    symbol: 'BTCUSDm',
    category: 'Crypto',
    decimals: 2,
    pipSize: 1.0,
    point: 0.01,
    tickSize: 0.01,
    tickValue: 0.01,
    tickValueProfit: 0.01,
    contractSize: 1,
    bid: 99025,
    ask: 99035,
  });

  const protDecision = evaluatePositionFastProfitProtection({
    trade: legacyOpenTrade,
    market: btcMarket,
    config: {
      ...DEFAULT_FAST_PROFIT_PROTECTION,
      enableQuickTakeProfit: true,
      quickProfitPips: 10,
    },
  });
  assert.equal(protDecision.action, 'CLOSE_QUICK_TP');
});

test('Task 2: Pivot Engulfing generates valid BUY and SELL signals across all 8 approved instruments and varying broker suffixes', () => {
  const specs: Array<{ symbol: string; start: number; atr: number; dec: number; seed: number }> = [
    { symbol: 'EURUSDm', start: 1.165, atr: 0.0012, dec: 5, seed: 11 },
    { symbol: 'USDJPYc', start: 150.2, atr: 0.18, dec: 3, seed: 22 },
    { symbol: 'GBPUSD', start: 1.274, atr: 0.0014, dec: 5, seed: 33 },
    { symbol: 'AUDUSDm', start: 0.643, atr: 0.0009, dec: 5, seed: 44 },
    { symbol: 'USDCAD.r', start: 1.408, atr: 0.0012, dec: 5, seed: 55 },
    { symbol: 'XAUUSDm', start: 2650.0, atr: 1.4, dec: 2, seed: 66 },
    { symbol: 'BTCUSDm', start: 98500.0, atr: 140.0, dec: 2, seed: 77 },
    { symbol: 'ETHUSD.r', start: 3420.0, atr: 12.0, dec: 2, seed: 88 },
  ];

  for (const s of specs) {
    const bars = generateInstrumentM15Bars(600, s.start, s.atr, s.dec, s.seed);
    const evalRes = evaluatePivotEngulfingStrategy(bars, DEFAULT_PIVOT_ENGULFING_CONFIG, undefined, {
      symbol: s.symbol,
    });
    assert.ok(
      evalRes.summary.acceptedBuy > 0,
      `Expected >= 1 BUY signal for ${s.symbol}, got 0 (${JSON.stringify(evalRes.summary)})`
    );
    assert.ok(
      evalRes.summary.acceptedSell > 0,
      `Expected >= 1 SELL signal for ${s.symbol}, got 0 (${JSON.stringify(evalRes.summary)})`
    );
    assert.equal(evalRes.summary.rejectedPermission, 0, `${s.symbol} must pass suffix-aware symbol whitelist`);
  }

  // Also confirm evaluatePivotEngulfingForMarket computes sane USDJPY & USDCAD lot sizes
  const jpyBars = generateInstrumentM15Bars(120, 150.2, 0.18, 3, 22);
  const jpyMarket = makeLiveSymbol({
    symbol: 'USDJPYm',
    bid: jpyBars[jpyBars.length - 1].close,
    ask: jpyBars[jpyBars.length - 1].close + 0.01,
    candles: jpyBars.map((b, idx) => ({
      time: b.time,
      timeLabel: String(idx),
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      ema200: 150.0,
      volume: b.volume,
    })),
  });
  const jpyAssessment = evaluatePivotEngulfingForMarket(
    jpyMarket,
    DEFAULT_PIVOT_ENGULFING_CONFIG,
    undefined,
    10000,
    0.1
  );
  assert.ok(jpyAssessment.evaluation !== null);
  assert.ok(jpyAssessment.lots >= 0.01 && jpyAssessment.lots <= 5);
});

test('Universal multi-broker suffixes and non-USD account currency tickValueProfit sizing', () => {
  // IC Markets (.a), Pepperstone (-raw), XM (micro / #), Tickmill (.e / .i / -ecn), generic (+ / mini)
  for (const [sym, expected] of [
    ['EURUSD.a', 'EURUSD'],
    ['USDJPY-raw', 'USDJPY'],
    ['GBPUSD_pro', 'GBPUSD'],
    ['AUDUSDmicro', 'AUDUSD'],
    ['USDCADmini', 'USDCAD'],
    ['XAUUSD#', 'XAUUSD'],
    ['XAUUSD.i', 'XAUUSD'],
    ['EURUSD.s', 'EURUSD'],
    ['GBPUSD-ecn', 'GBPUSD'],
  ] as const) {
    assert.equal(resolveApprovedInstrumentBase(sym), expected, `Expected ${sym} -> ${expected}`);
  }

  // Simulated EUR-denominated IC Markets account (tickValueProfit = 0.92 EUR per point = 9.20 EUR per pip/lot)
  const eurAcctMarket = makeLiveSymbol({
    symbol: 'EURUSD.a',
    decimals: 5,
    point: 0.00001,
    tickSize: 0.00001,
    tickValueProfit: 0.92,
    pipSize: 0.0001,
    volumeMin: 0.01,
    volumeMax: 100,
    volumeStep: 0.01,
  });
  // Risk 2% of 2,300 EUR = 46 EUR; 25 pip SL * 9.20 EUR = 230 EUR/lot -> 46 / 230 = 0.20 lots
  const lotsEur = calculateCompliantLotSize(2300, '2%', 25, eurAcctMarket, 0.01);
  assert.equal(lotsEur, 0.2);

  // Micro contract sizing obeying broker volumeMin/volumeStep (e.g. XM micro 0.10 step)
  const microMarket = makeLiveSymbol({
    symbol: 'USDJPYmicro',
    decimals: 3,
    point: 0.001,
    tickSize: 0.001,
    tickValueProfit: 0.0065,
    pipSize: 0.01,
    volumeMin: 0.1,
    volumeMax: 100,
    volumeStep: 0.1,
  });
  const lotsMicro = calculateCompliantLotSize(500, '1%', 25, microMarket, 0.1);
  assert.ok(lotsMicro >= 0.1);
  assert.equal(Math.round((lotsMicro / 0.1) * 1e6) % 1e6, 0);

  // Crypto pip_size (1.0 per $1 move) & 0.001 micro lot step compliance
  assert.equal(resolveSymbolPipSize({ symbol: 'BTCUSDm', decimals: 2, point: 0.01 }), 1.0);
  assert.equal(resolveSymbolPipSize({ symbol: 'ETHUSD.r', decimals: 2, point: 0.01 }), 1.0);
  assert.equal(roundVolumeToStep(0.0176, 0.001, 20, 0.001), 0.018);
});

