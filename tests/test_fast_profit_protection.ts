import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_TRADING_SETTINGS } from '../src/server/settingsStore';
import {
  calculateBreakEvenSlPrice,
  calculateQuickProfitTargetMoney,
  DEFAULT_FAST_PROFIT_PROTECTION,
  evaluatePositionFastProfitProtection,
  validateFastProfitProtectionConfig,
} from '../src/services/riskProtection';
import { FastProfitProtectionConfig, MarketSymbol, OpenTrade } from '../src/types/trading';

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
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

const GOLD_MARKET: MarketSymbol = {
  symbol: 'XAUUSDm',
  displayName: 'Gold',
  category: 'Metals',
  decimals: 2,
  pipSize: 0.1,
  point: 0.01,
  tickSize: 0.01,
  tickValue: 1.0,
  tickValueProfit: 1.0,
  contractSize: 100,
  tradeStopsLevel: 10, // 0.10 min stop distance (1 pip)
  spreadPips: 2,
  confluenceScore: 7,
  bias: 'Bullish',
  bid: 2656.5,
  ask: 2656.7,
  dayChange: 0,
  dayChangePct: 0,
  candles: [],
};

const USDJPY_MARKET: MarketSymbol = {
  symbol: 'USDJPYm',
  displayName: 'USD/JPY',
  category: 'Forex',
  decimals: 3,
  pipSize: 0.01,
  point: 0.001,
  tickSize: 0.001,
  tickValue: 0.6667, // Exact MT5 tick value in USD account currency at 150.00
  tickValueProfit: 0.6667,
  contractSize: 100000,
  tradeStopsLevel: 10,
  spreadPips: 1.5,
  confluenceScore: 6,
  bias: 'Bearish',
  bid: 149.85,
  ask: 149.865,
  dayChange: 0,
  dayChangePct: 0,
  candles: [],
};

test('Quick Take Profit uses exact MT5 symbol specs and net floating profit, never closing prematurely on brief small profit', () => {
  // 10 pips on USDJPYm at 0.10 lots with tickValueProfit=0.6667 => 10 * (0.01/0.001) * 0.6667 * 0.10 = $6.67 (NOT $10!)
  const jpyTarget = calculateQuickProfitTargetMoney(0.1, 10, {
    symbol: 'USDJPYm',
    decimals: 3,
    point: 0.001,
    tickSize: 0.001,
    tickValueProfit: 0.6667,
    pipSize: 0.01,
    contractSize: 100000,
  });
  assert.equal(jpyTarget, 6.67);

  const cfg: FastProfitProtectionConfig = {
    ...DEFAULT_FAST_PROFIT_PROTECTION,
    enableQuickTakeProfit: true,
    quickProfitPips: 10,
  };

  // SELL position with brief small profit ($2.50 < $6.67 target) -> MUST NOT CLOSE
  const smallProfitSell: OpenTrade = {
    id: 201,
    symbol: 'USDJPYm',
    type: 'SELL',
    lots: 0.1,
    entryPrice: 149.9,
    sl: 150.15,
    tp: 149.4,
    profit: 2.5,
    swap: 0,
    commission: 0,
    netProfit: 2.5,
    openedAt: '',
    source: 'AUTO',
  };
  const holdSmall = evaluatePositionFastProfitProtection({
    trade: smallProfitSell,
    market: USDJPY_MARKET,
    config: cfg,
  });
  assert.equal(holdSmall.action, 'NOOP');

  // Gross profit reached $6.80, but swap/commission leaves netProfit = $6.10 (< $6.67) -> MUST NOT CLOSE
  const feeReducedSell: OpenTrade = {
    ...smallProfitSell,
    profit: 6.8,
    swap: -0.35,
    commission: -0.35,
    netProfit: 6.1,
  };
  const holdAfterCosts = evaluatePositionFastProfitProtection({
    trade: feeReducedSell,
    market: USDJPY_MARKET,
    config: cfg,
  });
  assert.equal(holdAfterCosts.action, 'NOOP');

  // Net floating profit reaches $6.70 (>= $6.67) on SELL -> CLOSES FULL POSITION
  const reachedSell: OpenTrade = {
    ...smallProfitSell,
    profit: 7.4,
    swap: -0.35,
    commission: -0.35,
    netProfit: 6.7,
  };
  const closeSell = evaluatePositionFastProfitProtection({
    trade: reachedSell,
    market: USDJPY_MARKET,
    config: cfg,
  });
  assert.equal(closeSell.action, 'CLOSE_QUICK_TP');

  // BUY position on XAUUSDm (0.10 lots, 10 pips => $10.00 target) -> CLOSES AT >= $10.00
  const reachedGoldBuy: OpenTrade = {
    id: 202,
    symbol: 'XAUUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 2655.0,
    sl: 2652.5,
    tp: 2665.0,
    profit: 11.2,
    swap: -0.5,
    commission: -0.7,
    netProfit: 10.0,
    openedAt: '',
    source: 'MANUAL',
  };
  const closeGold = evaluatePositionFastProfitProtection({
    trade: reachedGoldBuy,
    market: GOLD_MARKET,
    config: cfg,
  });
  assert.equal(closeGold.action, 'CLOSE_QUICK_TP');
});

