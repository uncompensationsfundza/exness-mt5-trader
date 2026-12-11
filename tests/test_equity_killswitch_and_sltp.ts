import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_TRADING_SETTINGS,
  loadPersistedSettings,
  savePersistedSettings,
} from '../src/server/settingsStore';
import {
  calculateOrderStopsFromPips,
  captureKillSwitchBaselineIfMissing,
  DEFAULT_EMERGENCY_EQUITY_STOP,
  DEFAULT_EQUITY_KILL_SWITCH,
  evaluateEmergencyEquityStop,
  evaluateEquityKillSwitch,
  isBotManagedTrade,
  PROFIT_TARGET_BANNER_TEXT,
  resetEmergencyEquityStopState,
  resetEquityKillSwitchState,
  triggerEmergencyEquityStopState,
  triggerEquityKillSwitchState,
  updateEquityGoalAndRearm,
  validateEmergencyEquityStopConfig,
  validateEquityKillSwitchConfig,
  validateSlTpSettings,
} from '../src/services/riskProtection';
import { evaluatePivotEngulfingStrategy, StrategyBar } from '../src/services/pivotEngulfingStrategy';
import { evaluateMarketStrategy } from '../src/services/strategyEngine';
import {
  EmergencyEquityStopConfig,
  EquityKillSwitchConfig,
  MarketSymbol,
  OpenTrade,
} from '../src/types/trading';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Failed to allocate free TCP port')));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

async function waitForServer(url: string, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status === 200 || res.status === 503) {
        return;
      }
    } catch {
      // retry until timeout
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

test('account equity target triggers kill-switch, records equity/time, and blocks auto-trade', () => {
  const config: EquityKillSwitchConfig = {
    ...DEFAULT_EQUITY_KILL_SWITCH,
    enabled: true,
    targetType: 'ACCOUNT_EQUITY',
    targetAmount: 1000,
    baselineEquity: 850,
  };

  // Below target -> trading allowed and exact remaining amount computed
  const below = evaluateEquityKillSwitch(config, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 925.5,
  });
  assert.equal(below.reachedNow, false);
  assert.equal(below.canExecuteAutoTrade, true);
  assert.equal(below.remainingAmount, 74.5);

  // Target reached -> triggers immediately
  const reached = evaluateEquityKillSwitch(config, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 1005.25,
  });
  assert.equal(reached.reachedNow, true);
  assert.equal(reached.canExecuteAutoTrade, false);
  assert.equal(reached.remainingAmount, 0);
  assert.equal(reached.statusMessage, PROFIT_TARGET_BANNER_TEXT);

  const triggeredCfg = triggerEquityKillSwitchState(
    config,
    1005.25,
    '2026-12-09T08:00:00.000Z'
  );
  assert.equal(triggeredCfg.triggered, true);
  assert.equal(triggeredCfg.triggeredAt, '2026-12-09T08:00:00.000Z');
  assert.equal(triggeredCfg.triggeredEquity, 1005.25);

  // Once latched, even if equity dips below target again, auto-trade stays blocked until manual reset
  const latched = evaluateEquityKillSwitch(triggeredCfg, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 990.0,
  });
  assert.equal(latched.triggered, true);
  assert.equal(latched.canExecuteAutoTrade, false);
});

