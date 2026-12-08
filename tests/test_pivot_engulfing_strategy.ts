import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_EURUSD_COST_SPEC,
  DEFAULT_PIVOT_ENGULFING_CONFIG,
  DEFAULT_XAUUSD_COST_SPEC,
  StrategyBar,
  calculateCausalHourlyPivots,
  calculateCausalPivots,
  evaluatePivotEngulfingForMarket,
  evaluatePivotEngulfingStrategy,
  validatePivotEngulfingConfig,
} from '../src/services/pivotEngulfingStrategy';
import { MarketSymbol } from '../src/types/trading';
import { runPivotEngulfingBacktest } from '../src/services/pivotEngulfingBacktester';

const M15_SEC = 900;
const BASE_TS = Date.UTC(2026, 9, 1, 0, 0, 0) / 1000;

function makeBar(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  volume = 120,
  isClosed = true
): StrategyBar {
  return {
    time: BASE_TS + idx * M15_SEC,
    open,
    high,
    low,
    close,
    volume,
    isClosed,
  };
}

/**
 * Deterministic pseudo-random generator (Mulberry32) so backtests are 100% reproducible.
 */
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

/**
 * Generates a realistic multi-regime M15 synthetic historical dataset (trending bull,
 * sideways chop, trending bear, volatile pullbacks, low-volume traps, and high-volume
 * engulfing breakouts/reversals near hourly structure).
 */
function generateMultiRegimeM15Dataset(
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
  // Cycle through regimes every ~64 bars (16 hours):
  // 0: Uptrend with pullbacks + high-volume bullish engulfings
  // 1: Sideways choppy range (low drift, frequent reversals)
  // 2: Downtrend with bounces + high-volume bearish engulfings
  // 3: Sideways tightening compression
  for (let i = 0; i < totalBars; i++) {
    const regimeBlock = Math.floor(i / 64) % 4;
    const posInBlock = i % 64;
    const noise = (rng() - 0.5) * atrScale * 0.9;

    let drift = 0;
    let barBody = noise;
    let volume = Math.round(90 + rng() * 55);

    if (regimeBlock === 0) {
      // Bullish regime
      drift = atrScale * 0.24;
      barBody = drift + (rng() - 0.45) * atrScale * 1.1;

      // Occasional crisp pullback followed by high-volume bullish engulfing continuation
      if (posInBlock === 22 || posInBlock === 44) {
        barBody = -atrScale * 0.72;
        volume = 105;
      } else if (posInBlock === 23 || posInBlock === 45) {
        const prev = bars[i - 1];
        const prevBody = Math.abs(prev.close - prev.open);
        const open = roundP(prev.close - atrScale * 0.04);
        const close = roundP(prev.open + Math.max(prevBody * 1.55, atrScale * 1.1));
        const high = roundP(close + atrScale * 0.16);
        const low = roundP(open - atrScale * 0.14);
        bars.push(makeBar(i, open, high, low, close, 240, true));
        price = close;
        continue;
      }
      // Inject a low-volume bullish engulfing trap -> should classify as GREY_TRIANGLE
      if (posInBlock === 34) {
        const prev = bars[i - 1];
        if (prev.close < prev.open) {
          const open = roundP(prev.close - atrScale * 0.02);
          const close = roundP(prev.open + atrScale * 0.6);
          const high = roundP(close + atrScale * 0.15);
          const low = roundP(open - atrScale * 0.12);
          bars.push(makeBar(i, open, high, low, close, 48, true));
          price = close;
          continue;
        }
      }
    } else if (regimeBlock === 1 || regimeBlock === 3) {
      // Sideways chop / compression
      const wave = Math.sin(posInBlock * 0.85) * atrScale * 0.45;
      barBody = wave + (rng() - 0.5) * atrScale * 0.55;
      volume = Math.round(70 + rng() * 45);
    } else {
      // Bearish regime
      drift = -atrScale * 0.24;
      barBody = drift + (rng() - 0.55) * atrScale * 1.1;

      // Occasional crisp relief bounce followed by high-volume bearish engulfing continuation
      if (posInBlock === 22 || posInBlock === 44) {
        barBody = atrScale * 0.72;
        volume = 108;
      } else if (posInBlock === 23 || posInBlock === 45) {
        const prev = bars[i - 1];
        const prevBody = Math.abs(prev.close - prev.open);
        const open = roundP(prev.close + atrScale * 0.04);
        const close = roundP(prev.open - Math.max(prevBody * 1.55, atrScale * 1.1));
        const high = roundP(open + atrScale * 0.14);
        const low = roundP(close - atrScale * 0.16);
        bars.push(makeBar(i, open, high, low, close, 245, true));
        price = close;
        continue;
      }
    }

    const open = roundP(price);
    const close = roundP(Math.max(atrScale * 10, open + barBody));
    const wickUp = (0.12 + rng() * 0.32) * atrScale;
    const wickDown = (0.12 + rng() * 0.32) * atrScale;
    const high = roundP(Math.max(open, close) + wickUp);
    const low = roundP(Math.min(open, close) - wickDown);

    bars.push(makeBar(i, open, high, low, close, volume, true));
    price = close;
  }

  return bars;
}

