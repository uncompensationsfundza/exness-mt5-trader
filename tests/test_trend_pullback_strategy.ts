import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_TREND_PULLBACK_CONFIG,
  calculateMacdSeries,
  calculateRsiSeries,
  computeSymbolSpreadPoints,
  evaluateTrendPullbackForMarket,
  evaluateTrendPullbackStrategy,
  isWithinBrokerSessionHours,
  validateTrendPullbackConfig,
} from '../src/services/trendPullbackStrategy';
import { StrategyBar } from '../src/services/pivotEngulfingStrategy';
import {
  DEFAULT_TRADING_SETTINGS,
  loadPersistedSettings,
  savePersistedSettings,
  validatePersistedSettings,
} from '../src/server/settingsStore';
import { evaluateEquityKillSwitch } from '../src/services/riskProtection';
import { APPROVED_INSTRUMENT_BASES } from '../src/services/instrumentUniverse';
import { MarketSymbol } from '../src/types/trading';

const M15_SEC = 900;

function makeServerTimestamp(hour: number, minute = 0, dayOffset = 0): number {
  return Math.floor(Date.UTC(2026, 9, 1 + dayOffset, hour, minute, 0) / 1000);
}

/**
 * Builds deterministic M15 bars aligned with a realistic price path ending in a pullback & crossover
 * on the penultimate candle (`bar [1]` relative to forming `[0]`).
 */
function buildTrendPullbackScenario(
  direction: 'BUY' | 'SELL',
  options: {
    totalBars?: number;
    endHourUtc?: number;
    endMinuteUtc?: number;
    includeFormingBar?: boolean;
    tweakRsiFail?: boolean;
    tweakEmaFail?: boolean;
  } = {}
): { bars: StrategyBar[]; evalClosedBarIdx: number } {
  const totalBars = options.totalBars ?? 260;
  const endHour = options.endHourUtc ?? 12;
  const endMinute = options.endMinuteUtc ?? 0;
  const includeForming = options.includeFormingBar ?? true;

  // Timestamp of the live tick / last bar (forming bar [0] when includeForming=true)
  const latestBarTs = makeServerTimestamp(endHour, endMinute, 3);
  const evalClosedBarIdx = includeForming ? totalBars - 2 : totalBars - 1;

  // Build closes dynamically so bar[1] (evalClosedBarIdx) guarantees an exact MACD crossover
  // right after a controlled RSI pullback on bar[2].
  const closes: number[] = [];
  for (let i = 0; i < totalBars; i++) {
    if (direction === 'BUY') {
      if (i < evalClosedBarIdx - 12) {
        closes.push(1.0800 + i * 0.00038);
      } else if (i < evalClosedBarIdx - 2) {
        // 10-bar pullback to bring RSI < 45 and MACD below Signal
        const step = i - (evalClosedBarIdx - 12);
        const delta = options.tweakRsiFail ? 0.00005 : -0.00145;
        closes.push(closes[i - 1] + (step === 0 ? -0.001 : delta));
      } else if (i <= evalClosedBarIdx) {
        // Hold flat/mild until bar[2], then search exact cross on bar[1]
        closes.push(closes[i - 1] + (options.tweakRsiFail ? 0.00002 : 0.0002));
      } else {
        closes.push(closes[i - 1] + 0.0001);
      }
    } else {
      if (i < evalClosedBarIdx - 12) {
        closes.push(1.2500 - i * 0.00038);
      } else if (i < evalClosedBarIdx - 2) {
        const step = i - (evalClosedBarIdx - 12);
        const delta = options.tweakRsiFail ? -0.00005 : 0.00145;
        closes.push(closes[i - 1] + (step === 0 ? 0.001 : delta));
      } else if (i <= evalClosedBarIdx) {
        closes.push(closes[i - 1] - (options.tweakRsiFail ? 0.00002 : 0.0002));
      } else {
        closes.push(closes[i - 1] - 0.0001);
      }
    }
  }

  // Ensure bar[evalClosedBarIdx - 1] (bar[2]) still has MACD on prior side and bar[evalClosedBarIdx] (bar[1]) crosses!
  if (!options.tweakRsiFail) {
    // Bring bar[evalClosedBarIdx - 2] and bar[evalClosedBarIdx - 1] close to MACD=Signal if needed
    for (let step = 0; step < 30; step++) {
      const macdPre = calculateMacdSeries(closes.slice(0, evalClosedBarIdx + 1), 12, 26, 9);
      const m2 = macdPre.main[evalClosedBarIdx - 1];
      const s2 = macdPre.signal[evalClosedBarIdx - 1];
      if (direction === 'BUY' && m2 > s2) {
        closes[evalClosedBarIdx - 1] -= 0.0005;
      } else if (direction === 'SELL' && m2 < s2) {
        closes[evalClosedBarIdx - 1] += 0.0005;
      } else {
        break;
      }
    }

    // Step bar[1] (evalClosedBarIdx) just enough to cross Signal cleanly
    for (let step = 0; step < 60; step++) {
      const macdNow = calculateMacdSeries(closes.slice(0, evalClosedBarIdx + 1), 12, 26, 9);
      const m1 = macdNow.main[evalClosedBarIdx];
      const s1 = macdNow.signal[evalClosedBarIdx];
      if (direction === 'BUY' && m1 <= s1) {
        closes[evalClosedBarIdx] += 0.0012;
      } else if (direction === 'SELL' && m1 >= s1) {
        closes[evalClosedBarIdx] -= 0.0012;
      } else {
        break;
      }
    }
  }

  if (options.tweakEmaFail) {
    closes[evalClosedBarIdx] = direction === 'BUY' ? 1.0300 : 1.2900;
  }

  if (includeForming) {
    closes[totalBars - 1] = closes[evalClosedBarIdx] + (direction === 'BUY' ? 0.00015 : -0.00015);
  }

  const bars: StrategyBar[] = [];
  for (let i = 0; i < totalBars; i++) {
    const time = latestBarTs - (totalBars - 1 - i) * M15_SEC;
    const open = i > 0 ? bars[i - 1].close : Number(closes[0].toFixed(5));
    const close = Number(closes[i].toFixed(5));
    const high = Number((Math.max(open, close) + 0.0006).toFixed(5));
    const low = Number((Math.min(open, close) - 0.0006).toFixed(5));

    bars.push({
      time,
      open,
      high,
      low,
      close,
      volume: 150,
      isClosed: includeForming ? i < totalBars - 1 : true,
    });
  }

  return { bars, evalClosedBarIdx };
}

