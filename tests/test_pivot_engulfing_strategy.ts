import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_EURUSD_COST_SPEC,
  DEFAULT_XAUUSD_COST_SPEC,
  StrategyBar,
  calculateCausalHourlyPivots,
  evaluatePivotEngulfingStrategy,
} from '../src/services/pivotEngulfingStrategy';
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

  // Bar 72: pullback bearish candle; Bar 73: strong bullish engulfing WITH high volume -> FILLED GREEN BUY
  const b71 = bars[71];
  bars.push(makeBar(72, b71.close, b71.close + 0.15, b71.close - 1.1, b71.close - 0.9, 105, true));
  bars.push(makeBar(73, b71.close - 0.95, b71.close + 1.45, b71.close - 1.15, b71.close + 1.25, 210, true));

  // Bar 74: pullback bearish candle; Bar 75: bullish engulfing WITH LOW volume -> GREY TRIANGLE (Volume Rejected)
  const b73 = bars[73];
  bars.push(makeBar(74, b73.close, b73.close + 0.15, b73.close - 1.1, b73.close - 0.9, 100, true));
  bars.push(makeBar(75, b73.close - 0.95, b73.close + 1.4, b73.close - 1.1, b73.close + 1.2, 55, true));

  // Bar 76: bullish candle; Bar 77: strong BEARISH engulfing counter-trend in uptrend -> HOLLOW RED TRIANGLE (Trend Rejected)
  const b75 = bars[75];
  bars.push(makeBar(76, b75.close, b75.close + 1.0, b75.close - 0.1, b75.close + 0.85, 110, true));
  bars.push(makeBar(77, b75.close + 0.9, b75.close + 1.05, b75.close - 1.45, b75.close - 1.2, 220, true));

  // Bar 78-79: Unfinished forming bullish engulfing candle (isClosed = false) -> UNFINISHED_CANDLE_IGNORED
  const b77 = bars[77];
  bars.push(makeBar(78, b77.close, b77.close + 0.1, b77.close - 0.9, b77.close - 0.75, 100, true));
  bars.push(makeBar(79, b77.close - 0.8, b77.close + 1.5, b77.close - 0.95, b77.close + 1.3, 250, false));

  const res = evaluatePivotEngulfingStrategy(
    bars,
    { assumeLatestCandleForming: true },
    DEFAULT_XAUUSD_COST_SPEC
  );

  const sig73 = res.signals.find((s) => s.barIndex === 73);
  const sig75 = res.signals.find((s) => s.barIndex === 75);
  const sig77 = res.signals.find((s) => s.barIndex === 77);
  const sig79 = res.signals.find((s) => s.barIndex === 79);

  assert.ok(sig73 && sig73.status === 'ACCEPTED_BUY');
  assert.equal(sig73.markerShape, 'FILLED_TRIANGLE');
  assert.equal(sig73.markerColor, 'GREEN');
  assert.equal(sig73.executable, true);
  assert.ok(sig73.stopLoss !== null && sig73.takeProfit !== null);
  assert.ok(sig73.reason.includes('Filled Green Triangle'));

  assert.ok(sig75 && sig75.status === 'REJECTED_VOLUME');
  assert.equal(sig75.markerShape, 'GREY_TRIANGLE');
  assert.equal(sig75.markerColor, 'GREY');
  assert.equal(sig75.executable, false);
  assert.ok(sig75.reason.includes('Grey Triangle - Volume'));

  assert.ok(sig77 && sig77.status === 'REJECTED_TREND');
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
    const open = isUp ? center - 0.6 : center + 0.65;
    const close = isUp ? center + 0.65 : center - 0.65;
    chopBars.push(makeBar(i, open, center + 0.85, center - 0.85, close, 200, true));
  }

  const chopReport = runPivotEngulfingBacktest('XAUUSDm', 'M15', chopBars, {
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