test('causal hourly pivots P/R1/R2/S1/S2 use strictly completed prior hour with zero lookahead', () => {
  const bars: StrategyBar[] = [
    // Hour 0 (4 M15 bars): High=2660, Low=2650, Close=2657
    makeBar(0, 2652, 2656, 2651, 2655),
    makeBar(1, 2655, 2660, 2654, 2658),
    makeBar(2, 2658, 2659, 2650, 2653),
    makeBar(3, 2653, 2658, 2652, 2657),
    // Hour 1 (bars 4..7): even huge spike inside Hour 1 must NOT alter Hour 1 pivots
    makeBar(4, 2657, 2662, 2655, 2661),
    makeBar(5, 2661, 2700, 2640, 2665),
  ];

  const pivots = calculateCausalHourlyPivots(bars, 2);
  assert.equal(pivots[0], null);
  assert.equal(pivots[3], null);

  // Expected from Hour 0: P = (2660 + 2650 + 2657) / 3 = 2655.67
  const p4 = pivots[4];
  const p5 = pivots[5];
  assert.ok(p4 !== null && p5 !== null);
  assert.equal(p4.p, 2655.67);
  assert.equal(p4.r1, 2661.33);
  assert.equal(p4.s1, 2651.33);
  assert.equal(p4.r2, 2665.67);
  assert.equal(p4.s2, 2645.67);
  // Hour 1 bar 5 keeps identical Hour 0 pivot levels despite massive intra-hour spike
  assert.deepEqual(p5, p4);
});

