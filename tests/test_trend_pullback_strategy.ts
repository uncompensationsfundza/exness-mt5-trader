import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_TREND_PULLBACK_CONFIG,
  buildTrendPullbackDiagnostics,
  calculateMacdSeries,
  calculateRsiSeries,
  computeSymbolSpreadPoints,
  evaluateTrendPullbackForMarket,
  evaluateTrendPullbackStrategy,
  formatBrokerServerTime,
  formatBrokerUtcOffsetLabel,
  isWithinBrokerSessionHours,
  resolveEffectiveMaxSpreadPoints,
  resolveMarketBrokerTimestampSec,
  validateTrendPullbackConfig,
} from '../src/services/trendPullbackStrategy';
import {
  areMarketCandlesStale,
  isMarketEligibleForCandleFetch,
  selectSymbolsForCandleRefresh,
} from '../src/services/multiSymbolScanner';
import { StrategyBar } from '../src/services/pivotEngulfingStrategy';
import {
  DEFAULT_TRADING_SETTINGS,
  loadPersistedSettings,
  savePersistedSettings,
  validatePersistedSettings,
} from '../src/server/settingsStore';
import { evaluateEquityKillSwitch } from '../src/services/riskProtection';
import { APPROVED_INSTRUMENT_BASES } from '../src/services/instrumentUniverse';
import { MarketSymbol, OpenTrade } from '../src/types/trading';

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
  const upper = symbol.toUpperCase();
  const isJpy = upper.includes('JPY');
  const isXau = upper.includes('XAU');
  const isCrypto = upper.includes('BTC') || upper.includes('ETH');
  const point = isCrypto || isXau ? 0.01 : isJpy ? 0.001 : 0.00001;
  const pipSize = isCrypto ? 1.0 : isXau ? 0.1 : isJpy ? 0.01 : 0.0001;
  const decimals = isCrypto || isXau ? 2 : isJpy ? 3 : 5;
  const last = bars[bars.length - 1];
  const bid = overrides.bid ?? last?.close ?? 1.1;
  const spreadPoints = overrides.spreadPoints ?? 12;
  const ask = overrides.ask ?? Number((bid + spreadPoints * point).toFixed(decimals));

  return {
    symbol,
    displayName: symbol,
    category: isCrypto ? 'Crypto' : isXau ? 'Metals' : 'Forex',
    bid,
    ask,
    point,
    spreadPips: Number((isCrypto ? spreadPoints * point : spreadPoints / 10).toFixed(2)),
    spreadPoints,
    tickTime: overrides.tickTime ?? last?.time ?? 0,
    dayChange: 0,
    dayChangePct: 0,
    confluenceScore: 5,
    bias: 'Waiting',
    pipSize,
    decimals,
    contractSize: isCrypto ? 1 : isXau ? 100 : 100000,
    volumeMin: isCrypto ? 0.001 : 0.01,
    volumeMax: 100,
    volumeStep: isCrypto ? 0.001 : 0.01,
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

  // 2. Default config has session hours removed (unrestricted open-to-close)
  assert.equal(DEFAULT_TREND_PULLBACK_CONFIG.enableSessionFilter, false);

  const outMorning = buildTrendPullbackScenario('BUY', { endHourUtc: 8, endMinuteUtc: 45 });
  const morningMarket = makeTestMarket('EURUSDm', outMorning.bars, {
    spreadPoints: 10,
    tickTime: outMorning.bars[outMorning.bars.length - 1].time,
  });
  const unrestrictedMorningEval = evaluateTrendPullbackForMarket(
    morningMarket,
    DEFAULT_TREND_PULLBACK_CONFIG,
    500,
    0.01
  );
  assert.equal(unrestrictedMorningEval.signal, 'BUY');
  assert.equal(unrestrictedMorningEval.inSession, true);

  // When Session Filter is explicitly enabled (e.g. 09:00-18:00), 08:45 and 18:00 are blocked
  const sessionEnabledCfg = { ...DEFAULT_TREND_PULLBACK_CONFIG, enableSessionFilter: true };
  const morningEval = evaluateTrendPullbackForMarket(
    morningMarket,
    sessionEnabledCfg,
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
    sessionEnabledCfg,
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
  const eval25 = evaluateTrendPullbackForMarket(market25, sessionEnabledCfg, 500, 0.01);
  assert.equal(eval25.signal, 'BUY');
  assert.equal(eval25.lots, 0.01);
  assert.equal(computeSymbolSpreadPoints(market25), 25);

  const market26 = makeTestMarket('EURUSDm', validSession.bars, {
    spreadPoints: 26,
    tickTime: validSession.bars[validSession.bars.length - 1].time,
  });
  const eval26 = evaluateTrendPullbackForMarket(market26, sessionEnabledCfg, 500, 0.01);
  assert.equal(eval26.signal, null);
  assert.match(eval26.reason, /MaxSpread(Points)?/i);

  // 4. Configurable Session hours allow 08:45 when startHour = 8
  const customCfg = {
    ...DEFAULT_TREND_PULLBACK_CONFIG,
    enableSessionFilter: true,
    startHour: 8,
    endHour: 17,
  };
  const customEval = evaluateTrendPullbackForMarket(morningMarket, customCfg, 500, 0.01);
  assert.equal(customEval.inSession, true);
  assert.equal(customEval.signal, 'BUY');
});