test('Break-Even Protection moves BUY and SELL stops to cost-adjusted entry and never worsens existing SL', () => {
  const cfg: FastProfitProtectionConfig = {
    ...DEFAULT_FAST_PROFIT_PROTECTION,
    enableBreakEven: true,
    breakEvenActivationPips: 10,
  };

  // BUY XAUUSDm at 2655.00 (0.10 lots), current bid = 2656.50 (+15 pips >= 10 pips activation)
  // Swap (-0.80) + Commission (-0.70) = -1.50 USD => needs +0.15 price buffer => BE SL = 2655.15
  const beSlBuy = calculateBreakEvenSlPrice({
    side: 'BUY',
    entryPrice: 2655.0,
    lots: 0.1,
    swap: -0.8,
    commission: -0.7,
    spec: {
      symbol: 'XAUUSDm',
      decimals: 2,
      point: 0.01,
      tickSize: 0.01,
      tickValueProfit: 1.0,
      pipSize: 0.1,
    },
  });
  assert.equal(beSlBuy, 2655.15);

  const buyTrade: OpenTrade = {
    id: 301,
    symbol: 'XAUUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 2655.0,
    sl: 2652.5,
    tp: 2665.0,
    profit: 15.0,
    swap: -0.8,
    commission: -0.7,
    netProfit: 13.5,
    openedAt: '',
    source: 'AUTO',
  };
  const beDecisionBuy = evaluatePositionFastProfitProtection({
    trade: buyTrade,
    market: GOLD_MARKET,
    config: cfg,
  });
  assert.equal(beDecisionBuy.action, 'MODIFY_SL');
  if (beDecisionBuy.action === 'MODIFY_SL') {
    assert.equal(beDecisionBuy.nextSl, 2655.15);
    assert.equal(beDecisionBuy.keepTp, 2665.0);
  }

  // If BUY already has a tighter SL at 2655.80, Break-Even MUST NOT pull SL back down to 2655.15
  const tighterBuyDecision = evaluatePositionFastProfitProtection({
    trade: { ...buyTrade, sl: 2655.8 },
    market: GOLD_MARKET,
    config: cfg,
  });
  assert.equal(tighterBuyDecision.action, 'NOOP');

  // SELL EURUSDm at 1.16800 (0.10 lots), ask = 1.16650 (+15 pips), swap+comm = -$1.00 => BE = 1.16790
  const fxMarket: MarketSymbol = {
    symbol: 'EURUSDm',
    displayName: 'EUR/USD',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    point: 0.00001,
    tickSize: 0.00001,
    tickValueProfit: 1.0,
    contractSize: 100000,
    tradeStopsLevel: 5,
    spreadPips: 1,
    confluenceScore: 7,
    bias: 'Bearish',
    bid: 1.1664,
    ask: 1.1665,
    dayChange: 0,
    dayChangePct: 0,
    candles: [],
  };
  const sellTrade: OpenTrade = {
    id: 302,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.1,
    entryPrice: 1.168,
    sl: 1.1705,
    tp: 0, // Take Profit OFF preserved
    profit: 15.0,
    swap: -0.3,
    commission: -0.7,
    netProfit: 14.0,
    openedAt: '',
    source: 'AUTO',
  };
  const beDecisionSell = evaluatePositionFastProfitProtection({
    trade: sellTrade,
    market: fxMarket,
    config: cfg,
  });
  assert.equal(beDecisionSell.action, 'MODIFY_SL');
  if (beDecisionSell.action === 'MODIFY_SL') {
    assert.equal(beDecisionSell.nextSl, 1.1679);
    assert.equal(beDecisionSell.keepTp, 0);
  }
});