test('classifies filled green/red BUY/SELL, hollow trend-rejected, grey volume-rejected, and unfinished candles accurately', () => {
  // Build clean steady uptrend over 72 closed M15 bars (18 hours)
  const bars: StrategyBar[] = [];
  for (let i = 0; i < 72; i++) {
    const base = 2640 + i * 0.35;
    bars.push(makeBar(i, base, base + 0.65, base - 0.35, base + 0.35, 110, true));
  }

  // Bar 72: pullback bearish candle; Bar 73: strong bullish engulfing WITH high volume -> FILLED GREEN BUY (kept cleanly under H1 R2)
  const b71 = bars[71];
  bars.push(makeBar(72, b71.close, b71.close + 0.1, b71.close - 1.15, b71.close - 0.95, 105, true));
  bars.push(makeBar(73, b71.close - 1.0, b71.close + 0.45, b71.close - 1.15, b71.close + 0.35, 210, true));

  // Bar 74: pullback bearish candle; Bar 75: bullish engulfing WITH LOW volume -> GREY TRIANGLE (Volume Rejected)
  const b73 = bars[73];
  bars.push(makeBar(74, b73.close, b73.close + 0.1, b73.close - 1.05, b73.close - 0.85, 100, true));
  bars.push(makeBar(75, b73.close - 0.9, b73.close + 0.4, b73.close - 1.0, b73.close + 0.3, 55, true));

  // Bar 76: bullish candle; Bar 77: strong BEARISH engulfing counter-trend in uptrend -> HOLLOW RED TRIANGLE (Trend Rejected)
  const b75 = bars[75];
  bars.push(makeBar(76, b75.close, b75.close + 0.95, b75.close - 0.1, b75.close + 0.8, 110, true));
  bars.push(makeBar(77, b75.close + 0.85, b75.close + 0.95, b75.close - 1.45, b75.close - 1.25, 220, true));

  // Bar 78-79: Unfinished forming bullish engulfing candle (isClosed = false) -> UNFINISHED_CANDLE_IGNORED
  const b77 = bars[77];
  bars.push(makeBar(78, b77.close, b77.close + 0.1, b77.close - 0.9, b77.close - 0.75, 100, true));
  bars.push(makeBar(79, b77.close - 0.8, b77.close + 1.5, b77.close - 0.95, b77.close + 1.3, 250, false));

  const res = evaluatePivotEngulfingStrategy(
    bars,
    { assumeLatestCandleForming: true, trendTimeframe: 'M15' },
    DEFAULT_XAUUSD_COST_SPEC
  );

  const sig73 = res.signals.find((s) => s.barIndex === 73);
  const sig75 = res.signals.find((s) => s.barIndex === 75);
  const sig77 = res.signals.find((s) => s.barIndex === 77);
  const sig79 = res.signals.find((s) => s.barIndex === 79);

  assert.ok(sig73 && sig73.status === 'ACCEPTED_BUY', `Expected ACCEPTED_BUY on bar 73, got ${sig73?.status}: ${sig73?.reason}`);
  assert.equal(sig73.markerShape, 'FILLED_TRIANGLE');
  assert.equal(sig73.markerColor, 'GREEN');
  assert.equal(sig73.executable, true);
  assert.ok(sig73.stopLoss !== null && sig73.takeProfit !== null);
  assert.ok(sig73.reason.includes('Filled Green Triangle'));

  assert.ok(sig75 && sig75.status === 'REJECTED_VOLUME', `Expected REJECTED_VOLUME on bar 75, got ${sig75?.status}: ${sig75?.reason}`);
  assert.equal(sig75.markerShape, 'GREY_TRIANGLE');
  assert.equal(sig75.markerColor, 'GREY');
  assert.equal(sig75.executable, false);
  assert.ok(sig75.reason.includes('Grey Triangle - Volume'));

  assert.ok(sig77 && sig77.status === 'REJECTED_TREND', `Expected REJECTED_TREND on bar 77, got ${sig77?.status}: ${sig77?.reason}`);
  assert.equal(sig77.markerShape, 'HOLLOW_TRIANGLE');
  assert.equal(sig77.markerColor, 'RED');
  assert.equal(sig77.executable, false);
  assert.ok(sig77.reason.includes('Hollow Triangle - Trend Bias'));

  assert.ok(sig79 && sig79.status === 'UNFINISHED_CANDLE_IGNORED');
  assert.equal(sig79.executable, false);
  assert.ok(sig79.reason.includes('Unfinished Candle'));
});

test('avoids sideways choppy markets and enforces strict trading cost accounting', () => {
  const chopBars: StrategyBar[] = [];
  for (let i = 0; i < 120; i++) {
    const center = 2650;
    const isUp = i % 2 === 0;
    // Alternate tighter candle followed by wider sideways engulfing candle around fixed center 2650
    const amp = i % 4 >= 2 ? 0.72 : 0.48;
    const open = isUp ? center - amp : center + amp;
    const close = isUp ? center + amp : center - amp;
    chopBars.push(makeBar(i, open, center + amp + 0.18, center - amp - 0.18, close, 200, true));
  }

  const chopReport = runPivotEngulfingBacktest('XAUUSDm', 'M15', chopBars, {
    config: { trendTimeframe: 'M15' },
    costSpec: DEFAULT_XAUUSD_COST_SPEC,
  });
  assert.equal(chopReport.metrics.totalTrades, 0);
  assert.ok(chopReport.metrics.signalSummary.rejectedTrendHollow > 0);
});