test('Preserves 0.01 fixed lots, Nearest Pivot SL / Pivot-RR TP, 8-symbol whitelist, and Equity Kill-Switch', () => {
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
    'BTCUSD',
    'ETHUSD',
  ]);

  // Non-approved instrument (e.g. BTCUSDT or USOILm) must never receive an entry signal
  const usdt = makeTestMarket('BTCUSDT', valid.bars, { spreadPoints: 10 });
  const usdtEval = evaluateTrendPullbackForMarket(usdt, DEFAULT_TREND_PULLBACK_CONFIG, 500, 0.01);
  assert.equal(usdtEval.signal, null);
  const oil = makeTestMarket('USOILm', valid.bars, { spreadPoints: 10 });
  const oilEval = evaluateTrendPullbackForMarket(oil, DEFAULT_TREND_PULLBACK_CONFIG, 500, 0.01);
  assert.equal(oilEval.signal, null);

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

function buildScaledInstrumentScenario(
  symbol: string,
  direction: 'BUY' | 'SELL',
  opts: { scale: number; startPrice: number; decimals: number; hour?: number }
): StrategyBar[] {
  const totalBars = 260;
  const evalIdx = totalBars - 2;
  const latestTs = makeServerTimestamp(opts.hour ?? 12, 0, 4);
  const s = opts.scale;

  const closes: number[] = [];
  for (let i = 0; i < totalBars; i++) {
    if (direction === 'BUY') {
      if (i < evalIdx - 12) {
        closes.push(opts.startPrice + i * 0.38 * s);
      } else if (i < evalIdx - 2) {
        const step = i - (evalIdx - 12);
        closes.push(closes[i - 1] + (step === 0 ? -1.0 * s : -1.45 * s));
      } else if (i <= evalIdx) {
        closes.push(closes[i - 1] + 0.2 * s);
      } else {
        closes.push(closes[i - 1] + 0.15 * s);
      }
    } else {
      if (i < evalIdx - 12) {
        closes.push(opts.startPrice - i * 0.38 * s);
      } else if (i < evalIdx - 2) {
        const step = i - (evalIdx - 12);
        closes.push(closes[i - 1] + (step === 0 ? 1.0 * s : 1.45 * s));
      } else if (i <= evalIdx) {
        closes.push(closes[i - 1] - 0.2 * s);
      } else {
        closes.push(closes[i - 1] - 0.15 * s);
      }
    }
  }

  for (let step = 0; step < 30; step++) {
    const pre = calculateMacdSeries(closes.slice(0, evalIdx + 1), 12, 26, 9);
    if (direction === 'BUY' && pre.main[evalIdx - 1] > pre.signal[evalIdx - 1]) {
      closes[evalIdx - 1] -= 0.5 * s;
    } else if (direction === 'SELL' && pre.main[evalIdx - 1] < pre.signal[evalIdx - 1]) {
      closes[evalIdx - 1] += 0.5 * s;
    } else {
      break;
    }
  }

  for (let step = 0; step < 60; step++) {
    const nowM = calculateMacdSeries(closes.slice(0, evalIdx + 1), 12, 26, 9);
    if (direction === 'BUY' && nowM.main[evalIdx] <= nowM.signal[evalIdx]) {
      closes[evalIdx] += 1.2 * s;
    } else if (direction === 'SELL' && nowM.main[evalIdx] >= nowM.signal[evalIdx]) {
      closes[evalIdx] -= 1.2 * s;
    } else {
      break;
    }
  }
  closes[totalBars - 1] = closes[evalIdx] + (direction === 'BUY' ? 0.15 * s : -0.15 * s);

  const pow = Math.pow(10, opts.decimals);
  const roundP = (v: number) => Math.round(v * pow) / pow;
  const bars: StrategyBar[] = [];
  for (let i = 0; i < totalBars; i++) {
    const time = latestTs - (totalBars - 1 - i) * M15_SEC;
    const open = i > 0 ? bars[i - 1].close : roundP(closes[0]);
    const close = roundP(closes[i]);
    bars.push({
      time,
      open,
      high: roundP(Math.max(open, close) + 0.6 * s),
      low: roundP(Math.min(open, close) - 0.6 * s),
      close,
      volume: 140,
      isClosed: i < totalBars - 1,
    });
  }
  return bars;
}