test('Trailing Profit Protection trails BUY & SELL forwards, respects broker stops_level, and never moves backwards', () => {
  const cfg: FastProfitProtectionConfig = {
    ...DEFAULT_FAST_PROFIT_PROTECTION,
    enableTrailingProfit: true,
    trailingActivationPips: 15,
    trailingDistancePips: 8,
  };

  // BUY Gold at 2654.00 -> bid = 2656.50 (+25 pips >= 15 activation) -> trail SL = 2656.50 - 0.80 = 2655.70
  const buyTrade: OpenTrade = {
    id: 401,
    symbol: 'XAUUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 2654.0,
    sl: 2651.5,
    tp: 2664.0,
    profit: 25.0,
    netProfit: 25.0,
    openedAt: '',
    source: 'AUTO',
  };
  const moveForward = evaluatePositionFastProfitProtection({
    trade: buyTrade,
    market: GOLD_MARKET,
    config: cfg,
  });
  assert.equal(moveForward.action, 'MODIFY_SL');
  if (moveForward.action === 'MODIFY_SL') {
    assert.equal(moveForward.nextSl, 2655.7);
  }

  // Price pulls back slightly (bid = 2656.20 -> trail would be 2655.40 < current SL 2655.70) -> NEVER MOVES BACKWARDS
  const pullbackMarket = { ...GOLD_MARKET, bid: 2656.2, ask: 2656.4 };
  const holdTrailing = evaluatePositionFastProfitProtection({
    trade: { ...buyTrade, sl: 2655.7 },
    market: pullbackMarket,
    config: cfg,
  });
  assert.equal(holdTrailing.action, 'NOOP');

  // SELL Gold at 2660.00 -> ask = 2657.50 (+25 pips >= 15 activation) -> trail SL = 2657.50 + 0.80 = 2658.30
  const sellMarket = { ...GOLD_MARKET, bid: 2657.3, ask: 2657.5 };
  const sellTrade: OpenTrade = {
    id: 402,
    symbol: 'XAUUSDm',
    type: 'SELL',
    lots: 0.1,
    entryPrice: 2660.0,
    sl: 2662.5,
    tp: 2650.0,
    profit: 25.0,
    netProfit: 25.0,
    openedAt: '',
    source: 'AUTO',
  };
  const moveSell = evaluatePositionFastProfitProtection({
    trade: sellTrade,
    market: sellMarket,
    config: cfg,
  });
  assert.equal(moveSell.action, 'MODIFY_SL');
  if (moveSell.action === 'MODIFY_SL') {
    assert.equal(moveSell.nextSl, 2658.3);
  }

  // Broker stops_level too large for trailing distance (stops_level = 100 points = 10 pips, trailing = 8 pips) -> BLOCKED_STOPS_LEVEL cleanly
  const strictBrokerMarket = { ...GOLD_MARKET, tradeStopsLevel: 100 };
  const blocked = evaluatePositionFastProfitProtection({
    trade: buyTrade,
    market: strictBrokerMarket,
    config: cfg,
  });
  assert.equal(blocked.action, 'BLOCKED_STOPS_LEVEL');
});