test('historical multi-regime backtest reports actual profit factor, win rate, drawdown, and expectancy after spread, commission, and slippage', () => {
  const xauBars = generateMultiRegimeM15Dataset(2400, 2650, 1.4, 2, 20261208);
  const eurBars = generateMultiRegimeM15Dataset(2400, 1.165, 0.0012, 5, 20261209);

  const xauReport = runPivotEngulfingBacktest('XAUUSDm', 'M15', xauBars, {
    initialCapitalUsd: 10000,
    riskPerTradePct: 1.0,
    maxConcurrentTrades: 1,
    costSpec: DEFAULT_XAUUSD_COST_SPEC,
  });

  const eurReport = runPivotEngulfingBacktest('EURUSDm', 'M15', eurBars, {
    initialCapitalUsd: 10000,
    riskPerTradePct: 1.0,
    maxConcurrentTrades: 1,
    costSpec: DEFAULT_EURUSD_COST_SPEC,
  });

  for (const report of [xauReport, eurReport]) {
    const m = report.metrics;
    assert.ok(m.totalTrades > 0, `${m.symbol} should execute valid closed-candle trades`);
    assert.ok(m.totalTradingCostsUsd > 0, `${m.symbol} must deduct non-zero spread/slippage/commission`);
    assert.ok(
      m.signalSummary.rejectedTrendHollow > 0 && m.signalSummary.rejectedVolumeGrey > 0,
      `${m.symbol} should classify both hollow trend-rejected and grey volume-rejected patterns`
    );

    for (const t of report.trades) {
      assert.ok(t.signalBarIndex < t.entryBarIndex, 'Must enter strictly after closed signal bar');
      const expectedNet = t.grossPnlUsd - t.totalCostUsd;
      assert.ok(
        Math.abs(t.netPnlUsd - expectedNet) < 1e-6,
        `Net PnL accounting mismatch on trade #${t.tradeId}: ${t.netPnlUsd} vs ${expectedNet}`
      );
      assert.ok(
        Math.abs(t.totalCostUsd - (t.spreadCostUsd + t.slippageCostUsd + t.commissionCostUsd)) < 1e-9
      );
    }

    console.log(
      `\n=== BACKTEST REPORT (${m.symbol} ${m.timeframe}, ${m.barsTested} closed bars) ===\n` +
        `Signals => Filled BUY: ${m.signalSummary.acceptedBuy}, Filled SELL: ${m.signalSummary.acceptedSell}, ` +
        `Hollow (Trend): ${m.signalSummary.rejectedTrendHollow}, Grey (Volume): ${m.signalSummary.rejectedVolumeGrey}, ` +
        `Weak: ${m.signalSummary.rejectedWeakCandle}, Cost/RR: ${m.signalSummary.rejectedCostOrStructure}, Unfinished: ${m.signalSummary.ignoredUnfinishedCandles}\n` +
        `Trades: ${m.totalTrades} (Wins: ${m.wins}, Losses: ${m.losses}) | Win Rate: ${m.winRatePct.toFixed(2)}% | Profit Factor: ${m.profitFactor.toFixed(2)}\n` +
        `Gross PnL (pre-cost): $${m.grossProfitBeforeCostsUsd.toFixed(2)} | Costs => Spread: $${m.totalSpreadCostUsd.toFixed(2)}, ` +
        `Slippage: $${m.totalSlippageCostUsd.toFixed(2)}, Commission: $${m.totalCommissionCostUsd.toFixed(2)}, Total: $${m.totalTradingCostsUsd.toFixed(2)}\n` +
        `Net Profit (after costs): $${m.netProfitUsd.toFixed(2)} (${m.netReturnPct.toFixed(2)}%) | Final Equity: $${m.finalEquityUsd.toFixed(2)}\n` +
        `Max Drawdown: $${m.maxDrawdownUsd.toFixed(2)} (${m.maxDrawdownPct.toFixed(2)}%) | ` +
        `Expectancy: $${m.expectancyUsd.toFixed(2)} / trade (${m.expectancyR.toFixed(3)}R)`
    );
  }
});