test('Independently evaluates BUY and SELL signals & valid EMA200/RSI14/MACD across all 8 approved instruments including BTCUSDm & ETHUSDm', () => {
  const instruments: Array<{ symbol: string; startBuy: number; startSell: number; scale: number; decimals: number; spreadPoints?: number }> = [
    { symbol: 'EURUSDm', startBuy: 1.08, startSell: 1.25, scale: 0.001, decimals: 5 },
    { symbol: 'USDJPY.m', startBuy: 142.0, startSell: 162.0, scale: 0.1, decimals: 3 },
    { symbol: 'GBPUSD_m', startBuy: 1.22, startSell: 1.38, scale: 0.001, decimals: 5 },
    { symbol: 'AUDUSDpro', startBuy: 0.62, startSell: 0.72, scale: 0.0008, decimals: 5 },
    { symbol: 'USDCADc', startBuy: 1.32, startSell: 1.48, scale: 0.001, decimals: 5 },
    { symbol: 'XAUUSDraw', startBuy: 2450.0, startSell: 2950.0, scale: 1.0, decimals: 2 },
    { symbol: 'BTCUSDm', startBuy: 92000.0, startSell: 102000.0, scale: 80.0, decimals: 2, spreadPoints: 1800 },
    { symbol: 'ETHUSD.r', startBuy: 3100.0, startSell: 3750.0, scale: 4.5, decimals: 2, spreadPoints: 120 },
  ];

  for (const inst of instruments) {
    const buyBars = buildScaledInstrumentScenario(inst.symbol, 'BUY', {
      scale: inst.scale,
      startPrice: inst.startBuy,
      decimals: inst.decimals,
      hour: 2,
    });
    const buyMkt = makeTestMarket(inst.symbol, buyBars, { spreadPoints: inst.spreadPoints ?? 14 });
    const buyEval = evaluateTrendPullbackForMarket(buyMkt, DEFAULT_TREND_PULLBACK_CONFIG, 500, 0.01);
    assert.equal(buyEval.signal, 'BUY', `Expected BUY signal on ${inst.symbol}, got reason: ${buyEval.reason}`);
    assert.equal(buyEval.lots, 0.01);
    assert.ok(buyEval.slPips >= 1 && buyEval.tpPips >= buyEval.slPips);

    const sellBars = buildScaledInstrumentScenario(inst.symbol, 'SELL', {
      scale: inst.scale,
      startPrice: inst.startSell,
      decimals: inst.decimals,
      hour: 22,
    });
    const sellMkt = makeTestMarket(inst.symbol, sellBars, { spreadPoints: inst.spreadPoints ?? 14 });
    const sellEval = evaluateTrendPullbackForMarket(sellMkt, DEFAULT_TREND_PULLBACK_CONFIG, 500, 0.01);
    assert.equal(sellEval.signal, 'SELL', `Expected SELL signal on ${inst.symbol}, got reason: ${sellEval.reason}`);
    assert.equal(sellEval.lots, 0.01);
  }

  // Forex retains exact maxSpreadPoints=25 while Crypto scales proportionally by spot/point
  const fxSample = makeTestMarket('EURUSDm', buildScaledInstrumentScenario('EURUSDm', 'BUY', { scale: 0.001, startPrice: 1.08, decimals: 5 }), { spreadPoints: 12 });
  assert.equal(
    resolveEffectiveMaxSpreadPoints(DEFAULT_TREND_PULLBACK_CONFIG, {
      symbol: fxSample.symbol,
      category: fxSample.category,
      point: fxSample.point,
      decimals: fxSample.decimals,
      referencePrice: fxSample.bid,
    }),
    25
  );
  const btcSample = makeTestMarket('BTCUSDm', buildScaledInstrumentScenario('BTCUSDm', 'BUY', { scale: 80.0, startPrice: 92000.0, decimals: 2 }), { spreadPoints: 1800 });
  assert.ok(
    resolveEffectiveMaxSpreadPoints(DEFAULT_TREND_PULLBACK_CONFIG, {
      symbol: btcSample.symbol,
      category: btcSample.category,
      point: btcSample.point,
      decimals: btcSample.decimals,
      referencePrice: btcSample.bid,
    }) > 5000
  );
});