test('Fast Profit Protection settings validate 1-100 pips and persist across full server.cjs restart', async () => {
  assert.equal(
    validateFastProfitProtectionConfig({
      enableQuickTakeProfit: true,
      quickProfitPips: 0,
      enableTrailingProfit: true,
      trailingActivationPips: 101,
      trailingDistancePips: 12.5,
      enableBreakEven: true,
      breakEvenActivationPips: -2,
    }).valid,
    false
  );

  const workDir = makeTempDir('exness-fast-profit-e2e-');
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

    try {
      await waitForServer(`http://127.0.0.1:${port1}/health`);

      // Invalid pip threshold (>100 / <1) must return HTTP 400
      const badRes = await fetch(`http://127.0.0.1:${port1}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: DEFAULT_TRADING_SETTINGS,
          manualLots: 0.1,
          selectedSymbol: 'XAUUSDm',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
          fastProfitProtection: {
            enableQuickTakeProfit: true,
            quickProfitPips: 105,
            enableTrailingProfit: true,
            trailingActivationPips: 0,
            trailingDistancePips: 8,
            enableBreakEven: true,
            breakEvenActivationPips: 10,
          },
        }),
      });
      assert.equal(badRes.status, 400);

      // Save valid Fast Profit Protection configuration
      const saveRes = await fetch(`http://127.0.0.1:${port1}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          settings: DEFAULT_TRADING_SETTINGS,
          manualLots: 0.1,
          selectedSymbol: 'XAUUSDm',
          scannerEnabled: true,
          disabledSymbols: [],
          preferredAccountMode: 'DEMO',
          fastProfitProtection: {
            enableQuickTakeProfit: true,
            quickProfitPips: 12,
            enableTrailingProfit: true,
            trailingActivationPips: 18,
            trailingDistancePips: 7,
            enableBreakEven: true,
            breakEvenActivationPips: 9,
          },
        }),
      });
      assert.equal(saveRes.status, 200);
    } finally {
      child1.kill();
    }

    // Restart server process and verify Fast Profit Protection settings restored identically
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
        data: { fastProfitProtection: FastProfitProtectionConfig };
      };
      assert.deepEqual(body.data.fastProfitProtection, {
        enableQuickTakeProfit: true,
        quickProfitPips: 12,
        enableTrailingProfit: true,
        trailingActivationPips: 18,
        trailingDistancePips: 7,
        enableBreakEven: true,
        breakEvenActivationPips: 9,
      });
    } finally {
      child2.kill();
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('Disabling any or all Fast Profit Protections never closes positions or removes existing SL/TP', () => {
  const activeBuy: OpenTrade = {
    id: 501,
    symbol: 'XAUUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 2654.0,
    sl: 2655.5,
    tp: 2665.0,
    profit: 25.0,
    swap: -0.2,
    commission: -0.7,
    netProfit: 24.1,
    openedAt: '',
    source: 'MANUAL',
  };

  // All protections OFF -> NOOP, never closes and never zeroes SL/TP
  const allOff = evaluatePositionFastProfitProtection({
    trade: activeBuy,
    market: GOLD_MARKET,
    config: DEFAULT_FAST_PROFIT_PROTECTION,
  });
  assert.equal(allOff.action, 'NOOP');

  // Disabling Quick TP & Break-Even while Trailing SL would sit behind existing protective SL (2655.70 vs bid 2656.50, 12 pips distance = 2655.30 < 2655.50) -> NOOP
  const trailDisabledOrBehind = evaluatePositionFastProfitProtection({
    trade: activeBuy,
    market: GOLD_MARKET,
    config: {
      enableQuickTakeProfit: false,
      quickProfitPips: 10,
      enableTrailingProfit: true,
      trailingActivationPips: 10,
      trailingDistancePips: 12,
      enableBreakEven: false,
      breakEvenActivationPips: 10,
    },
  });
  assert.equal(trailDisabledOrBehind.action, 'NOOP');
});
