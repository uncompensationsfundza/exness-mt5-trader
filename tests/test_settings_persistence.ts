import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_TRADING_SETTINGS,
  getSettingsFilePath,
  loadPersistedSettings,
  savePersistedSettings,
} from '../src/server/settingsStore';
import { DEFAULT_PIVOT_ENGULFING_CONFIG } from '../src/services/pivotEngulfingStrategy';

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

test('loads safe defaults cleanly when settings file does not exist', () => {
  const tempDir = makeTempDir('exness-settings-missing-');
  const filePath = path.join(tempDir, 'settings.json');
  try {
    const res = loadPersistedSettings(filePath);
    assert.equal(res.exists, false);
    assert.equal(res.usedDefaults, true);
    assert.equal(res.restoredFromBackup, false);
    assert.deepEqual(res.data.settings, DEFAULT_TRADING_SETTINGS);
    assert.equal(res.data.manualLots, 0.1);
    assert.equal(res.data.selectedSymbol, 'XAUUSDm');
    assert.equal(res.data.scannerEnabled, true);
    assert.deepEqual(res.data.disabledSymbols, []);
    assert.equal(res.data.preferredAccountMode, 'DEMO');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('resolves settings path under LOCALAPPDATA/ExnessMT5Trader outside install folder', () => {
  const prevLocal = process.env.LOCALAPPDATA;
  const prevOverride = process.env.EXNESS_DATA_DIR;
  try {
    delete process.env.EXNESS_DATA_DIR;
    const tempLocalAppData = makeTempDir('exness-localappdata-');
    process.env.LOCALAPPDATA = tempLocalAppData;
    const resolved = getSettingsFilePath();
    assert.equal(resolved, path.join(tempLocalAppData, 'ExnessMT5Trader', 'settings.json'));
    fs.rmSync(tempLocalAppData, { recursive: true, force: true });
  } finally {
    if (prevLocal === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = prevLocal;
    if (prevOverride === undefined) delete process.env.EXNESS_DATA_DIR;
    else process.env.EXNESS_DATA_DIR = prevOverride;
  }
});

test('saves all settings atomically, creates backup, and strips secrets or autoTrade flags', () => {
  const tempDir = makeTempDir('exness-settings-save-');
  const filePath = path.join(tempDir, 'settings.json');
  try {
    const first = savePersistedSettings(
      {
        settings: {
          ...DEFAULT_TRADING_SETTINGS,
          strategy: 'EMA Cross',
          timeframe: 'H1',
          tradingMode: 'Conservative',
          riskPerTrade: '2%',
          symbolScope: 'Forex & Gold Only',
          maxOpenTrades: 7,
          maxDailyLoss: '-10%',
          takeProfitPips: 60,
          stopLossPips: 30,
          useTrendFilter: false,
          useVolumeFilter: false,
          enableNewsFilter: false,
        },
        manualLots: 0.5,
        selectedSymbol: 'EURUSDm',
        scannerEnabled: false,
        disabledSymbols: ['BTCUSDm', 'USOILm'],
        preferredAccountMode: 'REAL',
        // Disallowed or secret keys that must never persist
        token: 'super-secret-bridge-token',
        bridgeToken: 'another-secret',
        password: 'never-store-passwords',
        autoTrade: true,
        realConfirmed: true,
      },
      filePath
    );

    assert.equal(first.data.manualLots, 0.5);
    assert.equal(first.data.selectedSymbol, 'EURUSDm');
    assert.equal(first.data.settings.timeframe, 'H1');
    assert.equal(first.data.settings.riskPerTrade, '2%');
    assert.equal(first.data.preferredAccountMode, 'REAL');

    const rawOnDisk = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
    assert.equal('token' in rawOnDisk, false);
    assert.equal('bridgeToken' in rawOnDisk, false);
    assert.equal('password' in rawOnDisk, false);
    assert.equal('autoTrade' in rawOnDisk, false);
    assert.equal('realConfirmed' in rawOnDisk, false);

    // Save a second time so .bak retains the previous valid config
    const second = savePersistedSettings(
      {
        ...first.data,
        manualLots: 0.75,
        settings: {
          ...first.data.settings,
          timeframe: 'H4',
        },
      },
      filePath
    );
    assert.equal(second.data.manualLots, 0.75);
    assert.equal(fs.existsSync(second.backupPath), true);

    const reloaded = loadPersistedSettings(filePath);
    assert.equal(reloaded.exists, true);
    assert.equal(reloaded.restoredFromBackup, false);
    assert.equal(reloaded.data.manualLots, 0.75);
    assert.equal(reloaded.data.settings.timeframe, 'H4');
    assert.equal(reloaded.data.settings.strategy, 'EMA Cross');
    assert.equal(reloaded.data.settings.riskPerTrade, '2%');
    assert.equal(reloaded.data.settings.takeProfitPips, 60);
    assert.equal(reloaded.data.settings.stopLossPips, 30);
    assert.equal(reloaded.data.scannerEnabled, false);
    assert.deepEqual(reloaded.data.disabledSymbols, ['BTCUSDm', 'USOILm']);
    assert.equal(reloaded.data.preferredAccountMode, 'REAL');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('recovers from backup when settings.json is corrupted and falls back to defaults when both corrupt', () => {
  const tempDir = makeTempDir('exness-settings-corrupt-');
  const filePath = path.join(tempDir, 'settings.json');
  try {
    savePersistedSettings(
      {
        settings: { ...DEFAULT_TRADING_SETTINGS, timeframe: 'H1', riskPerTrade: '3%' },
        manualLots: 0.4,
        selectedSymbol: 'GBPUSDm',
        scannerEnabled: true,
        disabledSymbols: [],
        preferredAccountMode: 'DEMO',
      },
      filePath
    );
    savePersistedSettings(
      {
        settings: { ...DEFAULT_TRADING_SETTINGS, timeframe: 'M30', riskPerTrade: '2%' },
        manualLots: 0.5,
        selectedSymbol: 'EURUSDm',
        scannerEnabled: true,
        disabledSymbols: [],
        preferredAccountMode: 'DEMO',
      },
      filePath
    );

    // Corrupt primary settings.json
    fs.writeFileSync(filePath, '{ broken json !!!', 'utf8');
    const recovered = loadPersistedSettings(filePath);
    assert.equal(recovered.exists, true);
    assert.equal(recovered.restoredFromBackup, true);
    assert.equal(recovered.data.manualLots, 0.4);
    assert.equal(recovered.data.settings.timeframe, 'H1');

    // Corrupt backup too -> clean default fallback
    fs.writeFileSync(`${filePath}.bak`, 'not json either', 'utf8');
    const defaulted = loadPersistedSettings(filePath);
    assert.equal(defaulted.exists, false);
    assert.equal(defaulted.usedDefaults, true);
    assert.deepEqual(defaulted.data.settings, DEFAULT_TRADING_SETTINGS);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('server.cjs survives full app restart & version upgrade while preserving settings and executing zero trades', async () => {
  const workDir = makeTempDir('exness-settings-e2e-');
  const localAppData = path.join(workDir, 'LocalAppData');
  const v1Dir = path.join(workDir, 'app-v1.0.0');
  const v2Dir = path.join(workDir, 'app-v1.1.0');
  fs.mkdirSync(localAppData, { recursive: true });
  fs.mkdirSync(path.join(v1Dir, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(v2Dir, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(v1Dir, 'dist', 'index.html'), '<html><body>v1</body></html>', 'utf8');
  fs.writeFileSync(path.join(v2Dir, 'dist', 'index.html'), '<html><body>v2</body></html>', 'utf8');

  const esbuildBin = path.resolve(
    process.cwd(),
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild'
  );
  const v1ServerPath = path.join(v1Dir, 'server.cjs');
  const v2ServerPath = path.join(v2Dir, 'server.cjs');

  const bundleResult = spawnSync(
    esbuildBin,
    [
      path.resolve(process.cwd(), 'server.ts'),
      '--bundle',
      '--platform=node',
      '--format=cjs',
      `--outfile=${v1ServerPath}`,
    ],
    { encoding: 'utf8', shell: process.platform === 'win32' }
  );
  assert.equal(bundleResult.status, 0, `esbuild failed: ${bundleResult.stderr}`);
  fs.copyFileSync(v1ServerPath, v2ServerPath);

  try {
    const port1 = await getFreePort();
    const child1 = spawn(process.execPath, [v1ServerPath], {
      env: {
        ...process.env,
        PORT: String(port1),
        DESKTOP_HOST: '127.0.0.1',
        APP_DIR: v1Dir,
        LOCALAPPDATA: localAppData,
        EXNESS_DATA_DIR: path.join(localAppData, 'ExnessMT5Trader'),
      },
      stdio: 'pipe',
    });

    try {
      await waitForServer(`http://127.0.0.1:${port1}/health`);

      const initialGet = await fetch(`http://127.0.0.1:${port1}/api/settings`);
      assert.equal(initialGet.status, 200);
      const initialJson = (await initialGet.json()) as {
        ok: boolean;
        exists: boolean;
        data: { manualLots: number };
      };
      assert.equal(initialJson.ok, true);
      assert.equal(initialJson.exists, false);
      assert.equal(initialJson.data.manualLots, 0.1);

      const saveRes = await fetch(`http://127.0.0.1:${port1}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            ...DEFAULT_TRADING_SETTINGS,
            timeframe: 'H1',
            riskPerTrade: '3%',
            strategy: 'Breakout',
            takeProfitPips: 45,
            stopLossPips: 20,
          },
          manualLots: 0.5,
          selectedSymbol: 'GBPUSDm',
          scannerEnabled: false,
          disabledSymbols: ['XAUUSDm'],
          preferredAccountMode: 'REAL',
        }),
      });
      assert.equal(saveRes.status, 200);
      const saveJson = (await saveRes.json()) as { ok: boolean; settingsPath: string };
      assert.equal(saveJson.ok, true);
      assert.equal(
        saveJson.settingsPath,
        path.join(localAppData, 'ExnessMT5Trader', 'settings.json')
      );
      assert.equal(fs.existsSync(saveJson.settingsPath), true);
    } finally {
      child1.kill();
    }

    // Remove v1 install folder completely and boot v2 install folder (simulating app upgrade)
    fs.rmSync(v1Dir, { recursive: true, force: true });

    const port2 = await getFreePort();
    const child2 = spawn(process.execPath, [v2ServerPath], {
      env: {
        ...process.env,
        PORT: String(port2),
        DESKTOP_HOST: '127.0.0.1',
        APP_DIR: v2Dir,
        LOCALAPPDATA: localAppData,
        EXNESS_DATA_DIR: path.join(localAppData, 'ExnessMT5Trader'),
      },
      stdio: 'pipe',
    });

    try {
      await waitForServer(`http://127.0.0.1:${port2}/health`);
      const afterUpgrade = await fetch(`http://127.0.0.1:${port2}/api/settings`);
      assert.equal(afterUpgrade.status, 200);
      const upgradedJson = (await afterUpgrade.json()) as {
        ok: boolean;
        exists: boolean;
        data: {
          manualLots: number;
          selectedSymbol: string;
          scannerEnabled: boolean;
          disabledSymbols: string[];
          preferredAccountMode: string;
          settings: {
            timeframe: string;
            riskPerTrade: string;
            strategy: string;
            takeProfitPips: number;
            stopLossPips: number;
          };
          pivotEngulfing: unknown;
        };
      };
      assert.equal(upgradedJson.ok, true);
      assert.equal(upgradedJson.exists, true);
      assert.equal(upgradedJson.data.manualLots, 0.5);
      assert.equal(upgradedJson.data.selectedSymbol, 'GBPUSDm');
      assert.equal(upgradedJson.data.scannerEnabled, false);
      assert.deepEqual(upgradedJson.data.disabledSymbols, ['XAUUSDm']);
      assert.equal(upgradedJson.data.preferredAccountMode, 'REAL');
      assert.equal(upgradedJson.data.settings.timeframe, 'H1');
      assert.equal(upgradedJson.data.settings.riskPerTrade, '3%');
      assert.equal(upgradedJson.data.settings.strategy, 'Breakout');
      assert.equal(upgradedJson.data.settings.takeProfitPips, 45);
      assert.equal(upgradedJson.data.settings.stopLossPips, 20);
      assert.deepEqual(upgradedJson.data.pivotEngulfing, DEFAULT_PIVOT_ENGULFING_CONFIG);
    } finally {
      child2.kill();
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('persists custom Pivot Engulfing strategy parameters and rejects invalid config cleanly', async () => {
  const workDir = makeTempDir('exness-pivot-settings-');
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

  const customPivot = {
    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
    entryTimeframe: 'M5' as const,
    trendTimeframe: 'H1' as const,
    pivotTimeframe: 'D1' as const,
    fastEmaPeriod: 8,
    slowEmaPeriod: 24,
    smaTrendPeriod: 100,
    enableVolumeConfirmation: false,
    minVolumeRatio: 1.5,
    requireEngulfingConfirmation: true,
    stopLossMethod: 'FIXED_PIPS' as const,
    fixedStopLossPips: 180,
    takeProfitMethod: 'FIXED_RR' as const,
    rewardRiskRatio: 2.5,
    riskPerTradePct: 1.75,
    tradingSymbols: ['XAUUSDm', 'GBPUSDm'],
    allowBuy: true,
    allowSell: false,
  };

  try {
    const port = await getFreePort();
    const child = spawn(process.execPath, [serverPath], {
      env: {
        ...process.env,
        PORT: String(port),
        DESKTOP_HOST: '127.0.0.1',
        APP_DIR: appDir,
        LOCALAPPDATA: localAppData,
        EXNESS_DATA_DIR: path.join(localAppData, 'ExnessMT5Trader'),
      },
      stdio: 'pipe',
    });

    try {
      await waitForServer(`http://127.0.0.1:${port}/health`);

      // Invalid Pivot Engulfing (fast >= slow EMA) returns HTTP 400
      const invalidRes = await fetch(`http://127.0.0.1:${port}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: DEFAULT_TRADING_SETTINGS,
          manualLots: 0.1,
          selectedSymbol: 'XAUUSDm',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
          pivotEngulfing: {
            ...customPivot,
            fastEmaPeriod: 30,
            slowEmaPeriod: 20,
          },
        }),
      });
      assert.equal(invalidRes.status, 400);

      // Valid custom Pivot Engulfing persists cleanly across requests & file reload
      const validRes = await fetch(`http://127.0.0.1:${port}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: {
            ...DEFAULT_TRADING_SETTINGS,
            strategy: 'Pivot Engulfing',
          },
          manualLots: 0.25,
          selectedSymbol: 'XAUUSDm',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
          pivotEngulfing: customPivot,
        }),
      });
      assert.equal(validRes.status, 200);

      const getRes = await fetch(`http://127.0.0.1:${port}/api/settings`);
      assert.equal(getRes.status, 200);
      const loadedJson = (await getRes.json()) as {
        ok: boolean;
        exists: boolean;
        data: {
          settings: { strategy: string };
          pivotEngulfing: typeof customPivot;
        };
      };
      assert.equal(loadedJson.ok, true);
      assert.equal(loadedJson.exists, true);
      assert.equal(loadedJson.data.settings.strategy, 'Pivot Engulfing');
      assert.deepEqual(loadedJson.data.pivotEngulfing, customPivot);
    } finally {
      child.kill();
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('migrates legacy saved settings (enableSessionFilter: true -> false) without resetting other user settings and persists across restarts', () => {
  const tempDir = makeTempDir('exness-tp-legacy-migrate-');
  const filePath = path.join(tempDir, 'settings.json');
  try {
    // Write a legacy settings.json created before unrestricted market-hours migration (no unrestrictedMarketHoursMigrated flag)
    const legacyPayload = {
      version: 1,
      updatedAt: '2026-12-01T10:00:00.000Z',
      settings: {
        ...DEFAULT_TRADING_SETTINGS,
        strategy: 'Trend-Pullback Confluence',
        timeframe: 'M15',
        maxOpenTrades: 2,
        riskPerTrade: '2%',
        takeProfitPips: 55,
        stopLossPips: 22,
      },
      manualLots: 0.05,
      selectedSymbol: 'GBPUSDm',
      scannerEnabled: true,
      disabledSymbols: ['AUDUSDm'],
      preferredAccountMode: 'DEMO',
      trendPullback: {
        entryTimeframe: 'M15',
        pivotTimeframe: 'H1',
        enableSessionFilter: true,
        startHour: 9,
        endHour: 18,
        enableSpreadFilter: true,
        maxSpreadPoints: 25,
        emaPeriod: 200,
        rsiPeriod: 14,
        rsiBuyMax: 42,
        rsiSellMin: 58,
        macdFastPeriod: 12,
        macdSlowPeriod: 26,
        macdSignalPeriod: 9,
        atrPeriod: 14,
        stopLossMethod: 'PIVOT_LEVEL',
        fixedStopLossPips: 25,
        slAtrBuffer: 0.25,
        slAtrMultiplier: 1.5,
        minSlAtr: 1.0,
        takeProfitMethod: 'PIVOT_RR',
        fixedTakeProfitPips: 50,
        rewardRiskRatio: 2.0,
        minNetRewardRisk: 1.25,
        lotSizingMode: 'FIXED_LOTS',
        fixedLots: 0.01,
        riskPerTradePct: 1.0,
        tradingSymbols: ['EURUSDm', 'USDJPYm', 'GBPUSDm', 'AUDUSDm', 'USDCADm', 'XAUUSDm'],
        allowBuy: true,
        allowSell: true,
        assumeLatestCandleForming: true,
      },
      equityKillSwitch: {
        enabled: true,
        targetType: 'PROFIT_TARGET',
        targetAmount: 250,
        baselineEquity: 1000,
        triggered: false,
        triggeredAt: null,
        triggeredEquity: null,
        triggeredReason: null,
      },
    };
    fs.writeFileSync(filePath, JSON.stringify(legacyPayload, null, 2), 'utf8');

    // First boot after update migrates enableSessionFilter -> false and writes migrated flag to disk
    const firstBoot = loadPersistedSettings(filePath);
    assert.equal(firstBoot.exists, true);
    assert.equal(firstBoot.migrated, true);
    assert.equal(firstBoot.data.unrestrictedMarketHoursMigrated, true);
    assert.equal(firstBoot.data.trendPullback.enableSessionFilter, false);

    // Verify ALL other user settings were preserved intact without reset
    assert.equal(firstBoot.data.manualLots, 0.05);
    assert.equal(firstBoot.data.selectedSymbol, 'GBPUSDm');
    assert.equal(firstBoot.data.settings.strategy, 'Trend-Pullback Confluence');
    assert.equal(firstBoot.data.settings.maxOpenTrades, 2);
    assert.equal(firstBoot.data.settings.riskPerTrade, '2%');
    assert.equal(firstBoot.data.settings.takeProfitPips, 55);
    assert.equal(firstBoot.data.settings.stopLossPips, 22);
    assert.deepEqual(firstBoot.data.disabledSymbols, ['AUDUSDm']);
    assert.equal(firstBoot.data.trendPullback.rsiBuyMax, 42);
    assert.equal(firstBoot.data.trendPullback.rsiSellMin, 58);
    assert.equal(firstBoot.data.trendPullback.maxSpreadPoints, 25);

    // Simulated Windows/app restart reloads cleanly and keeps Allow All Market Hours active
    const secondBoot = loadPersistedSettings(filePath);
    assert.equal(secondBoot.migrated, false);
    assert.equal(secondBoot.data.unrestrictedMarketHoursMigrated, true);
    assert.equal(secondBoot.data.trendPullback.enableSessionFilter, false);

    // If user later intentionally turns Session Filter ON via UI/API, that manual choice persists across restarts
    savePersistedSettings(
      {
        ...secondBoot.data,
        trendPullback: {
          ...secondBoot.data.trendPullback,
          enableSessionFilter: true,
        },
      },
      filePath
    );
    const manualEnableReload = loadPersistedSettings(filePath);
    assert.equal(manualEnableReload.migrated, false);
    assert.equal(manualEnableReload.data.trendPullback.enableSessionFilter, true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('persists selected mt5TerminalPath and derivBotConfig across restarts while rejecting invalid Deriv config', async () => {
  const workDir = makeTempDir('exness-universal-settings-');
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
    const port = await getFreePort();
    const child = spawn(process.execPath, [serverPath], {
      env: {
        ...process.env,
        PORT: String(port),
        DESKTOP_HOST: '127.0.0.1',
        APP_DIR: appDir,
        LOCALAPPDATA: localAppData,
        EXNESS_DATA_DIR: path.join(localAppData, 'ExnessMT5Trader'),
      },
      stdio: 'pipe',
    });

    try {
      await waitForServer(`http://127.0.0.1:${port}/health`);

      const badDerivRes = await fetch(`http://127.0.0.1:${port}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: DEFAULT_TRADING_SETTINGS,
          manualLots: 0.1,
          selectedSymbol: 'EURUSD.a',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
          derivBotConfig: {
            tradeType: 'ACCUMULATORS',
            strategyId: 'accu_martingale',
            symbol: 'R_100',
            initialStake: 0,
            growthRate: 0.03,
            profitThreshold: 25,
            lossThreshold: 15,
            size: 2,
            sellCondition: 'TAKE_PROFIT',
            takeProfit: 4,
          },
        }),
      });
      assert.equal(badDerivRes.status, 400);

      const customTermPath = 'C:\\Program Files\\IC Markets MetaTrader 5\\terminal64.exe';
      const saveOk = await fetch(`http://127.0.0.1:${port}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mt5TerminalPath: customTermPath,
          settings: DEFAULT_TRADING_SETTINGS,
          manualLots: 0.2,
          selectedSymbol: 'EURUSD.a',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
          derivBotConfig: {
            tradeType: 'ACCUMULATORS',
            strategyId: 'accu_1_3_2_6',
            symbol: '1HZ75V',
            initialStake: 2,
            growthRate: 0.04,
            profitThreshold: 30,
            lossThreshold: 12,
            size: 1,
            sellCondition: 'TAKE_PROFIT',
            takeProfit: 5,
            accountMode: 'DEMO',
            realConfirmed: false,
          },
        }),
      });
      assert.equal(saveOk.status, 200);

      const reloaded = await fetch(`http://127.0.0.1:${port}/api/settings`);
      const json = (await reloaded.json()) as {
        data: {
          mt5TerminalPath?: string;
          derivBotConfig?: {
            tradeType: string;
            strategyId: string;
            symbol: string;
            initialStake: number;
            growthRate: number;
            profitThreshold: number;
            lossThreshold: number;
            takeProfit: number;
            accountMode: string;
          };
        };
      };
      assert.equal(json.data.mt5TerminalPath, customTermPath);
      assert.equal(json.data.derivBotConfig?.tradeType, 'ACCUMULATORS');
      assert.equal(json.data.derivBotConfig?.strategyId, 'accu_1_3_2_6');
      assert.equal(json.data.derivBotConfig?.symbol, '1HZ75V');
      assert.equal(json.data.derivBotConfig?.initialStake, 2);
      assert.equal(json.data.derivBotConfig?.growthRate, 0.04);
      assert.equal(json.data.derivBotConfig?.profitThreshold, 30);
      assert.equal(json.data.derivBotConfig?.lossThreshold, 12);
      assert.equal(json.data.derivBotConfig?.takeProfit, 5);
      assert.equal(json.data.derivBotConfig?.accountMode, 'DEMO');
    } finally {
      child.kill();
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('migrates legacy 6-symbol settings once to include BTCUSDm & ETHUSDm while preserving user edits', () => {
  const tempDir = makeTempDir('exness-crypto-migrate-');
  const filePath = path.join(tempDir, 'settings.json');
  try {
    const legacyPayload = {
      version: 1,
      updatedAt: '2026-12-08T10:00:00.000Z',
      unrestrictedMarketHoursMigrated: true,
      settings: {
        ...DEFAULT_TRADING_SETTINGS,
        strategy: 'Trend-Pullback Confluence',
        riskPerTrade: '2%',
      },
      manualLots: 0.03,
      selectedSymbol: 'EURUSDm',
      scannerEnabled: true,
      disabledSymbols: [],
      preferredAccountMode: 'DEMO',
      trendPullback: {
        entryTimeframe: 'M15',
        pivotTimeframe: 'H1',
        enableSessionFilter: false,
        startHour: 9,
        endHour: 18,
        enableSpreadFilter: true,
        maxSpreadPoints: 25,
        emaPeriod: 200,
        rsiPeriod: 14,
        rsiBuyMax: 45,
        rsiSellMin: 55,
        macdFastPeriod: 12,
        macdSlowPeriod: 26,
        macdSignalPeriod: 9,
        atrPeriod: 14,
        stopLossMethod: 'PIVOT_LEVEL',
        fixedStopLossPips: 25,
        slAtrBuffer: 0.25,
        slAtrMultiplier: 1.5,
        minSlAtr: 1.0,
        takeProfitMethod: 'PIVOT_RR',
        fixedTakeProfitPips: 50,
        rewardRiskRatio: 2.0,
        minNetRewardRisk: 1.25,
        lotSizingMode: 'FIXED_LOTS',
        fixedLots: 0.01,
        riskPerTradePct: 1.0,
        tradingSymbols: ['EURUSDm', 'USDJPYm', 'GBPUSDm', 'AUDUSDm', 'USDCADm', 'XAUUSDm'],
        allowBuy: true,
        allowSell: true,
        assumeLatestCandleForming: true,
      },
    };
    fs.writeFileSync(filePath, JSON.stringify(legacyPayload, null, 2), 'utf8');

    const firstBoot = loadPersistedSettings(filePath);
    assert.equal(firstBoot.migrated, true);
    assert.equal(firstBoot.data.cryptoPairsMigrated, true);
    assert.equal(firstBoot.data.manualLots, 0.03);
    assert.equal(firstBoot.data.settings.riskPerTrade, '2%');
    assert.ok(firstBoot.data.trendPullback.tradingSymbols.includes('BTCUSDm'));
    assert.ok(firstBoot.data.trendPullback.tradingSymbols.includes('ETHUSDm'));
    assert.ok(firstBoot.data.pivotEngulfing.tradingSymbols.includes('BTCUSDm'));
    assert.ok(firstBoot.data.pivotEngulfing.tradingSymbols.includes('ETHUSDm'));

    // If user intentionally unchecks BTCUSDm later, subsequent loads do NOT re-inject it
    savePersistedSettings(
      {
        ...firstBoot.data,
        trendPullback: {
          ...firstBoot.data.trendPullback,
          tradingSymbols: firstBoot.data.trendPullback.tradingSymbols.filter((s) => s !== 'BTCUSDm'),
        },
      },
      filePath
    );
    const secondBoot = loadPersistedSettings(filePath);
    assert.equal(secondBoot.migrated, false);
    assert.equal(secondBoot.data.trendPullback.tradingSymbols.includes('BTCUSDm'), false);
    assert.equal(secondBoot.data.trendPullback.tradingSymbols.includes('ETHUSDm'), true);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});