test('Broker server time handles UTC+0 (Exness) vs GMT+2/+3 offsets cleanly and resolves stale tick fallback via bridge clock', () => {
  // Real UTC 07:30 -> GMT+2 broker server timestamp encodes 09:30 -> inside 09:00-18:00 broker session
  const gmt2BrokerTick = makeServerTimestamp(9, 30);
  const sessionCheck = isWithinBrokerSessionHours(gmt2BrokerTick, 9, 18);
  assert.equal(sessionCheck.serverHour, 9);
  assert.equal(sessionCheck.inSession, true);
  assert.equal(formatBrokerServerTime(gmt2BrokerTick, false), '09:30');
  assert.equal(formatBrokerUtcOffsetLabel(7200), 'GMT+2');
  assert.equal(formatBrokerUtcOffsetLabel(0), 'GMT+0');

  // If symbol tick_time is missing/0 transiently, resolveMarketBrokerTimestampSec prefers live bridgeServerTimeSec
  // over stale candle bar time
  const staleBarTs = makeServerTimestamp(8, 15);
  const liveBridgeTs = makeServerTimestamp(10, 45);
  const mkt = makeTestMarket('EURUSDm', buildScaledInstrumentScenario('EURUSDm', 'BUY', { scale: 0.001, startPrice: 1.08, decimals: 5 }), {
    tickTime: 0,
  });
  mkt.candles[mkt.candles.length - 1].time = staleBarTs;
  assert.equal(resolveMarketBrokerTimestampSec(mkt, liveBridgeTs), liveBridgeTs);
});