function makeTestMarket(
  symbol: string,
  bars: StrategyBar[],
  overrides: Partial<MarketSymbol> = {}
): MarketSymbol {
  const isJpy = symbol.includes('JPY');
  const isXau = symbol.includes('XAU');
  const point = isXau ? 0.01 : isJpy ? 0.001 : 0.00001;
  const pipSize = isXau ? 0.1 : isJpy ? 0.01 : 0.0001;
  const decimals = isXau ? 2 : isJpy ? 3 : 5;
  const last = bars[bars.length - 1];
  const bid = last.close;
  const spreadPoints = overrides.spreadPoints ?? 12;
  const ask = Number((bid + spreadPoints * point).toFixed(decimals));

  return {
    symbol,
    displayName: symbol,
    category: isXau ? 'Metals' : 'Forex',
    bid,
    ask,
    point,
    spreadPips: Number((spreadPoints / 10).toFixed(1)),
    spreadPoints,
    tickTime: last.time,
    dayChange: 0,
    dayChangePct: 0,
    confluenceScore: 5,
    bias: 'Waiting',
    pipSize,
    decimals,
    contractSize: isXau ? 100 : 100000,
    volumeMin: 0.01,
    volumeMax: 100,
    volumeStep: 0.01,
    tradable: true,
    enabled: true,
    candles: bars.map((b) => ({
      time: b.time,
      timeLabel: '',
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      ema200: 0,
      volume: b.volume,
    })),
    ...overrides,
  };
}

test('calculateRsiSeries and calculateMacdSeries compute exact Wilder RSI(14) and MACD(12,26,9)', () => {
  // Constant up-sequence gives RSI -> 100 after warmup
  const rising = Array.from({ length: 40 }, (_, i) => 100 + i * 0.5);
  const rsiRising = calculateRsiSeries(rising, 14);
  assert.ok(Number.isNaN(rsiRising[13]));
  assert.ok(Math.abs(rsiRising[14] - 100) < 1e-6);
  assert.ok(Math.abs(rsiRising[39] - 100) < 1e-6);

  // Constant down-sequence gives RSI -> 0 after warmup
  const falling = Array.from({ length: 40 }, (_, i) => 100 - i * 0.5);
  const rsiFalling = calculateRsiSeries(falling, 14);
  assert.ok(Math.abs(rsiFalling[14]) < 1e-6);

  // MACD(12,26,9) on flat closes = 0 (within IEEE-754 float precision)
  const flat = new Array<number>(60).fill(1.15);
  const macdFlat = calculateMacdSeries(flat, 12, 26, 9);
  assert.ok(Math.abs(macdFlat.main[59]) < 1e-12);
  assert.ok(Math.abs(macdFlat.signal[59]) < 1e-12);
  assert.ok(Math.abs(macdFlat.histogram[59]) < 1e-12);

  // MACD(12,26,9) on trending closes has positive Main and warmup at slow+signal-2
  const macdUp = calculateMacdSeries(rising, 12, 26, 9);
  assert.ok(Number.isFinite(macdUp.main[25]));
  assert.ok(Number.isNaN(macdUp.signal[32]));
  assert.ok(Number.isFinite(macdUp.signal[33]));
  assert.ok(macdUp.main[39] > 0);
});