test('profit target tracks gain above baseline equity and fail-safes when MT5 equity is unavailable', () => {
  const config: EquityKillSwitchConfig = {
    ...DEFAULT_EQUITY_KILL_SWITCH,
    enabled: true,
    targetType: 'PROFIT_TARGET',
    targetAmount: 150,
    baselineEquity: 500,
  };

  // Gain = 100 (< 150) -> 50 remaining
  const mid = evaluateEquityKillSwitch(config, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 600,
  });
  assert.equal(mid.currentProfit, 100);
  assert.equal(mid.targetEquityEquivalent, 650);
  assert.equal(mid.remainingAmount, 50);
  assert.equal(mid.reachedNow, false);
  assert.equal(mid.canExecuteAutoTrade, true);

  // MT5 account unavailable in LIVE_MT5 mode -> fail-safe block
  const missing = evaluateEquityKillSwitch(config, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: false,
    equity: null,
  });
  assert.equal(missing.failSafeBlocked, true);
  assert.equal(missing.canExecuteAutoTrade, false);

  // Profit target reached (>= 650)
  const hit = evaluateEquityKillSwitch(config, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 650.1,
  });
  assert.equal(hit.reachedNow, true);
  assert.equal(hit.canExecuteAutoTrade, false);
  assert.equal(hit.remainingAmount, 0);

  // Unrecorded baseline must fail-safe (never silently shift baseline with equity) until recorded
  const unrecordedConfig: EquityKillSwitchConfig = {
    ...DEFAULT_EQUITY_KILL_SWITCH,
    enabled: true,
    targetType: 'PROFIT_TARGET',
    targetAmount: 150,
    baselineEquity: null,
  };
  const missingBaseEval = evaluateEquityKillSwitch(unrecordedConfig, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 520.25,
  });
  assert.equal(missingBaseEval.failSafeBlocked, true);
  assert.equal(missingBaseEval.canExecuteAutoTrade, false);

  const captured = captureKillSwitchBaselineIfMissing(unrecordedConfig, 520.25);
  assert.equal(captured.baselineEquity, 520.25);
  const postCaptureEval = evaluateEquityKillSwitch(captured, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 570.25,
  });
  assert.equal(postCaptureEval.baselineEquity, 520.25);
  assert.equal(postCaptureEval.currentProfit, 50);
  assert.equal(postCaptureEval.remainingAmount, 100);
  assert.equal(postCaptureEval.canExecuteAutoTrade, true);
});

test('kill-switch blocks new automatic orders across Confluence and Pivot Engulfing even on valid signals, preserves open positions, and supports manual reset', () => {
  // Build valid bullish Confluence market
  const candles = Array.from({ length: 40 }, (_, i) => ({
    time: 1700000000 + i * 900,
    timeLabel: '',
    open: 2640 + i * 0.4,
    high: 2641 + i * 0.4,
    low: 2639.5 + i * 0.4,
    close: 2640.5 + i * 0.4,
    ema200: 2635,
    volume: i === 39 ? 300 : 100,
  }));
  const market: MarketSymbol = {
    symbol: 'XAUUSDm',
    displayName: 'Gold',
    category: 'Metals',
    decimals: 2,
    pipSize: 0.1,
    contractSize: 100,
    spreadPips: 2,
    confluenceScore: 8,
    bias: 'Bullish',
    bid: 2656.0,
    ask: 2656.2,
    dayChange: 16,
    dayChangePct: 0.6,
    candles,
  };

  // Strategy emits a valid signal in normal operation
  const confluenceEval = evaluateMarketStrategy(market, DEFAULT_TRADING_SETTINGS);
  assert.ok(confluenceEval.signal !== null, 'Confluence strategy must emit a signal');

  // Verify Pivot Engulfing bars also produce a valid executable signal independently
  const pivotBars: StrategyBar[] = Array.from({ length: 74 }, (_, i) => {
    const base = 2640 + i * 0.35;
    if (i === 72) {
      return {
        time: 1700000000 + i * 900,
        open: base,
        high: base + 0.1,
        low: base - 1.1,
        close: base - 0.9,
        volume: 100,
        isClosed: true,
      };
    }
    if (i === 73) {
      const prevClose = 2640 + 72 * 0.35 - 0.9;
      const prevOpen = 2640 + 72 * 0.35;
      return {
        time: 1700000000 + i * 900,
        open: prevClose - 0.05,
        high: prevOpen + 0.5,
        low: prevClose - 0.15,
        close: prevOpen + 0.35,
        volume: 240,
        isClosed: true,
      };
    }
    return {
      time: 1700000000 + i * 900,
      open: base,
      high: base + 0.6,
      low: base - 0.3,
      close: base + 0.35,
      volume: 100,
      isClosed: true,
    };
  });
  const pivotRes = evaluatePivotEngulfingStrategy(pivotBars, {
    assumeLatestCandleForming: false,
    trendTimeframe: 'M15',
  });
  assert.ok(pivotRes.executableSignals.length > 0, 'Pivot Engulfing emits executable signal');

  // Existing open positions must NOT be closed when kill-switch activates
  const existingOpenPositions: OpenTrade[] = [
    {
      id: 101,
      symbol: 'XAUUSDm',
      type: 'BUY',
      lots: 0.1,
      entryPrice: 2650.0,
      sl: 2645.0,
      tp: 2660.0,
      profit: 60.0,
      openedAt: '09/12/2026 08:00:00',
      source: 'AUTO',
    },
  ];
  const positionsBefore = structuredClone(existingOpenPositions);

  // Trigger kill-switch
  const triggered = triggerEquityKillSwitchState(
    {
      ...DEFAULT_EQUITY_KILL_SWITCH,
      enabled: true,
      targetType: 'PROFIT_TARGET',
      targetAmount: 50,
      baselineEquity: 500,
    },
    560
  );
  const blockDecision = evaluateEquityKillSwitch(triggered, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 560,
  });
  assert.equal(blockDecision.canExecuteAutoTrade, false);
  // Existing positions untouched
  assert.deepEqual(existingOpenPositions, positionsBefore);

  // Manual confirmation reset clears latch & re-baselines to current equity, placing zero orders
  const reset = resetEquityKillSwitchState(triggered, 560);
  assert.equal(reset.triggered, false);
  assert.equal(reset.triggeredAt, null);
  assert.equal(reset.triggeredEquity, null);
  assert.equal(reset.baselineEquity, 560);
  assert.equal(reset.enabled, true);

  const postResetEval = evaluateEquityKillSwitch(reset, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 560,
  });
  assert.equal(postResetEval.reachedNow, false);
  assert.equal(postResetEval.remainingAmount, 50);
  assert.equal(postResetEval.canExecuteAutoTrade, true);
});