test('Multi-symbol scanner fetches all 6 symbols on startup, honors quotePending activation, and refreshes on bar rollover', () => {
  const bases = ['EURUSDm', 'USDJPYm', 'GBPUSDm', 'AUDUSDm', 'USDCADm', 'XAUUSDm'];
  const fullBars = buildScaledInstrumentScenario('EURUSDm', 'BUY', { scale: 0.001, startPrice: 1.08, decimals: 5 });
  const barNow = fullBars[fullBars.length - 1].time;

  // Startup: only EURUSDm has candles, other 5 symbols (including quotePending GBPUSDm) have 0 bars
  const universeStartup: MarketSymbol[] = bases.map((sym, idx) =>
    makeTestMarket(sym, idx === 0 ? fullBars : [], {
      tradable: sym !== 'GBPUSDm',
      quotePending: sym === 'GBPUSDm',
      untradableReason: sym === 'GBPUSDm' ? 'Waiting for initial quote after MarketWatch activation' : null,
      candles: [],
    })
  );
  assert.equal(isMarketEligibleForCandleFetch(universeStartup[2]), true);

  const startupPlan = selectSymbolsForCandleRefresh({
    universeMarkets: universeStartup,
    prevMarkets: [],
    targetSymbol: 'EURUSDm',
    timeframe: 'M15',
    timeframeChanged: false,
    requiredBars: 302,
    brokerNowSec: barNow,
    roundRobinIdx: 0,
  });
  // All 6 symbols must be queued immediately — zero round-robin starvation
  assert.deepEqual(startupPlan.symbolsToFetch.sort(), [...bases].sort());

  // Next poll within SAME M15 bucket when all 6 symbols already hold >= 302 bars:
  // fetches selected symbol + 1 safety-net rotating symbol (no redundant 6x fetches mid-bar)
  const paddedBars = Array.from({ length: 302 }, (_, i) => ({
    time: barNow - (301 - i) * M15_SEC,
    timeLabel: '',
    open: 1.1,
    high: 1.101,
    low: 1.099,
    close: 1.1005,
    ema200: 1.09,
  }));
  const hydratedUniverse = bases.map((sym) =>
    makeTestMarket(sym, [], {
      candles: paddedBars,
      tickTime: barNow + 60,
    })
  );
  const midBarPlan = selectSymbolsForCandleRefresh({
    universeMarkets: hydratedUniverse,
    prevMarkets: hydratedUniverse,
    targetSymbol: 'EURUSDm',
    timeframe: 'M15',
    timeframeChanged: false,
    requiredBars: 302,
    brokerNowSec: barNow + 60,
    roundRobinIdx: 0,
  });
  assert.equal(midBarPlan.symbolsToFetch.includes('EURUSDm'), true);
  assert.equal(midBarPlan.symbolsToFetch.length, 2);

  // As soon as M15 bar closes and broker enters next bucket (+900s), ALL stale symbols refresh together
  assert.equal(areMarketCandlesStale(paddedBars, 'M15', 302, barNow + M15_SEC + 1, false), true);
  const rolloverUniverse = bases.map((sym) =>
    makeTestMarket(sym, [], {
      candles: paddedBars,
      tickTime: barNow + M15_SEC + 2,
    })
  );
  const rolloverPlan = selectSymbolsForCandleRefresh({
    universeMarkets: rolloverUniverse,
    prevMarkets: hydratedUniverse,
    targetSymbol: 'EURUSDm',
    timeframe: 'M15',
    timeframeChanged: false,
    requiredBars: 302,
    brokerNowSec: barNow + M15_SEC + 2,
    roundRobinIdx: 0,
  });
  assert.deepEqual(rolloverPlan.symbolsToFetch.sort(), [...bases].sort());
});