test('Session Filter strictly allows [StartHour, EndHour) in broker server time and supports configurable hours', () => {
  assert.equal(isWithinBrokerSessionHours(makeServerTimestamp(8, 45), 9, 18).inSession, false);
  assert.equal(isWithinBrokerSessionHours(makeServerTimestamp(9, 0), 9, 18).inSession, true);
  assert.equal(isWithinBrokerSessionHours(makeServerTimestamp(17, 45), 9, 18).inSession, true);
  assert.equal(isWithinBrokerSessionHours(makeServerTimestamp(18, 0), 9, 18).inSession, false);

  // Custom StartHour / EndHour input check
  assert.equal(isWithinBrokerSessionHours(makeServerTimestamp(7, 30), 7, 15).inSession, true);
  assert.equal(isWithinBrokerSessionHours(makeServerTimestamp(15, 0), 7, 15).inSession, false);
});

test('BUY entry fires strictly on closed bar[1] vs bar[2] when Close[1]>EMA200[1], RSI[2]<45, MACD[1]>Signal[1] & MACD[2]<=Signal[2], and Pivot SL/TP are preserved', () => {
  const { bars, evalClosedBarIdx } = buildTrendPullbackScenario('BUY', {
    endHourUtc: 12,
    endMinuteUtc: 0,
    includeFormingBar: true,
  });

  const res = evaluateTrendPullbackStrategy(bars, DEFAULT_TREND_PULLBACK_CONFIG, {}, {
    symbol: 'EURUSDm',
    serverTimeSec: bars[bars.length - 1].time,
    currentSpreadPoints: 12,
  });

  // Forming candle [0] must never emit an executable trade signal
  const formingIgnored = res.signals.find((s) => s.barIndex === bars.length - 1);
  assert.ok(formingIgnored, 'forming candle [0] should be logged as ignored');
  assert.equal(formingIgnored.status, 'UNFINISHED_CANDLE_IGNORED');
  assert.equal(formingIgnored.executable, false);

  const buySig = res.signals.find((s) => s.barIndex === evalClosedBarIdx);
  assert.ok(buySig, 'closed bar [1] should emit Trend-Pullback BUY signal');
  assert.equal(buySig.status, 'ACCEPTED_BUY');
  assert.equal(buySig.executable, true);
  assert.equal(buySig.direction, 'BUY');
  assert.ok(buySig.indicators.close1 > buySig.indicators.ema200_1);
  assert.ok(buySig.indicators.rsi2 < 45.0);
  assert.ok(buySig.indicators.macdMain1 > buySig.indicators.macdSignal1);
  assert.ok(buySig.indicators.macdMain2 <= buySig.indicators.macdSignal2);
  assert.ok(buySig.stopLoss !== null && buySig.stopLoss < buySig.referenceEntryPrice!);
  assert.ok(buySig.takeProfit !== null && buySig.takeProfit > buySig.referenceEntryPrice!);
  assert.ok((buySig.netRewardRisk ?? 0) > 1.0);
});

test('SELL entry fires strictly on closed bar[1] vs bar[2] when Close[1]<EMA200[1], RSI[2]>55, MACD[1]<Signal[1] & MACD[2]>=Signal[2]', () => {
  const { bars, evalClosedBarIdx } = buildTrendPullbackScenario('SELL', {
    endHourUtc: 14,
    endMinuteUtc: 30,
    includeFormingBar: true,
  });

  const res = evaluateTrendPullbackStrategy(bars, DEFAULT_TREND_PULLBACK_CONFIG, {}, {
    symbol: 'GBPUSDm',
    serverTimeSec: bars[bars.length - 1].time,
    currentSpreadPoints: 15,
  });

  const sellSig = res.signals.find((s) => s.barIndex === evalClosedBarIdx);
  assert.ok(sellSig, 'closed bar [1] should emit Trend-Pullback SELL signal');
  assert.equal(sellSig.status, 'ACCEPTED_SELL');
  assert.equal(sellSig.executable, true);
  assert.equal(sellSig.direction, 'SELL');
  assert.ok(sellSig.indicators.close1 < sellSig.indicators.ema200_1);
  assert.ok(sellSig.indicators.rsi2 > 55.0);
  assert.ok(sellSig.indicators.macdMain1 < sellSig.indicators.macdSignal1);
  assert.ok(sellSig.indicators.macdMain2 >= sellSig.indicators.macdSignal2);
  assert.ok(sellSig.stopLoss !== null && sellSig.stopLoss > sellSig.referenceEntryPrice!);
  assert.ok(sellSig.takeProfit !== null && sellSig.takeProfit < sellSig.referenceEntryPrice!);
});