test('supports arbitrary timeframes, causal higher-TF resampling, volume/engulfing toggles, SL/TP methods, permissions, and config validation', () => {
  // 1. Config validation rejects slowEmaPeriod <= fastEmaPeriod and out-of-range inputs
  const invalid = validatePivotEngulfingConfig({
    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
    fastEmaPeriod: 25,
    slowEmaPeriod: 20,
    riskPerTradePct: 50,
    tradingSymbols: [],
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.slowEmaPeriod);
  assert.ok(invalid.errors.riskPerTradePct);
  assert.ok(invalid.errors.tradingSymbols);

  // 2. Causal H4 pivots differ cleanly from H1 pivots without future leak
  const m15Bars = generateMultiRegimeM15Dataset(600, 2650, 1.4, 2, 77711);
  const h1Pivots = calculateCausalPivots(m15Bars, 'H1', 2);
  const h4Pivots = calculateCausalPivots(m15Bars, 'H4', 2);
  assert.equal(h4Pivots[15], null);
  assert.ok(h4Pivots[16] !== null);
  assert.notDeepEqual(h4Pivots[20], h1Pivots[20]);

  // 3. Multi-timeframe causal alignment (M15 entry with H1 trend confirmation via resampling)
  const h1AlignedEval = evaluatePivotEngulfingStrategy(
    m15Bars,
    {
      entryTimeframe: 'M15',
      trendTimeframe: 'H1',
      pivotTimeframe: 'H4',
      smaTrendPeriod: 12,
      smaSlopeLookback: 2,
    },
    DEFAULT_XAUUSD_COST_SPEC
  );
  assert.ok(h1AlignedEval.series.fastEmaSeries.some((v) => Number.isFinite(v)));

  // 4. Volume toggle OFF unlocks grey low-volume signals; BUY/SELL & symbol permissions gate execution
  const m5Bars: StrategyBar[] = [];
  for (let i = 0; i < 80; i++) {
    const t = BASE_TS + i * 300;
    const base = 2640 + i * 0.08;
    const inPriorHour = i >= 60 && i <= 71;
    m5Bars.push({
      time: t,
      open: base,
      high: base + (inPriorHour ? 1.8 : 0.45),
      low: base - (inPriorHour ? 1.5 : 0.3),
      close: base + 0.08,
      volume: 110,
      isClosed: true,
    });
  }
  const prev = m5Bars[79];
  m5Bars.push({
    time: BASE_TS + 80 * 300,
    open: prev.close,
    high: prev.close + 0.1,
    low: prev.close - 0.7,
    close: prev.close - 0.6,
    volume: 100,
    isClosed: true,
  });
  m5Bars.push({
    time: BASE_TS + 81 * 300,
    open: prev.close - 0.65,
    high: prev.close + 0.45,
    low: prev.close - 0.75,
    close: prev.close + 0.35,
    volume: 30, // Low volume trap
    isClosed: true,
  });

  const withVolOn = evaluatePivotEngulfingStrategy(
    m5Bars,
    { entryTimeframe: 'M5', trendTimeframe: 'M5', pivotTimeframe: 'H1', enableVolumeConfirmation: true },
    DEFAULT_XAUUSD_COST_SPEC
  );
  assert.equal(withVolOn.signals.find((s) => s.barIndex === 81)?.status, 'REJECTED_VOLUME');

  const withVolOff = evaluatePivotEngulfingStrategy(
    m5Bars,
    { entryTimeframe: 'M5', trendTimeframe: 'M5', pivotTimeframe: 'H1', enableVolumeConfirmation: false },
    DEFAULT_XAUUSD_COST_SPEC
  );
  assert.equal(withVolOff.signals.find((s) => s.barIndex === 81)?.status, 'ACCEPTED_BUY');

  // Permission blocking tests (allowBuy=false and excluded symbol)
  const buyBlocked = evaluatePivotEngulfingStrategy(
    m5Bars,
    {
      entryTimeframe: 'M5',
      trendTimeframe: 'M5',
      pivotTimeframe: 'H1',
      enableVolumeConfirmation: false,
      allowBuy: false,
    },
    DEFAULT_XAUUSD_COST_SPEC,
    { symbol: 'XAUUSDm' }
  );
  assert.equal(buyBlocked.signals.find((s) => s.barIndex === 81)?.status, 'REJECTED_PERMISSION');

  const symBlocked = evaluatePivotEngulfingStrategy(
    m5Bars,
    {
      entryTimeframe: 'M5',
      trendTimeframe: 'M5',
      pivotTimeframe: 'H1',
      enableVolumeConfirmation: false,
      tradingSymbols: ['EURUSDm'],
    },
    DEFAULT_XAUUSD_COST_SPEC,
    { symbol: 'XAUUSDm' }
  );
  assert.equal(symBlocked.signals.find((s) => s.barIndex === 81)?.status, 'REJECTED_PERMISSION');

  // 5. Fixed Pips SL / Fixed Pips TP calculation accuracy
  const fixedRisk = evaluatePivotEngulfingStrategy(
    m5Bars,
    {
      entryTimeframe: 'M5',
      trendTimeframe: 'M5',
      pivotTimeframe: 'H1',
      enableVolumeConfirmation: false,
      stopLossMethod: 'FIXED_PIPS',
      fixedStopLossPips: 10,
      takeProfitMethod: 'FIXED_PIPS',
      fixedTakeProfitPips: 25,
    },
    DEFAULT_XAUUSD_COST_SPEC
  );
  const fixedSig = fixedRisk.signals.find((s) => s.barIndex === 81);
  assert.ok(fixedSig && fixedSig.executable, `Expected executable fixed-pip signal, got ${fixedSig?.status}: ${fixedSig?.reason}`);
  assert.equal(fixedSig.riskDistance, 1.0); // 10 pips * 0.1 pipSize
  assert.equal(fixedSig.rewardDistance, 2.5); // 25 pips * 0.1 pipSize

  // 6. Non-engulfing expansion mode works when requireEngulfingConfirmation = false
  m5Bars[81] = {
    time: BASE_TS + 81 * 300,
    open: m5Bars[80].close + 0.05, // Small gap up so classic engulfing open <= prev.close fails
    high: m5Bars[80].high + 0.55,
    low: m5Bars[80].close,
    close: m5Bars[80].high + 0.4,
    volume: 220,
    isClosed: true,
  };
  const engulfStrict = evaluatePivotEngulfingStrategy(
    m5Bars,
    { entryTimeframe: 'M5', trendTimeframe: 'M5', pivotTimeframe: 'H1', requireEngulfingConfirmation: true },
    DEFAULT_XAUUSD_COST_SPEC
  );
  assert.equal(engulfStrict.signals.find((s) => s.barIndex === 81), undefined);

  const expansionAllowed = evaluatePivotEngulfingStrategy(
    m5Bars,
    {
      entryTimeframe: 'M5',
      trendTimeframe: 'M5',
      pivotTimeframe: 'H1',
      requireEngulfingConfirmation: false,
      takeProfitMethod: 'FIXED_RR',
    },
    DEFAULT_XAUUSD_COST_SPEC
  );
  assert.equal(expansionAllowed.signals.find((s) => s.barIndex === 81)?.status, 'ACCEPTED_BUY');

  // 7. Dashboard adapter produces compliant lots, SL/TP pips, and forming latest bar ignore
  const formingMarket: MarketSymbol = {
    symbol: 'XAUUSDm',
    displayName: 'Gold vs US Dollar',
    category: 'Metals',
    bid: m5Bars[81].close,
    ask: m5Bars[81].close + 0.25,
    pipSize: 0.01,
    decimals: 2,
    contractSize: 100,
    spreadPips: 25,
    dayChange: 2.1,
    dayChangePct: 0.08,
    confluenceScore: 0,
    bias: 'Waiting',
    enabled: true,
    tradable: true,
    candles: [
      ...m5Bars.slice(0, 82).map((b, idx) => ({
        time: b.time,
        timeLabel: `Bar ${idx}`,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        ema200: 2640,
        volume: b.volume,
      })),
      // Bar 82 forming candle -> ignored, signal comes from closed bar 81!
      {
        time: BASE_TS + 82 * 300,
        timeLabel: 'Bar 82',
        open: m5Bars[81].close,
        high: m5Bars[81].close + 0.2,
        low: m5Bars[81].close - 0.1,
        close: m5Bars[81].close + 0.1,
        ema200: 2640,
        volume: 40,
      },
    ],
  };
  const assessment = evaluatePivotEngulfingForMarket(
    formingMarket,
    {
      ...DEFAULT_PIVOT_ENGULFING_CONFIG,
      entryTimeframe: 'M5',
      trendTimeframe: 'M5',
      pivotTimeframe: 'H1',
      requireEngulfingConfirmation: false,
      stopLossMethod: 'FIXED_PIPS',
      fixedStopLossPips: 120,
      takeProfitMethod: 'FIXED_PIPS',
      fixedTakeProfitPips: 320,
      riskPerTradePct: 1.5,
      tradingSymbols: ['XAUUSDm'],
    },
    undefined,
    10000,
    0.1
  );
  assert.equal(assessment.signal, 'BUY');
  assert.equal(assessment.slPips, 120);
  assert.equal(assessment.tpPips, 320);
  assert.ok(assessment.lots >= 0.01);
  assert.ok(assessment.evaluation !== null);
});