test('Live Diagnostic Builder reports exact status codes across all rejection & readiness gates', () => {
  const buyBars = buildScaledInstrumentScenario('EURUSDm', 'BUY', { scale: 0.001, startPrice: 1.08, decimals: 5, hour: 8 });
  // Shift early historical bars (0..195) higher so EMA200[1] sits above Close[1] while recent bars keep exact BULL MACD cross
  const emaFailBars = buyBars.map((b, idx) =>
    idx <= 195
      ? {
          ...b,
          open: b.open + 0.25,
          high: b.high + 0.25,
          low: b.low + 0.25,
          close: b.close + 0.25,
        }
      : b
  );
  const flatNoCross = Array.from({ length: 260 }, (_, i) => ({
    time: makeServerTimestamp(12, 0, 4) - (259 - i) * M15_SEC,
    open: 1.15,
    high: 1.151,
    low: 1.149,
    close: 1.15,
    volume: 100,
    isClosed: i < 259,
  }));

  const mReady = makeTestMarket('EURUSDm', buyBars, { spreadPoints: 10 });
  const mWaiting = makeTestMarket('USDJPYm', [], { candles: [], tradable: true });
  const mSpread = makeTestMarket('GBPUSDm', buyBars, { spreadPoints: 32 });
  const mNoCross = makeTestMarket('AUDUSDm', flatNoCross, { spreadPoints: 10 });
  const mEmaFail = makeTestMarket('USDCADm', emaFailBars, { spreadPoints: 10 });

  // Verify SIGNAL READY, WAITING FOR CANDLES, SPREAD BLOCKED, NO MACD CROSSOVER, and EMA FILTER FAILED
  const diags = buildTrendPullbackDiagnostics({
    markets: [mReady, mWaiting, mSpread, mNoCross, mEmaFail],
    config: DEFAULT_TREND_PULLBACK_CONFIG,
    openTrades: [],
    maxOpenTrades: 2,
    bridgeServerTimeSec: buyBars[buyBars.length - 1].time,
  });

  assert.equal(diags[0].statusCode, 'SIGNAL READY');
  assert.equal(diags[1].statusCode, 'WAITING FOR CANDLES');
  assert.equal(diags[2].statusCode, 'SPREAD BLOCKED');
  assert.equal(diags[3].statusCode, 'NO MACD CROSSOVER');
  assert.equal(diags[4].statusCode, 'EMA FILTER FAILED');

  // Verify RSI FILTER FAILED when MACD crosses & EMA passes but RSI[2] is outside pullback limit
  const diagsRsiBlocked = buildTrendPullbackDiagnostics({
    markets: [mReady],
    config: { ...DEFAULT_TREND_PULLBACK_CONFIG, rsiBuyMax: 5 },
    openTrades: [],
    maxOpenTrades: 2,
    bridgeServerTimeSec: buyBars[buyBars.length - 1].time,
  });
  assert.equal(diagsRsiBlocked[0].statusCode, 'RSI FILTER FAILED');

  // Verify OUTSIDE SESSION when session filter enabled, POSITION ALREADY OPEN, and MAX TRADES REACHED
  const diagsSessionBlocked = buildTrendPullbackDiagnostics({
    markets: [mReady],
    config: { ...DEFAULT_TREND_PULLBACK_CONFIG, enableSessionFilter: true, startHour: 9, endHour: 18 },
    openTrades: [],
    maxOpenTrades: 2,
    bridgeServerTimeSec: makeServerTimestamp(8, 30, 4),
  });
  assert.equal(diagsSessionBlocked[0].statusCode, 'OUTSIDE SESSION');

  const openTrades: OpenTrade[] = [
    {
      id: 1,
      symbol: 'EURUSDm',
      type: 'BUY',
      lots: 0.01,
      entryPrice: 1.15,
      sl: 1.14,
      tp: 1.17,
      profit: 0.5,
      openedAt: '',
      source: 'AUTO',
    },
    {
      id: 2,
      symbol: 'USDJPYm',
      type: 'SELL',
      lots: 0.01,
      entryPrice: 150.0,
      sl: 150.5,
      tp: 149.0,
      profit: 0.2,
      openedAt: '',
      source: 'AUTO',
    },
  ];
  const mOtherReady = makeTestMarket('GBPUSDm', buyBars, { spreadPoints: 10 });
  const diagsPositionGated = buildTrendPullbackDiagnostics({
    markets: [mReady, mOtherReady],
    config: DEFAULT_TREND_PULLBACK_CONFIG,
    openTrades,
    maxOpenTrades: 2,
    bridgeServerTimeSec: buyBars[buyBars.length - 1].time,
  });
  assert.equal(diagsPositionGated[0].statusCode, 'POSITION ALREADY OPEN');
  assert.equal(diagsPositionGated[1].statusCode, 'MAX TRADES REACHED');
});