test('Rejects signals when EMA200 trend, RSI[2] pullback, Session Filter, or MaxSpreadPoints (25 pts) fails', () => {
  // 1. EMA200 failure blocks BUY
  const emaFail = buildTrendPullbackScenario('BUY', { tweakEmaFail: true });
  const emaRes = evaluateTrendPullbackStrategy(emaFail.bars, DEFAULT_TREND_PULLBACK_CONFIG, {}, {
    symbol: 'EURUSDm',
    serverTimeSec: emaFail.bars[emaFail.bars.length - 1].time,
    currentSpreadPoints: 10,
  });
  const emaSig = emaRes.signals.find((s) => s.barIndex === emaFail.evalClosedBarIdx);
  if (emaSig) {
    assert.equal(emaSig.executable, false);
  }
  assert.equal(emaRes.executableSignals.some((s) => s.barIndex === emaFail.evalClosedBarIdx), false);

  // 2. Outside Session Filter (08:45 and 18:00 broker time) blocks trade even when all indicators match
  const outMorning = buildTrendPullbackScenario('BUY', { endHourUtc: 8, endMinuteUtc: 45 });
  const morningMarket = makeTestMarket('EURUSDm', outMorning.bars, {
    spreadPoints: 10,
    tickTime: outMorning.bars[outMorning.bars.length - 1].time,
  });
  const morningEval = evaluateTrendPullbackForMarket(
    morningMarket,
    DEFAULT_TREND_PULLBACK_CONFIG,
    500,
    0.01
  );
  assert.equal(morningEval.signal, null);
  assert.equal(morningEval.inSession, false);
  assert.match(morningEval.reason, /outside session/i);

  const outEvening = buildTrendPullbackScenario('BUY', { endHourUtc: 18, endMinuteUtc: 0 });
  const eveningMarket = makeTestMarket('EURUSDm', outEvening.bars, {
    spreadPoints: 10,
    tickTime: outEvening.bars[outEvening.bars.length - 1].time,
  });
  const eveningEval = evaluateTrendPullbackForMarket(
    eveningMarket,
    DEFAULT_TREND_PULLBACK_CONFIG,
    500,
    0.01
  );
  assert.equal(eveningEval.signal, null);
  assert.equal(eveningEval.inSession, false);

  // 3. MaxSpreadPoints = 25 allows 25 pts, blocks 26 pts
  const validSession = buildTrendPullbackScenario('BUY', { endHourUtc: 11, endMinuteUtc: 15 });
  const market25 = makeTestMarket('EURUSDm', validSession.bars, {
    spreadPoints: 25,
    tickTime: validSession.bars[validSession.bars.length - 1].time,
  });
  const eval25 = evaluateTrendPullbackForMarket(market25, DEFAULT_TREND_PULLBACK_CONFIG, 500, 0.01);
  assert.equal(eval25.signal, 'BUY');
  assert.equal(eval25.lots, 0.01);
  assert.equal(computeSymbolSpreadPoints(market25), 25);

  const market26 = makeTestMarket('EURUSDm', validSession.bars, {
    spreadPoints: 26,
    tickTime: validSession.bars[validSession.bars.length - 1].time,
  });
  const eval26 = evaluateTrendPullbackForMarket(market26, DEFAULT_TREND_PULLBACK_CONFIG, 500, 0.01);
  assert.equal(eval26.signal, null);
  assert.match(eval26.reason, /MaxSpreadPoints/i);

  // 4. Configurable Session hours allow 08:45 when startHour = 8
  const customCfg = { ...DEFAULT_TREND_PULLBACK_CONFIG, startHour: 8, endHour: 17 };
  const customEval = evaluateTrendPullbackForMarket(morningMarket, customCfg, 500, 0.01);
  assert.equal(customEval.inSession, true);
  assert.equal(customEval.signal, 'BUY');
});

