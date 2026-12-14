import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildRecoveryOrderComment,
  calculateRecoveryLegVolume,
  createDefaultAutomaticRecoveryConfig,
  evaluateRecoveryCandidates,
  evaluateRecoveryExitDecision,
  isEligibleRecoveryOriginalTrade,
  isRecoveryOrderComment,
  parseRecoveryOrderComment,
  reconcileRecoveryBaskets,
  RECOVERY_DEFAULT_TRADES_PER_BATCH,
  RECOVERY_MAX_TRADES_PER_BATCH,
  RECOVERY_MIN_TRADES_PER_BATCH,
  validateAutomaticRecoveryConfig,
} from '../src/services/automaticRecoveryManager';
import {
  BOT_AUTO_COMMENT,
  BOT_MANUAL_COMMENT,
  buildHedgeOrderComment,
  createDefaultImmediateHedgeConfig,
  evaluateImmediateHedgeCandidates,
  isEligibleBotOriginalTrade,
} from '../src/services/immediateHedgeManager';
import {
  collectKnownBotTicketSets,
  PersistedBotTradeRecord,
} from '../src/services/botTradeRegistry';
import {
  AutomaticRecoveryConfig,
  HedgeBasket,
  MarketSymbol,
  OpenTrade,
  RecoveryBasket,
  RecoveryLegRecord,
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
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

const EURUSD_MKT: MarketSymbol = {
  symbol: 'EURUSDm',
  displayName: 'EUR/USD',
  category: 'Forex',
  decimals: 5,
  pipSize: 0.0001,
  point: 0.00001,
  tickSize: 0.00001,
  contractSize: 100000,
  volumeMin: 0.01,
  volumeMax: 100,
  volumeStep: 0.01,
  spreadPips: 1.0,
  confluenceScore: 7,
  bias: 'Bullish',
  bid: 1.10000,
  ask: 1.10010,
  dayChange: 0,
  dayChangePct: 0,
  tradable: true,
  candles: [],
};

const XAUUSD_MKT: MarketSymbol = {
  symbol: 'XAUUSDm',
  displayName: 'Gold',
  category: 'Metals',
  decimals: 2,
  pipSize: 0.1,
  point: 0.01,
  tickSize: 0.01,
  contractSize: 100,
  volumeMin: 0.01,
  volumeMax: 50,
  volumeStep: 0.01,
  spreadPips: 2.0,
  confluenceScore: 7,
  bias: 'Bullish',
  bid: 2650.00,
  ask: 2650.20,
  dayChange: 0,
  dayChangePct: 0,
  tradable: true,
  candles: [],
};

function makeEnabledRecoveryConfig(
  overrides: Partial<AutomaticRecoveryConfig> = {}
): AutomaticRecoveryConfig {
  return {
    ...createDefaultAutomaticRecoveryConfig(),
    enabled: true,
    ...overrides,
  };
}

test('Scenario 1: Default configuration, bounds (2-10, default 5), Match Original lots, and Martingale OFF lock', () => {
  const defaults = createDefaultAutomaticRecoveryConfig();
  assert.equal(defaults.enabled, false);
  assert.equal(defaults.martingaleEnabled, false);
  assert.equal(defaults.tradesPerBatch, RECOVERY_DEFAULT_TRADES_PER_BATCH);
  assert.equal(defaults.tradesPerBatch, 5);
  assert.equal(RECOVERY_MIN_TRADES_PER_BATCH, 2);
  assert.equal(RECOVERY_MAX_TRADES_PER_BATCH, 10);
  assert.equal(defaults.lotSizingMode, 'MATCH_ORIGINAL');
  assert.equal(defaults.maxBatches, 3);
  assert.equal(defaults.basketProfitTarget, 5);
  assert.equal(defaults.enableMaxBasketLoss, true);
  assert.equal(defaults.maxBasketLoss, 100);

  // Rejects tradesPerBatch < 2 or > 10, maxBatches < 1, or martingaleEnabled: true
  const badLow = validateAutomaticRecoveryConfig({ ...defaults, tradesPerBatch: 1 });
  assert.equal(badLow.valid, false);
  assert.ok(badLow.errors.tradesPerBatch);

  const badHigh = validateAutomaticRecoveryConfig({ ...defaults, tradesPerBatch: 11 });
  assert.equal(badHigh.valid, false);
  assert.ok(badHigh.errors.tradesPerBatch);

  const badMartingale = validateAutomaticRecoveryConfig({ ...defaults, martingaleEnabled: true });
  assert.equal(badMartingale.valid, false);
  assert.ok(badMartingale.errors.martingaleEnabled);
  assert.equal(badMartingale.normalized.martingaleEnabled, false);

  const badTarget = validateAutomaticRecoveryConfig({ ...defaults, basketProfitTarget: 0 });
  assert.equal(badTarget.valid, false);
  assert.ok(badTarget.errors.basketProfitTarget);

  const badLoss = validateAutomaticRecoveryConfig({
    ...defaults,
    enableMaxBasketLoss: true,
    maxBasketLoss: -10,
  });
  assert.equal(badLoss.valid, false);
  assert.ok(badLoss.errors.maxBasketLoss);

  // Valid range 2..10 passes cleanly
  for (const n of [2, 5, 10]) {
    const okRes = validateAutomaticRecoveryConfig({ ...defaults, tradesPerBatch: n });
    assert.equal(okRes.valid, true);
    assert.equal(okRes.normalized.tradesPerBatch, n);
  }
});

test('Scenario 2: Loss trigger opens configured 5 opposite trades on same instrument with Match Original or Fixed Lots (no Martingale)', () => {
  const cfg = makeEnabledRecoveryConfig({
    lossTriggerMode: 'LOSS_AMOUNT',
    triggerLossAmount: 10,
    tradesPerBatch: 5,
    lotSizingMode: 'MATCH_ORIGINAL',
  });

  const origTrade: OpenTrade = {
    id: 7001,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.25,
    entryPrice: 1.10200,
    sl: 0,
    tp: 0,
    profit: -12.5,
    openedAt: '10:00:00',
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  // Below loss trigger (-5 > -10) -> monitoring only
  const notYetRes = evaluateRecoveryCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 1000,
    openTrades: [{ ...origTrade, profit: -5.0 }],
    markets: [EURUSD_MKT],
    baskets: [],
    hedgeBaskets: [],
    nowMs: Date.now(),
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  assert.equal(notYetRes.decisions.length, 1);
  assert.equal(notYetRes.decisions[0].action, 'MONITORING_NO_TRIGGER');

  // Reaches loss trigger (-12.5 <= -10) -> opens 5 SELL trades @ 0.25 lots each on EURUSDm
  const readyRes = evaluateRecoveryCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 1000,
    openTrades: [origTrade],
    markets: [EURUSD_MKT],
    baskets: [],
    hedgeBaskets: [],
    nowMs: Date.now(),
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  assert.equal(readyRes.decisions.length, 1);
  assert.equal(readyRes.decisions[0].action, 'READY_FOR_BATCH');
  assert.equal(readyRes.decisions[0].nextBatchNumber, 1);
  assert.equal(readyRes.decisions[0].tradesToOpen, 5);
  assert.equal(readyRes.decisions[0].oppositeSide, 'SELL');
  assert.equal(readyRes.decisions[0].lotsPerTrade, 0.25);

  // Fixed custom lot sizing overrides original lot size cleanly and still enforces flat sizing
  const fixedVol = calculateRecoveryLegVolume(
    0.25,
    { lotSizingMode: 'FIXED_LOTS', fixedRecoveryLots: 0.03, martingaleEnabled: false },
    EURUSD_MKT
  );
  assert.equal(fixedVol.ok, true);
  assert.equal(fixedVol.lots, 0.03);
});

test('Scenario 3: Multiple recovery batches maintain flat non-martingale lots and respect maxBatches limit', () => {
  const cfg = makeEnabledRecoveryConfig({
    lossTriggerMode: 'LOSS_AMOUNT',
    triggerLossAmount: 10,
    batchStepLossAmount: 10,
    tradesPerBatch: 3,
    maxBatches: 2,
    lotSizingMode: 'MATCH_ORIGINAL',
  });

  const nowMs = 1_700_000_050_000;
  const origTrade: OpenTrade = {
    id: 7002,
    symbol: 'XAUUSDm',
    type: 'SELL',
    lots: 0.15,
    entryPrice: 2648.00,
    sl: 0,
    tp: 0,
    profit: -24.0,
    openedAt: '10:00:00',
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  const batch1Legs: RecoveryLegRecord[] = [1, 2, 3].map((idx) => ({
    ticket: 8000 + idx,
    batchNumber: 1,
    legIndex: idx,
    symbol: 'XAUUSDm',
    side: 'BUY',
    requestedLots: 0.15,
    filledLots: 0.15,
    entryPrice: 2650.20,
    currentPrice: 2650.20,
    floatingProfit: 0.5,
    openedAt: '10:01:00',
    partialFill: false,
    comment: buildRecoveryOrderComment(7002, 1),
    isOpen: true,
  }));

  const batch1Basket: RecoveryBasket = {
    basketId: 'recovery-7002',
    dataSourceMode: 'LIVE_MT5',
    symbol: 'XAUUSDm',
    canonicalBase: 'XAUUSD',
    originalTicket: 7002,
    originalSide: 'SELL',
    originalLots: 0.15,
    originalEntryPrice: 2648.00,
    originalCurrentPrice: 2650.20,
    originalFloatingProfit: -24.0,
    originalOpenedAt: '10:00:00',
    originalComment: BOT_AUTO_COMMENT,
    originalOpen: true,
    batchesOpened: 1,
    legs: batch1Legs,
    status: 'RECOVERY_ACTIVE',
    statusDetail: 'Batch 1 active',
    rejectionReason: null,
    adverseMovePips: 22,
    combinedNetPnL: -22.5,
    lastBatchAtMs: nowMs - 10_000,
    lastBatchEntryCombinedPnL: -10.5,
    lastBatchAdversePips: 10,
    createdAt: new Date(nowMs - 20_000).toISOString(),
    updatedAt: new Date(nowMs - 10_000).toISOString(),
  };

  const batch1OpenLegs: OpenTrade[] = batch1Legs.map((l) => ({
    id: l.ticket,
    symbol: 'XAUUSDm',
    type: 'BUY',
    lots: 0.15,
    entryPrice: 2650.20,
    sl: 0,
    tp: 0,
    profit: 0.5,
    openedAt: '10:01:00',
    comment: l.comment,
    source: 'AUTO',
  }));

  // Drawdown worsened to -22.5 (step <= -10.5 - 10 = -20.5) -> Batch 2 triggers with SAME flat 0.15 lots
  const batch2Res = evaluateRecoveryCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 2000,
    openTrades: [origTrade, ...batch1OpenLegs],
    markets: [XAUUSD_MKT],
    baskets: [batch1Basket],
    hedgeBaskets: [],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });

  assert.equal(batch2Res.decisions.length, 1);
  assert.equal(batch2Res.decisions[0].action, 'READY_FOR_BATCH');
  assert.equal(batch2Res.decisions[0].nextBatchNumber, 2);
  assert.equal(batch2Res.decisions[0].tradesToOpen, 3);
  assert.equal(batch2Res.decisions[0].oppositeSide, 'BUY');
  assert.equal(batch2Res.decisions[0].lotsPerTrade, 0.15); // NO martingale multiplier!

  // Once batchesOpened === maxBatches (2), no Batch 3 is allowed
  const cappedRes = evaluateRecoveryCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 2000,
    openTrades: [origTrade, ...batch1OpenLegs],
    markets: [XAUUSD_MKT],
    baskets: [{ ...batch1Basket, batchesOpened: 2 }],
    hedgeBaskets: [],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  assert.equal(cappedRes.decisions.length, 1);
  assert.equal(cappedRes.decisions[0].action, 'MAX_BATCHES_REACHED');
});

test('Scenario 4: Combined net profit target ($1, $2, $5, $10) & max basket-loss limit immediately close ALL trades in basket', () => {
  const cfg5 = makeEnabledRecoveryConfig({
    basketProfitTarget: 5,
    enableMaxBasketLoss: true,
    maxBasketLoss: 100,
  });

  const origTrade: OpenTrade = {
    id: 7003,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10100,
    sl: 0,
    tp: 0,
    profit: -20.0, // losing original trade
    openedAt: '10:00:00',
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  // 5 opposite recovery trades total +$25.00 -> combined net P&L = -20 + 25 = +5.00 (>= $5 target)
  const recoveryTrades: OpenTrade[] = [1, 2, 3, 4, 5].map((i) => ({
    id: 9000 + i,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.10,
    entryPrice: 1.10000,
    sl: 0,
    tp: 0,
    profit: 5.0,
    openedAt: '10:01:00',
    comment: buildRecoveryOrderComment(7003, 1),
    source: 'AUTO',
  }));

  const [reconciled] = reconcileRecoveryBaskets({
    existingBaskets: [],
    openTrades: [origTrade, ...recoveryTrades],
    closedTrades: [],
    markets: [EURUSD_MKT],
    dataSourceMode: 'LIVE_MT5',
    config: cfg5,
  });

  assert.equal(reconciled.combinedNetPnL, 5.0);
  const targetExit = evaluateRecoveryExitDecision(reconciled, cfg5);
  assert.equal(targetExit.shouldExit, true);
  assert.equal(targetExit.closeCategory, 'Recovery Basket Target');
  // Must close ALL trades in the basket (original losing trade + all 5 profitable recovery legs = 6 tickets)
  assert.deepEqual(targetExit.orderedTicketsToClose, [7003, 9001, 9002, 9003, 9004, 9005]);

  // Verify adjustable targets ($1, $2, $10) behave accurately
  assert.equal(evaluateRecoveryExitDecision(reconciled, { ...cfg5, basketProfitTarget: 10 }).shouldExit, false);
  assert.equal(evaluateRecoveryExitDecision(reconciled, { ...cfg5, basketProfitTarget: 2 }).shouldExit, true);
  assert.equal(evaluateRecoveryExitDecision({ ...reconciled, combinedNetPnL: 1.0 }, { ...cfg5, basketProfitTarget: 1 }).shouldExit, true);

  // Max basket-loss limit hit (-105 <= -100) triggers closure of ALL basket positions
  const maxLossExit = evaluateRecoveryExitDecision(
    { ...reconciled, combinedNetPnL: -105.0 },
    cfg5
  );
  assert.equal(maxLossExit.shouldExit, true);
  assert.equal(maxLossExit.closeCategory, 'Recovery Max Loss Limit');
  assert.deepEqual(maxLossExit.orderedTicketsToClose, [7003, 9001, 9002, 9003, 9004, 9005]);
});

test('Scenario 5: Strict separation from Immediate Hedge Management & Netting account safety check', () => {
  const recComment = buildRecoveryOrderComment(7010, 2);
  assert.equal(recComment, 'MT5-REC-7010-B2');
  assert.equal(isRecoveryOrderComment(recComment), true);
  assert.deepEqual(parseRecoveryOrderComment(recComment), { originalTicket: 7010, batchNumber: 2 });

  const origTrade: OpenTrade = {
    id: 7010,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10200,
    sl: 0,
    tp: 0,
    profit: -15,
    openedAt: '10:00:00',
    openTimestampMs: Date.now() - 20_000,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  const hedgeLegTrade: OpenTrade = {
    id: 7011,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.05,
    entryPrice: 1.10050,
    sl: 0,
    tp: 0,
    profit: 2,
    openedAt: '10:00:06',
    comment: buildHedgeOrderComment(7010),
    source: 'AUTO',
  };

  const activeHedgeBasket: HedgeBasket = {
    basketId: 'basket-7010',
    dataSourceMode: 'LIVE_MT5',
    symbol: 'EURUSDm',
    canonicalBase: 'EURUSD',
    originalTicket: 7010,
    originalSide: 'BUY',
    originalLots: 0.10,
    originalEntryPrice: 1.10200,
    originalCurrentPrice: 1.10000,
    originalFloatingProfit: -15,
    originalOpenedAt: '10:00:00',
    originalComment: BOT_AUTO_COMMENT,
    originalOpen: true,
    hedges: [
      {
        ticket: 7011,
        symbol: 'EURUSDm',
        side: 'SELL',
        requestedLots: 0.05,
        filledLots: 0.05,
        entryPrice: 1.10050,
        currentPrice: 1.10000,
        floatingProfit: 2,
        openedAt: '10:00:06',
        partialFill: false,
        comment: buildHedgeOrderComment(7010),
        isOpen: true,
      },
    ],
    status: 'BASKET_ACTIVE',
    statusDetail: 'Active hedge',
    rejectionReason: null,
    retryCount: 0,
    adverseMovePips: 20,
    triggerPips: 8,
    currentHedgeRatio: 0.5,
    combinedNetPnL: -13,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Automatic Recovery excludes both hedge legs AND original trades already claimed by Immediate Hedge
  assert.equal(isEligibleRecoveryOriginalTrade(hedgeLegTrade, [], [activeHedgeBasket], false), false);
  assert.equal(isEligibleRecoveryOriginalTrade(origTrade, [], [activeHedgeBasket], false), false);

  // Immediate Hedge excludes recovery legs AND original trades actively managed by Recovery Baskets
  const recLegTrade: OpenTrade = {
    id: 7021,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.10,
    entryPrice: 1.10050,
    sl: 0,
    tp: 0,
    profit: 1,
    openedAt: '10:00:06',
    comment: recComment,
    source: 'AUTO',
  };
  assert.equal(isEligibleBotOriginalTrade(recLegTrade, []), false);

  const hedgeEvalWithRecoveryExclusion = evaluateImmediateHedgeCandidates({
    config: { ...createDefaultImmediateHedgeConfig(), enabled: true },
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 1000,
    openTrades: [origTrade, recLegTrade],
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs: Date.now(),
    inFlightOriginals: new Set(),
    activeRecoveryOriginals: new Set([7010]),
    emergencyStopped: false,
  });
  assert.equal(hedgeEvalWithRecoveryExclusion.decisions.length, 0);

  // Netting account blocks Automatic Recovery cleanly
  const nettingEval = evaluateRecoveryCandidates({
    config: makeEnabledRecoveryConfig(),
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'NETTING',
    tradeAllowed: true,
    freeMargin: 1000,
    openTrades: [origTrade],
    markets: [EURUSD_MKT],
    baskets: [],
    hedgeBaskets: [],
    nowMs: Date.now(),
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  assert.equal(nettingEval.decisions.length, 0);
  assert.ok(nettingEval.accountBlockedReason?.includes('NETTING'));
});

test('Scenario 6: Automatic Recovery config and recovery baskets persist cleanly over HTTP across server restarts', async () => {
  const cfg = makeEnabledRecoveryConfig({
    tradesPerBatch: 7,
    lotSizingMode: 'FIXED_LOTS',
    fixedRecoveryLots: 0.04,
    maxBatches: 4,
    basketProfitTarget: 12.5,
    maxBasketLoss: 80,
  });

  const persistedBasket: RecoveryBasket = {
    basketId: 'recovery-9100',
    dataSourceMode: 'LIVE_MT5',
    symbol: 'EURUSDm',
    canonicalBase: 'EURUSD',
    originalTicket: 9100,
    originalSide: 'BUY',
    originalLots: 0.10,
    originalEntryPrice: 1.10200,
    originalCurrentPrice: 1.10050,
    originalFloatingProfit: -15.0,
    originalOpenedAt: '10:00:00',
    originalComment: BOT_AUTO_COMMENT,
    originalOpen: true,
    batchesOpened: 1,
    legs: [
      {
        ticket: 9101,
        batchNumber: 1,
        legIndex: 1,
        symbol: 'EURUSDm',
        side: 'SELL',
        requestedLots: 0.04,
        filledLots: 0.04,
        entryPrice: 1.10050,
        currentPrice: 1.10040,
        floatingProfit: 0.4,
        openedAt: '10:01:00',
        partialFill: false,
        comment: buildRecoveryOrderComment(9100, 1),
        isOpen: true,
      },
    ],
    status: 'RECOVERY_ACTIVE',
    statusDetail: 'Batch 1/4 active',
    rejectionReason: null,
    adverseMovePips: 15,
    combinedNetPnL: -14.6,
    createdAt: '2026-12-12T10:00:00.000Z',
    updatedAt: '2026-12-12T10:01:00.000Z',
  };

  const workDir = makeTempDir('exness-recovery-persist-');
  const localAppData = path.join(workDir, 'LocalAppData');
  const appDir = path.join(workDir, 'app');
  const tempDataDir = path.join(localAppData, 'ExnessMT5Trader');
  fs.mkdirSync(tempDataDir, { recursive: true });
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

  const port1 = await getFreePort();
  const proc1 = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT: String(port1),
      DESKTOP_HOST: '127.0.0.1',
      APP_DIR: appDir,
      LOCALAPPDATA: localAppData,
      EXNESS_DATA_DIR: tempDataDir,
    },
    stdio: 'pipe',
  });

  try {
    await waitForServer(`http://127.0.0.1:${port1}/health`);

    const putSettingsRes = await fetch(`http://127.0.0.1:${port1}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ automaticRecovery: cfg }),
    });
    assert.equal(putSettingsRes.status, 200);

    const putBasketsRes = await fetch(`http://127.0.0.1:${port1}/api/recovery-baskets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baskets: [persistedBasket] }),
    });
    assert.equal(putBasketsRes.status, 200);
  } finally {
    proc1.kill();
    await new Promise((r) => setTimeout(r, 300));
  }

  const port2 = await getFreePort();
  const proc2 = spawn(process.execPath, [serverPath], {
    env: {
      ...process.env,
      PORT: String(port2),
      DESKTOP_HOST: '127.0.0.1',
      APP_DIR: appDir,
      LOCALAPPDATA: localAppData,
      EXNESS_DATA_DIR: tempDataDir,
    },
    stdio: 'pipe',
  });

  try {
    await waitForServer(`http://127.0.0.1:${port2}/health`);
    const reloadedSettings = (await (
      await fetch(`http://127.0.0.1:${port2}/api/settings`)
    ).json()) as { data?: { automaticRecovery?: AutomaticRecoveryConfig } };
    assert.equal(reloadedSettings.data?.automaticRecovery?.enabled, true);
    assert.equal(reloadedSettings.data?.automaticRecovery?.martingaleEnabled, false);
    assert.equal(reloadedSettings.data?.automaticRecovery?.tradesPerBatch, 7);
    assert.equal(reloadedSettings.data?.automaticRecovery?.lotSizingMode, 'FIXED_LOTS');
    assert.equal(reloadedSettings.data?.automaticRecovery?.fixedRecoveryLots, 0.04);
    assert.equal(reloadedSettings.data?.automaticRecovery?.maxBatches, 4);
    assert.equal(reloadedSettings.data?.automaticRecovery?.basketProfitTarget, 12.5);
    assert.equal(reloadedSettings.data?.automaticRecovery?.maxBasketLoss, 80);

    const reloadedBaskets = (await (
      await fetch(`http://127.0.0.1:${port2}/api/recovery-baskets`)
    ).json()) as { baskets?: RecoveryBasket[] };
    assert.equal(reloadedBaskets.baskets?.length, 1);
    assert.equal(reloadedBaskets.baskets?.[0].originalTicket, 9100);
    assert.equal(reloadedBaskets.baskets?.[0].legs[0].ticket, 9101);
  } finally {
    proc2.kill();
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('Scenario 7 (Regression): Enforces BUY->SELL and SELL->BUY on EURUSDm & XAUUSDm for loss & pip triggers, repairs stale side, and excludes unrelated EA/manual trades', () => {
  const triggerConfigs: AutomaticRecoveryConfig[] = [
    makeEnabledRecoveryConfig({
      lossTriggerMode: 'LOSS_AMOUNT',
      triggerLossAmount: 10,
      tradesPerBatch: 5,
    }),
    makeEnabledRecoveryConfig({
      lossTriggerMode: 'ADVERSE_PIPS',
      triggerAdversePips: 12,
      tradesPerBatch: 5,
    }),
  ];

  const cases: Array<{
    id: number;
    market: MarketSymbol;
    origSide: 'BUY' | 'SELL';
    expectedRecovery: 'BUY' | 'SELL';
    entryPrice: number;
  }> = [
    { id: 9201, market: EURUSD_MKT, origSide: 'BUY', expectedRecovery: 'SELL', entryPrice: 1.1015 },
    { id: 9202, market: EURUSD_MKT, origSide: 'SELL', expectedRecovery: 'BUY', entryPrice: 1.0985 },
    { id: 9203, market: XAUUSD_MKT, origSide: 'BUY', expectedRecovery: 'SELL', entryPrice: 2652.0 },
    { id: 9204, market: XAUUSD_MKT, origSide: 'SELL', expectedRecovery: 'BUY', entryPrice: 2648.0 },
  ];

  const nowMs = 1_760_000_300_000;
  for (const cfg of triggerConfigs) {
    for (const c of cases) {
      const origTrade: OpenTrade = {
        id: c.id,
        symbol: c.market.symbol,
        type: c.origSide,
        lots: 0.2,
        entryPrice: c.entryPrice,
        sl: 0,
        tp: 0,
        profit: -15.0,
        openedAt: '10:00:00',
        comment: BOT_AUTO_COMMENT,
        source: 'AUTO',
      };

      const staleBasket: RecoveryBasket = {
        basketId: `recovery-${c.id}`,
        dataSourceMode: 'LIVE_MT5',
        symbol: c.market.symbol,
        canonicalBase: c.market.symbol.replace('m', ''),
        originalTicket: c.id,
        originalSide: c.expectedRecovery, // deliberately corrupted!
        originalLots: 0.2,
        originalEntryPrice: c.entryPrice,
        originalCurrentPrice: c.entryPrice,
        originalFloatingProfit: -15.0,
        originalOpenedAt: '10:00:00',
        originalComment: BOT_AUTO_COMMENT,
        originalOpen: true,
        batchesOpened: 0,
        legs: [],
        status: 'MONITORING_ORIGINAL',
        statusDetail: 'Monitoring',
        rejectionReason: null,
        adverseMovePips: 0,
        combinedNetPnL: -15.0,
        createdAt: new Date(nowMs - 10_000).toISOString(),
        updatedAt: new Date(nowMs - 5_000).toISOString(),
      };

      const [reconciled] = reconcileRecoveryBaskets({
        existingBaskets: [staleBasket],
        openTrades: [origTrade],
        closedTrades: [],
        markets: [c.market],
        dataSourceMode: 'LIVE_MT5',
        config: cfg,
      });
      assert.equal(reconciled.originalSide, c.origSide);

      const res = evaluateRecoveryCandidates({
        config: cfg,
        dataSourceMode: 'LIVE_MT5',
        marginMode: 'HEDGING',
        tradeAllowed: true,
        freeMargin: 1000,
        openTrades: [origTrade],
        markets: [c.market],
        baskets: [staleBasket],
        hedgeBaskets: [],
        nowMs,
        inFlightOriginals: new Set(),
        emergencyStopped: false,
      });

      assert.equal(res.decisions.length, 1);
      assert.equal(res.decisions[0].action, 'READY_FOR_BATCH');
      assert.equal(res.decisions[0].tradesToOpen, 5);
      assert.equal(res.decisions[0].oppositeSide, c.expectedRecovery);
      assert.notEqual(res.decisions[0].oppositeSide, c.origSide);
      assert.equal(res.decisions[0].basket.originalSide, c.origSide);
    }
  }

  // Ticket/basket/comment/persisted-record identification (no Magic Numbers)
  const persistedRecords: PersistedBotTradeRecord[] = [
    {
      ticket: 9401,
      symbol: 'XAUUSDm',
      side: 'SELL',
      role: 'AUTO',
      comment: BOT_AUTO_COMMENT,
      openedAt: '2026-12-14T10:00:00Z',
    },
    {
      ticket: 9402,
      symbol: 'XAUUSDm',
      side: 'BUY',
      role: 'RECOVERY',
      originalTicket: 9401,
      basketId: 'recovery-9401',
      comment: buildRecoveryOrderComment(9401, 1),
      openedAt: '2026-12-14T10:02:00Z',
    },
  ];
  const knownSets = collectKnownBotTicketSets({ persistedRecords });

  const trackedOriginalNoComment: OpenTrade = {
    id: 9401,
    symbol: 'XAUUSDm',
    type: 'SELL',
    lots: 0.2,
    entryPrice: 2648.0,
    sl: 0,
    tp: 0,
    profit: -25.0,
    openedAt: '10:00:00',
    comment: '',
    source: 'MANUAL', // e.g., broker cleared comment on restart
  };
  const trackedRecoveryLegNoComment: OpenTrade = {
    id: 9402,
    symbol: 'XAUUSDm',
    type: 'BUY',
    lots: 0.2,
    entryPrice: 2650.2,
    sl: 0,
    tp: 0,
    profit: 8.0,
    openedAt: '10:02:00',
    comment: '',
    source: 'AUTO',
  };
  assert.equal(
    isEligibleRecoveryOriginalTrade(
      trackedOriginalNoComment,
      [],
      [],
      false,
      knownSets.autoOriginalTickets
    ),
    true
  );
  const reconciledFromRecords = reconcileRecoveryBaskets({
    existingBaskets: [],
    openTrades: [trackedOriginalNoComment, trackedRecoveryLegNoComment],
    closedTrades: [],
    markets: [XAUUSD_MKT],
    dataSourceMode: 'LIVE_MT5',
    config: triggerConfigs[0],
    persistedBotRecords: persistedRecords,
  });
  assert.equal(reconciledFromRecords.length, 1);
  assert.equal(reconciledFromRecords[0].basketId, 'recovery-9401');
  assert.equal(reconciledFromRecords[0].originalTicket, 9401);
  assert.equal(reconciledFromRecords[0].originalSide, 'SELL');
  assert.equal(reconciledFromRecords[0].legs.length, 1);
  assert.equal(reconciledFromRecords[0].legs[0].ticket, 9402);
  assert.equal(reconciledFromRecords[0].legs[0].side, 'BUY');

  // Unrelated EA trades (comment) & opted-out manual trades must never be managed
  const manualMt5Trade: OpenTrade = {
    id: 9501,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 1.102,
    sl: 0,
    tp: 0,
    profit: -20,
    openedAt: '10:00:00',
    comment: '',
    source: 'MANUAL',
  };
  const manualAppTrade: OpenTrade = {
    id: 9502,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.1,
    entryPrice: 1.098,
    sl: 0,
    tp: 0,
    profit: -20,
    openedAt: '10:00:00',
    comment: BOT_MANUAL_COMMENT,
    source: 'MANUAL',
  };
  const externalEaManualTagged: OpenTrade = {
    id: 9503,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 1.102,
    sl: 0,
    tp: 0,
    profit: -20,
    openedAt: '10:00:00',
    comment: 'ThirdPartyEA-Scalper',
    source: 'MANUAL',
  };
  const externalEaNamed: OpenTrade = {
    id: 9504,
    symbol: 'XAUUSDm',
    type: 'SELL',
    lots: 0.1,
    entryPrice: 2640,
    sl: 0,
    tp: 0,
    profit: -25,
    openedAt: '10:00:00',
    comment: 'GridMasterEA-v4',
    source: 'AUTO',
  };

  assert.equal(isEligibleRecoveryOriginalTrade(manualMt5Trade, [], [], false, knownSets.autoOriginalTickets), false);
  assert.equal(isEligibleRecoveryOriginalTrade(manualAppTrade, [], [], false, knownSets.autoOriginalTickets), false);
  assert.equal(isEligibleRecoveryOriginalTrade(manualMt5Trade, [], [], true, knownSets.autoOriginalTickets), true);
  assert.equal(isEligibleRecoveryOriginalTrade(manualAppTrade, [], [], true, knownSets.autoOriginalTickets), true);
  assert.equal(isEligibleRecoveryOriginalTrade(externalEaManualTagged, [], [], true, knownSets.autoOriginalTickets), false);
  assert.equal(isEligibleRecoveryOriginalTrade(externalEaNamed, [], [], true, knownSets.autoOriginalTickets), false);
});