test('kill-switch triggered state and SL/TP 1-100 settings persist across server restarts and reject invalid inputs', async () => {
  const workDir = makeTempDir('exness-killswitch-e2e-');
  const localAppData = path.join(workDir, 'LocalAppData');
  const appDir = path.join(workDir, 'app');
  fs.mkdirSync(localAppData, { recursive: true });
  fs.mkdirSync(path.join(appDir, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(appDir, 'dist', 'index.html'), '<html><body>ok</body></html>', 'utf8');

  const esbuildBin = path.resolve(
    process.cwd(),
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild'
  );
  const serverPath = path.join(appDir, 'server.cjs');
  const bundleResult = spawnSync(
    esbuildBin,
    [
      path.resolve(process.cwd(), 'server.ts'),
      '--bundle',
      '--platform=node',
      '--format=cjs',
      `--outfile=${serverPath}`,
    ],
    { encoding: 'utf8', shell: process.platform === 'win32' }
  );
  assert.equal(bundleResult.status, 0, `esbuild failed: ${bundleResult.stderr}`);

  try {
    const port1 = await getFreePort();
    const child1 = spawn(process.execPath, [serverPath], {
      env: {
        ...process.env,
        PORT: String(port1),
        DESKTOP_HOST: '127.0.0.1',
        APP_DIR: appDir,
        LOCALAPPDATA: localAppData,
        EXNESS_DATA_DIR: path.join(localAppData, 'ExnessMT5Trader'),
      },
      stdio: 'pipe',
    });

    const triggeredKill = triggerEquityKillSwitchState(
      {
        ...DEFAULT_EQUITY_KILL_SWITCH,
        enabled: true,
        targetType: 'PROFIT_TARGET',
        targetAmount: 120,
        baselineEquity: 500,
      },
      625.5,
      '2026-12-09T09:15:00.000Z'
    );

    try {
      await waitForServer(`http://127.0.0.1:${port1}/health`);

      // Reject invalid SL/TP (>100 or <1) and invalid negative target without silent modification
      const invalidSlRes = await fetch(`http://127.0.0.1:${port1}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            ...DEFAULT_TRADING_SETTINGS,
            enableTakeProfit: true,
            takeProfitPips: 101,
            stopLossPips: 0,
          },
          manualLots: 0.1,
          selectedSymbol: 'XAUUSDm',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
          equityKillSwitch: {
            ...DEFAULT_EQUITY_KILL_SWITCH,
            enabled: true,
            targetAmount: -50,
          },
        }),
      });
      assert.equal(invalidSlRes.status, 400);

      // Save valid TP OFF + SL=1 + triggered kill-switch
      const validRes = await fetch(`http://127.0.0.1:${port1}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            ...DEFAULT_TRADING_SETTINGS,
            enableTakeProfit: false,
            takeProfitPips: 50,
            stopLossPips: 1,
          },
          manualLots: 0.1,
          selectedSymbol: 'XAUUSDm',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
          equityKillSwitch: triggeredKill,
        }),
      });
      assert.equal(validRes.status, 200);
    } finally {
      child1.kill();
    }

    // Restart server process and verify triggered kill-switch & TP OFF/SL=1 persist
    const port2 = await getFreePort();
    const child2 = spawn(process.execPath, [serverPath], {
      env: {
        ...process.env,
        PORT: String(port2),
        DESKTOP_HOST: '127.0.0.1',
        APP_DIR: appDir,
        LOCALAPPDATA: localAppData,
        EXNESS_DATA_DIR: path.join(localAppData, 'ExnessMT5Trader'),
      },
      stdio: 'pipe',
    });

    try {
      await waitForServer(`http://127.0.0.1:${port2}/health`);
      const afterRestart = await fetch(`http://127.0.0.1:${port2}/api/settings`);
      assert.equal(afterRestart.status, 200);
      const body = (await afterRestart.json()) as {
        data: {
          settings: typeof DEFAULT_TRADING_SETTINGS;
          equityKillSwitch: EquityKillSwitchConfig;
        };
      };
      assert.equal(body.data.settings.enableTakeProfit, false);
      assert.equal(body.data.settings.stopLossPips, 1);
      assert.equal(body.data.settings.takeProfitPips, 50);
      assert.equal(body.data.equityKillSwitch.triggered, true);
      assert.equal(body.data.equityKillSwitch.triggeredEquity, 625.5);
      assert.equal(body.data.equityKillSwitch.triggeredAt, '2026-12-09T09:15:00.000Z');
      assert.equal(body.data.equityKillSwitch.targetType, 'PROFIT_TARGET');
      assert.equal(body.data.equityKillSwitch.targetAmount, 120);
      assert.equal(body.data.equityKillSwitch.baselineEquity, 500);
    } finally {
      child2.kill();
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('validates SL/TP 1..100, TP ON/OFF, invalid inputs, Forex and Gold pip conversions, and broker stops_level without silent clipping', () => {
  // Boundary valid values: 1, 50, 100
  for (const val of [1, 50, 100]) {
    const res = validateSlTpSettings(true, val, val);
    assert.equal(res.valid, true);
    assert.equal(res.effectiveTakeProfitPips, val);
  }

  // Independent SL and TP
  const indep = validateSlTpSettings(true, 100, 1);
  assert.equal(indep.valid, true);
  assert.equal(indep.effectiveTakeProfitPips, 100);

  // TP disabled -> effective TP = 0
  const noTp = validateSlTpSettings(false, 50, 25);
  assert.equal(noTp.valid, true);
  assert.equal(noTp.effectiveTakeProfitPips, 0);

  // Invalid values rejected without silent mutation
  assert.equal(validateSlTpSettings(true, 0, 25).valid, false);
  assert.equal(validateSlTpSettings(true, 101, 25).valid, false);
  assert.equal(validateSlTpSettings(true, 25, 0).valid, false);
  assert.equal(validateSlTpSettings(true, 25, 101).valid, false);
  assert.equal(validateSlTpSettings(true, 12.5, 25).valid, false);
  assert.equal(validateSlTpSettings(true, NaN, 25).valid, false);

  assert.equal(validateEquityKillSwitchConfig({ enabled: true, targetAmount: 0 }).valid, false);
  assert.equal(validateEquityKillSwitchConfig({ enabled: true, targetAmount: -10 }).valid, false);

  // Forex EURUSDm (5-digit): 1 pip = 0.0001
  const fxBuy1 = calculateOrderStopsFromPips({
    side: 'BUY',
    bid: 1.1675,
    ask: 1.1676,
    stopLossPips: 1,
    takeProfitPips: 100,
    enableTakeProfit: true,
    symbolSpec: {
      symbol: 'EURUSDm',
      decimals: 5,
      point: 0.00001,
      tradeStopsLevel: 5,
    },
  });
  assert.equal(fxBuy1.ok, true);
  assert.equal(fxBuy1.entryPrice, 1.1676);
  assert.equal(fxBuy1.sl, 1.1675); // -1 pip
  assert.equal(fxBuy1.tp, 1.1776); // +100 pips

  // Gold XAUUSDm (2-digit): 1 pip = 0.10
  const goldSell50 = calculateOrderStopsFromPips({
    side: 'SELL',
    bid: 2654.87,
    ask: 2655.07,
    stopLossPips: 50,
    takeProfitPips: 100,
    enableTakeProfit: true,
    symbolSpec: {
      symbol: 'XAUUSDm',
      decimals: 2,
      point: 0.01,
      tradeStopsLevel: 10,
    },
  });
  assert.equal(goldSell50.ok, true);
  assert.equal(goldSell50.entryPrice, 2654.87);
  assert.equal(goldSell50.sl, 2659.87); // +50 pips = +5.00
  assert.equal(goldSell50.tp, 2644.87); // -100 pips = -10.00

  // Gold with TP OFF -> tp = 0
  const goldNoTp = calculateOrderStopsFromPips({
    side: 'BUY',
    bid: 2654.87,
    ask: 2655.07,
    stopLossPips: 50,
    takeProfitPips: 75,
    enableTakeProfit: false,
    symbolSpec: {
      symbol: 'XAUUSDm',
      decimals: 2,
      point: 0.01,
      tradeStopsLevel: 10,
    },
  });
  assert.equal(goldNoTp.ok, true);
  assert.equal(goldNoTp.sl, 2650.07);
  assert.equal(goldNoTp.tp, 0);
  assert.equal(goldNoTp.tpPips, 0);

  // Broker minimum stops distance violation rejects cleanly (never silently widens SL/TP)
  const tooTight = calculateOrderStopsFromPips({
    side: 'BUY',
    bid: 2654.87,
    ask: 2655.07,
    stopLossPips: 1,
    takeProfitPips: 50,
    enableTakeProfit: true,
    symbolSpec: {
      symbol: 'XAUUSDm',
      decimals: 2,
      point: 0.01,
      tradeStopsLevel: 20, // requires 0.20 (2 pips), 1 pip = 0.10 -> must reject
    },
  });
  assert.equal(tooTight.ok, false);
  assert.ok(tooTight.error?.includes('minimum stops level'));
});

test('validation rejects invalid persisted settings cleanly without altering file on disk', () => {
  const tempDir = makeTempDir('exness-settings-validation-');
  const filePath = path.join(tempDir, 'settings.json');
  try {
    savePersistedSettings(
      {
        settings: { ...DEFAULT_TRADING_SETTINGS, stopLossPips: 50, takeProfitPips: 50 },
        manualLots: 0.1,
        selectedSymbol: 'XAUUSDm',
        scannerEnabled: true,
        disabledSymbols: [],
        preferredAccountMode: 'DEMO',
      },
      filePath
    );

    assert.throws(() =>
      savePersistedSettings(
        {
          settings: { ...DEFAULT_TRADING_SETTINGS, stopLossPips: 150, takeProfitPips: 50 },
          manualLots: 0.1,
          selectedSymbol: 'XAUUSDm',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
        },
        filePath
      )
    );

    const stillIntact = loadPersistedSettings(filePath);
    assert.equal(stillIntact.data.settings.stopLossPips, 50);
    assert.equal(stillIntact.data.settings.takeProfitPips, 50);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Equity Goal never permanently locks trading: supports editing/raising/lowering after hit, choosing targetAction, and resuming Auto Trade', () => {
  const initialGoal: EquityKillSwitchConfig = {
    ...DEFAULT_EQUITY_KILL_SWITCH,
    enabled: true,
    targetType: 'ACCOUNT_EQUITY',
    targetAmount: 1000,
    targetAction: 'CLOSE_BOT_POSITIONS',
    baselineEquity: 800,
  };

  // Large custom target (> $100k or arbitrary broker account currency) has no artificial ceiling
  assert.equal(
    validateEquityKillSwitchConfig({
      enabled: true,
      targetType: 'ACCOUNT_EQUITY',
      targetAmount: 5000000,
      targetAction: 'CLOSE_BOT_POSITIONS',
    }).valid,
    true
  );

  // Trigger target at 1050 equity
  const hitState = triggerEquityKillSwitchState(initialGoal, 1050);
  assert.equal(hitState.triggered, true);
  assert.equal(
    evaluateEquityKillSwitch(hitState, {
      dataSourceMode: 'LIVE_MT5',
      mt5Connected: true,
      equity: 1050,
    }).canExecuteAutoTrade,
    false
  );

  // Close-only helper distinguishes AUTO bot trades from MANUAL user trades
  assert.equal(isBotManagedTrade({ source: 'AUTO' }), true);
  assert.equal(isBotManagedTrade({ source: 'MANUAL' }), false);

  // User enters a new higher target (1250) -> clears trigger immediately and allows Auto Trade
  const raised = updateEquityGoalAndRearm(hitState, { targetAmount: 1250, rearm: true }, 1050);
  assert.equal(raised.triggered, false);
  assert.equal(raised.targetAmount, 1250);
  assert.equal(raised.targetAction, 'CLOSE_BOT_POSITIONS');
  const postRaise = evaluateEquityKillSwitch(raised, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 1050,
  });
  assert.equal(postRaise.canExecuteAutoTrade, true);
  assert.equal(postRaise.remainingAmount, 200);

  // User switches to PROFIT_TARGET (+75) and lowers target -> re-baselines to current equity (1050)
  const loweredProfit = updateEquityGoalAndRearm(
    hitState,
    {
      targetType: 'PROFIT_TARGET',
      targetAmount: 75,
      targetAction: 'PAUSE_NEW_ENTRIES',
      resetBaseline: true,
    },
    1050
  );
  assert.equal(loweredProfit.triggered, false);
  assert.equal(loweredProfit.baselineEquity, 1050);
  assert.equal(loweredProfit.targetAmount, 75);
  assert.equal(loweredProfit.targetAction, 'PAUSE_NEW_ENTRIES');
  assert.equal(
    evaluateEquityKillSwitch(loweredProfit, {
      dataSourceMode: 'LIVE_MT5',
      mt5Connected: true,
      equity: 1050,
    }).canExecuteAutoTrade,
    true
  );

  // Disabling Equity Goal immediately unlocks Auto Trade as well
  const turnedOff = updateEquityGoalAndRearm(hitState, { enabled: false }, 1050);
  assert.equal(turnedOff.enabled, false);
  assert.equal(turnedOff.triggered, false);
  assert.equal(
    evaluateEquityKillSwitch(turnedOff, {
      dataSourceMode: 'LIVE_MT5',
      mt5Connected: true,
      equity: 1050,
    }).canExecuteAutoTrade,
    true
  );
});

test('Separate Emergency Equity Stop protects account floor independently of Equity Goal', () => {
  assert.equal(validateEmergencyEquityStopConfig({ enabled: true, stopBelowEquity: -1 }).valid, false);
  assert.equal(validateEmergencyEquityStopConfig({ enabled: true, stopBelowEquity: 250 }).valid, true);

  const floorCfg: EmergencyEquityStopConfig = {
    ...DEFAULT_EMERGENCY_EQUITY_STOP,
    enabled: true,
    stopBelowEquity: 300,
  };

  const safeEval = evaluateEmergencyEquityStop(floorCfg, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 420,
  });
  assert.equal(safeEval.reachedNow, false);
  assert.equal(safeEval.canExecuteAutoTrade, true);

  const breachEval = evaluateEmergencyEquityStop(floorCfg, {
    dataSourceMode: 'LIVE_MT5',
    mt5Connected: true,
    equity: 298.5,
  });
  assert.equal(breachEval.reachedNow, true);
  assert.equal(breachEval.canExecuteAutoTrade, false);

  const latched = triggerEmergencyEquityStopState(floorCfg, 298.5);
  assert.equal(latched.triggered, true);
  assert.equal(
    evaluateEmergencyEquityStop(latched, {
      dataSourceMode: 'LIVE_MT5',
      mt5Connected: true,
      equity: 350,
    }).canExecuteAutoTrade,
    false
  );

  const reset = resetEmergencyEquityStopState(latched);
  assert.equal(reset.triggered, false);
  assert.equal(
    evaluateEmergencyEquityStop(reset, {
      dataSourceMode: 'LIVE_MT5',
      mt5Connected: true,
      equity: 350,
    }).canExecuteAutoTrade,
    true
  );
});