test('Preserves 0.01 fixed lots, Nearest Pivot SL / Pivot-RR TP, 6-symbol whitelist, and Equity Kill-Switch', () => {
  const valid = buildTrendPullbackScenario('BUY', { endHourUtc: 13, endMinuteUtc: 0 });
  const eurusd = makeTestMarket('EURUSDm', valid.bars, { spreadPoints: 10 });
  const evalRes = evaluateTrendPullbackForMarket(eurusd, DEFAULT_TREND_PULLBACK_CONFIG, 500, 0.01);

  assert.equal(evalRes.signal, 'BUY');
  assert.equal(evalRes.lots, 0.01);
  assert.ok(evalRes.slPips >= 1);
  assert.ok(evalRes.tpPips >= evalRes.slPips);
  assert.equal(DEFAULT_TREND_PULLBACK_CONFIG.stopLossMethod, 'PIVOT_LEVEL');
  assert.equal(DEFAULT_TREND_PULLBACK_CONFIG.takeProfitMethod, 'PIVOT_RR');
  assert.deepEqual(APPROVED_INSTRUMENT_BASES, [
    'EURUSD',
    'USDJPY',
    'GBPUSD',
    'AUDUSD',
    'USDCAD',
    'XAUUSD',
  ]);

  // Non-approved instrument must never receive an entry signal
  const btcusd = makeTestMarket('BTCUSDm', valid.bars, { spreadPoints: 10 });
  const btcEval = evaluateTrendPullbackForMarket(btcusd, DEFAULT_TREND_PULLBACK_CONFIG, 500, 0.01);
  assert.equal(btcEval.signal, null);

  // Target Equity Goal Kill-Switch continues blocking auto-trade once reached
  const killRes = evaluateEquityKillSwitch(
    {
      enabled: true,
      targetType: 'PROFIT_TARGET',
      targetAmount: 50,
      baselineEquity: 500,
      triggered: false,
      triggeredAt: null,
      triggeredEquity: null,
      triggeredReason: null,
    },
    {
      equity: 555,
      dataSourceMode: 'SIMULATION',
      mt5Connected: false,
    }
  );
  assert.equal(killRes.reachedNow, true);
  assert.equal(killRes.canExecuteAutoTrade, false);
});

test('Settings validation & persistence preserve Trend-Pullback Confluence EA configuration across restarts', () => {
  const invalidCheck = validateTrendPullbackConfig({
    startHour: 18,
    endHour: 18,
    macdFastPeriod: 26,
    macdSlowPeriod: 12,
    maxSpreadPoints: 0,
  });
  assert.equal(invalidCheck.valid, false);
  assert.ok(invalidCheck.errors.endHour);
  assert.ok(invalidCheck.errors.macdSlowPeriod);
  assert.ok(invalidCheck.errors.maxSpreadPoints);

  const validPersisted = validatePersistedSettings({
    settings: {
      ...DEFAULT_TRADING_SETTINGS,
      strategy: 'Trend-Pullback Confluence',
      maxOpenTrades: 2,
    },
    manualLots: 0.01,
    trendPullback: {
      ...DEFAULT_TREND_PULLBACK_CONFIG,
      startHour: 8,
      endHour: 19,
      maxSpreadPoints: 30,
      fixedLots: 0.01,
    },
  });
  assert.equal(validPersisted.valid, true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'exness-tp-settings-'));
  const filePath = path.join(tmpDir, 'settings.json');
  try {
    savePersistedSettings(
      {
        settings: {
          ...DEFAULT_TRADING_SETTINGS,
          strategy: 'Trend-Pullback Confluence',
          maxOpenTrades: 2,
        },
        manualLots: 0.01,
        trendPullback: {
          ...DEFAULT_TREND_PULLBACK_CONFIG,
          startHour: 9,
          endHour: 18,
          maxSpreadPoints: 25,
          fixedLots: 0.01,
        },
      },
      filePath
    );

    const reloaded = loadPersistedSettings(filePath);
    assert.equal(reloaded.exists, true);
    assert.equal(reloaded.data.settings.strategy, 'Trend-Pullback Confluence');
    assert.equal(reloaded.data.settings.maxOpenTrades, 2);
    assert.equal(reloaded.data.manualLots, 0.01);
    assert.equal(reloaded.data.trendPullback.startHour, 9);
    assert.equal(reloaded.data.trendPullback.endHour, 18);
    assert.equal(reloaded.data.trendPullback.maxSpreadPoints, 25);
    assert.equal(reloaded.data.trendPullback.stopLossMethod, 'PIVOT_LEVEL');
    assert.equal(reloaded.data.trendPullback.takeProfitMethod, 'PIVOT_RR');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