test('Trades all open market hours outside 09:00-18:00 and automatically stops entries when market closes', () => {
  // Verify signal fires across hours outside the old 09:00-18:00 window whenever market is open
  for (const hour of [0, 3, 8, 19, 23]) {
    const bars = buildScaledInstrumentScenario('EURUSDm', 'BUY', {
      scale: 0.001,
      startPrice: 1.08,
      decimals: 5,
      hour,
    });
    const openMkt = makeTestMarket('EURUSDm', bars, { spreadPoints: 11, tradable: true });
    const evalOpen = evaluateTrendPullbackForMarket(
      openMkt,
      DEFAULT_TREND_PULLBACK_CONFIG,
      500,
      0.01
    );
    assert.equal(evalOpen.inSession, true);
    assert.equal(evalOpen.signal, 'BUY', `Expected BUY allowed at hour ${hour}:00`);

    // When market closes on that symbol (tradable: false), entries stop immediately and diagnostics show MARKET CLOSED
    const closedMkt = makeTestMarket('EURUSDm', bars, {
      spreadPoints: 11,
      tradable: false,
      untradableReason: 'Market closed or no live quote',
    });
    assert.equal(isMarketEligibleForCandleFetch(closedMkt), false);
    const evalClosed = evaluateTrendPullbackForMarket(
      closedMkt,
      DEFAULT_TREND_PULLBACK_CONFIG,
      500,
      0.01
    );
    assert.equal(evalClosed.signal, null);
    assert.match(evalClosed.reason, /market closed/i);

    const closedDiag = buildTrendPullbackDiagnostics({
      markets: [closedMkt],
      config: DEFAULT_TREND_PULLBACK_CONFIG,
      openTrades: [],
      maxOpenTrades: 2,
      bridgeServerTimeSec: bars[bars.length - 1].time,
    });
    assert.equal(closedDiag[0].statusCode, 'MARKET CLOSED');
    assert.equal(closedDiag[0].signal, null);
    assert.equal(closedDiag[0].sessionStatus, 'UNRESTRICTED');
  }

  // Distinct unavailable / quote-pending / MarketWatch / trading-disabled reasons surface explicitly
  const diagExtra = buildTrendPullbackDiagnostics({
    markets: [
      makeTestMarket('BTCUSD', [], { tradable: false, availabilityStatus: 'MISSING', untradableReason: 'Symbol unavailable on MT5' }),
      makeTestMarket('ETHUSDm', [], { tradable: false, quotePending: true, availabilityStatus: 'WAITING_QUOTE', untradableReason: 'Waiting for initial quote' }),
      makeTestMarket('AUDUSDm', [], { tradable: false, availabilityStatus: 'SELECT_FAILED', untradableReason: 'MarketWatch selection failed' }),
      makeTestMarket('USDCADm', [], { tradable: false, availabilityStatus: 'TRADING_DISABLED', untradableReason: 'Trading disabled by broker' }),
    ],
    config: DEFAULT_TREND_PULLBACK_CONFIG,
    openTrades: [],
    maxOpenTrades: 2,
  });
  assert.equal(diagExtra[0].statusCode, 'UNAVAILABLE');
  assert.equal(diagExtra[1].statusCode, 'WAITING FOR QUOTE');
  assert.equal(diagExtra[2].statusCode, 'MARKETWATCH FAILED');
  assert.equal(diagExtra[3].statusCode, 'TRADING DISABLED');
});

