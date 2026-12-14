import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BOT_AUTO_COMMENT,
  BOT_MANUAL_COMMENT,
  buildHedgeOrderComment,
  calculateAdverseMovePips,
  calculatePermittedHedgeVolume,
  createDefaultImmediateHedgeConfig,
  evaluateBasketExitDecision,
  evaluateImmediateHedgeCandidates,
  formatHedgeStatusLabel,
  isEligibleBotOriginalTrade,
  isHedgeOrderComment,
  parseOriginalTicketFromHedgeComment,
  reconcileHedgeBaskets,
  validateImmediateHedgeConfig,
} from '../src/services/immediateHedgeManager';
import {
  collectKnownBotTicketSets,
  PersistedBotTradeRecord,
} from '../src/services/botTradeRegistry';
import {
  ClosedTrade,
  HedgeBasket,
  ImmediateHedgeConfig,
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

const BTCUSD_MKT: MarketSymbol = {
  symbol: 'BTCUSDm',
  displayName: 'Bitcoin',
  category: 'Crypto',
  decimals: 2,
  pipSize: 1.0,
  point: 0.01,
  tickSize: 0.01,
  contractSize: 1,
  volumeMin: 0.001,
  volumeMax: 20,
  volumeStep: 0.001,
  spreadPips: 15,
  confluenceScore: 7,
  bias: 'Bullish',
  bid: 98000.00,
  ask: 98015.00,
  dayChange: 0,
  dayChangePct: 0,
  tradable: true,
  candles: [],
};

const ETHUSD_MKT: MarketSymbol = {
  symbol: 'ETHUSDm',
  displayName: 'Ethereum',
  category: 'Crypto',
  decimals: 2,
  pipSize: 1.0,
  point: 0.01,
  tickSize: 0.01,
  contractSize: 1,
  volumeMin: 0.01,
  volumeMax: 100,
  volumeStep: 0.01,
  spreadPips: 2.5,
  confluenceScore: 7,
  bias: 'Bullish',
  bid: 3400.00,
  ask: 3402.50,
  dayChange: 0,
  dayChangePct: 0,
  tradable: true,
  candles: [],
};

function makeEnabledConfig(overrides: Partial<ImmediateHedgeConfig> = {}): ImmediateHedgeConfig {
  const base = createDefaultImmediateHedgeConfig();
  return {
    ...base,
    enabled: true,
    ...overrides,
    adverseTriggerPipsByBase: {
      ...base.adverseTriggerPipsByBase,
      ...(overrides.adverseTriggerPipsByBase ?? {}),
    },
  };
}

test('Scenario 1: BUY adverse move triggers opposite SELL hedge immediately after observation period', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 5, hedgeRatio: 0.5 });
  const nowMs = 1_760_000_006_000;
  const openSec = Math.floor((nowMs - 6_000) / 1000);

  const buyTrade: OpenTrade = {
    id: 1001,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.20,
    entryPrice: 1.10100, // current bid 1.10000 -> -10.0 pips adverse (> 8.0 default)
    sl: 1.09500,
    tp: 1.11000,
    profit: -20.0,
    openedAt: '10:00:00',
    openTimeSec: openSec,
    openTimestampMs: nowMs - 6_000,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  const res = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [buyTrade],
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs,
    brokerServerTimeSec: Math.floor(nowMs / 1000),
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });

  assert.equal(res.accountBlockedReason, null);
  assert.equal(res.decisions.length, 1);
  assert.equal(res.decisions[0].action, 'READY_TO_HEDGE');
  assert.equal(res.decisions[0].oppositeSide, 'SELL');
  assert.equal(res.decisions[0].hedgeLots, 0.10);
  assert.equal(res.decisions[0].adversePips, 10.0);
  assert.equal(res.decisions[0].status, 'ADVERSE_DETECTED');
});

test('Scenario 2: SELL adverse move triggers opposite BUY hedge based on live ask price', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 5, hedgeRatio: 0.75 });
  const nowMs = 1_760_000_010_000;

  const sellTrade: OpenTrade = {
    id: 1002,
    symbol: 'XAUUSDm',
    type: 'SELL',
    lots: 0.20,
    entryPrice: 2648.50, // live ask 2650.20 -> 1.70 = 17.0 pips adverse (>= 15 pips trigger)
    sl: 2660.00,
    tp: 2635.00,
    profit: -34.0,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 7_500,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  const res = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 400,
    openTrades: [sellTrade],
    markets: [XAUUSD_MKT],
    baskets: [],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });

  assert.equal(res.decisions.length, 1);
  assert.equal(res.decisions[0].action, 'READY_TO_HEDGE');
  assert.equal(res.decisions[0].oppositeSide, 'BUY');
  assert.equal(res.decisions[0].hedgeLots, 0.15);
  assert.equal(res.decisions[0].adversePips, 17);
});

test('Scenario 3: Favourable price move opens NO hedge', () => {
  const cfg = makeEnabledConfig();
  const nowMs = 1_760_000_020_000;

  const profitableBuy: OpenTrade = {
    id: 1003,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.09850, // bid is 1.10000 (+15 pips profit)
    sl: 1.09500,
    tp: 1.10500,
    profit: 15.0,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 20_000,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  const res = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [profitableBuy],
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });

  assert.equal(res.decisions[0].action, 'MONITORING_NO_TRIGGER');
  assert.ok(res.decisions[0].adversePips < 0);
  assert.equal(res.decisions[0].status, 'MONITORING_ORIGINAL');
});

test('Scenario 4: Respects 5-10s observation period (no premature hedge before delay, triggers right after)', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 8 });
  const baseMs = 1_760_000_000_000;

  const trade: OpenTrade = {
    id: 1004,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10150, // already -15 pips adverse!
    sl: 1.09500,
    tp: 1.10800,
    profit: -15.0,
    openedAt: '10:00:00',
    openTimeSec: Math.floor(baseMs / 1000),
    openTimestampMs: baseMs,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  // At 6.0s (< 8s observation): strictly hold off
  const early = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [trade],
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs: baseMs + 6_000,
    brokerServerTimeSec: Math.floor((baseMs + 6_000) / 1000),
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  assert.equal(early.decisions[0].action, 'MONITORING_OBSERVATION');
  assert.equal(early.decisions[0].status, 'MONITORING_ORIGINAL');

  // At 8.2s (>= 8s observation): immediately triggers hedge without candle close
  const ready = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [trade],
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs: baseMs + 8_200,
    brokerServerTimeSec: Math.floor((baseMs + 8_200) / 1000),
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  assert.equal(ready.decisions[0].action, 'READY_TO_HEDGE');
  assert.equal(ready.decisions[0].oppositeSide, 'SELL');
});

test('Scenario 5: High spread exceeding maxSpreadPoints blocks hedge with Hedge rejected status', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 5, maxSpreadPoints: 20 });
  const nowMs = 1_760_000_030_000;
  const wideSpreadEurUsd: MarketSymbol = {
    ...EURUSD_MKT,
    bid: 1.10000,
    ask: 1.10065, // 65 points > 20 maxSpreadPoints
  };
  const buyTrade: OpenTrade = {
    id: 1005,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10120,
    sl: 1.09500,
    tp: 1.10500,
    profit: -12.0,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 8_000,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  const res = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [buyTrade],
    markets: [wideSpreadEurUsd],
    baskets: [],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });

  assert.equal(res.decisions[0].action, 'BLOCKED');
  assert.equal(res.decisions[0].status, 'HEDGE_REJECTED');
  assert.match(res.decisions[0].reason, /spread/i);
});

test('Scenario 6: Insufficient free margin blocks hedge safely', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 5, minFreeMargin: 100 });
  const nowMs = 1_760_000_040_000;
  const buyTrade: OpenTrade = {
    id: 1006,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10150,
    sl: 1.09500,
    tp: 1.10500,
    profit: -15.0,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 8_000,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  const res = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 42.5,
    openTrades: [buyTrade],
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });

  assert.equal(res.decisions[0].action, 'BLOCKED');
  assert.equal(res.decisions[0].status, 'HEDGE_REJECTED');
  assert.match(res.decisions[0].reason, /insufficient free margin/i);
});

test('Scenario 7: Duplicate hedge prevention (in-flight lock & maxHedgesPerPosition)', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 5, maxHedgesPerPosition: 1 });
  const nowMs = 1_760_000_050_000;
  const origTrade: OpenTrade = {
    id: 1007,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.20,
    entryPrice: 1.10150,
    sl: 0,
    tp: 0,
    profit: -30.0,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 10_000,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  // A: In-flight lock blocks duplicate submission
  const inFlightRes = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [origTrade],
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs,
    inFlightOriginals: new Set([1007]),
    emergencyStopped: false,
  });
  assert.equal(inFlightRes.decisions[0].action, 'BLOCKED');
  assert.equal(inFlightRes.decisions[0].status, 'HEDGE_SUBMITTED');

  // B: Existing open hedge leg prevents opening a 2nd hedge
  const hedgeLeg: OpenTrade = {
    id: 2007,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.10,
    entryPrice: 1.10000,
    sl: 0,
    tp: 0,
    profit: 5.0,
    openedAt: '10:00:08',
    openTimestampMs: nowMs - 2_000,
    comment: buildHedgeOrderComment(1007),
    source: 'AUTO',
  };
  const reconciled = reconcileHedgeBaskets({
    existingBaskets: [],
    openTrades: [origTrade, hedgeLeg],
    closedTrades: [],
    markets: [EURUSD_MKT],
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
  });
  const alreadyRes = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [origTrade, hedgeLeg],
    markets: [EURUSD_MKT],
    baskets: reconciled,
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  // Only the original trade generates a candidate decision, and it is ALREADY_HEDGED
  assert.equal(alreadyRes.decisions.length, 1);
  assert.equal(alreadyRes.decisions[0].action, 'ALREADY_HEDGED');
  assert.equal(alreadyRes.decisions[0].status, 'BASKET_ACTIVE');
});

test('Scenario 8: Partial fill records exact filled volume, ratio, combined P&L, and basket exit', () => {
  const cfg = makeEnabledConfig({
    basketNetProfitTarget: 4.0,
    basketExitPolicy: 'CLOSE_ORIGINAL_FIRST',
  });
  const nowIso = '2026-12-12T10:00:00.000Z';

  const origTrade: OpenTrade = {
    id: 1008,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 1.00,
    entryPrice: 1.10100,
    sl: 0,
    tp: 0,
    profit: -25.0,
    openedAt: '10:00:00',
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };
  // Broker partially filled 0.30 lots of requested 0.50 lots
  const partialHedgeTrade: OpenTrade = {
    id: 2008,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.30,
    entryPrice: 1.09980,
    sl: 0,
    tp: 0,
    profit: 30.0, // combined net = -25 + 30 = +5.0 (>= 4.0 target!)
    openedAt: '10:00:06',
    comment: buildHedgeOrderComment(1008),
    source: 'AUTO',
  };

  const initialBasket: HedgeBasket = {
    basketId: 'basket-1008',
    dataSourceMode: 'LIVE_MT5',
    symbol: 'EURUSDm',
    canonicalBase: 'EURUSD',
    originalTicket: 1008,
    originalSide: 'BUY',
    originalLots: 1.00,
    originalEntryPrice: 1.10100,
    originalCurrentPrice: 1.09980,
    originalFloatingProfit: -25.0,
    originalOpenedAt: '10:00:00',
    originalComment: BOT_AUTO_COMMENT,
    originalOpen: true,
    hedges: [
      {
        ticket: 2008,
        symbol: 'EURUSDm',
        side: 'SELL',
        requestedLots: 0.50,
        filledLots: 0.30,
        entryPrice: 1.09980,
        currentPrice: 1.09980,
        floatingProfit: 0,
        openedAt: '10:00:06',
        partialFill: true,
        comment: buildHedgeOrderComment(1008),
        isOpen: true,
      },
    ],
    status: 'HEDGE_CONFIRMED',
    statusDetail: 'Partial fill 0.30/0.50',
    rejectionReason: null,
    retryCount: 0,
    adverseMovePips: 12,
    triggerPips: 8,
    currentHedgeRatio: 0.3,
    combinedNetPnL: -25,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const [reconciled] = reconcileHedgeBaskets({
    existingBaskets: [initialBasket],
    openTrades: [origTrade, partialHedgeTrade],
    closedTrades: [],
    markets: [EURUSD_MKT],
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    nowIso,
  });

  assert.equal(reconciled.hedges[0].partialFill, true);
  assert.equal(reconciled.hedges[0].requestedLots, 0.50);
  assert.equal(reconciled.hedges[0].filledLots, 0.30);
  assert.equal(reconciled.currentHedgeRatio, 0.30);
  assert.equal(reconciled.combinedNetPnL, 5.0);
  assert.equal(reconciled.status, 'BASKET_ACTIVE');

  const exitDecision = evaluateBasketExitDecision(reconciled, cfg);
  assert.equal(exitDecision.shouldExit, true);
  assert.equal(exitDecision.closeCategory, 'Hedge Basket Target');
  assert.deepEqual(exitDecision.orderedTicketsToClose, [1008, 2008]);

  // Also test CLOSE_HEDGE_FIRST and max basket loss protection
  const hedgeFirstExit = evaluateBasketExitDecision(
    { ...reconciled, combinedNetPnL: -60 },
    makeEnabledConfig({
      basketExitPolicy: 'CLOSE_HEDGE_FIRST',
      enableMaxBasketLoss: true,
      maxBasketLoss: 50,
    })
  );
  assert.equal(hedgeFirstExit.shouldExit, true);
  assert.equal(hedgeFirstExit.closeCategory, 'Hedge Basket Protection');
  assert.deepEqual(hedgeFirstExit.orderedTicketsToClose, [2008, 1008]);
});

test('Scenario 9: Rejected hedge order retry limit exhaustion prevents infinite retries', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 5, retryLimit: 2 });
  const nowMs = 1_760_000_060_000;
  const origTrade: OpenTrade = {
    id: 1009,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10150,
    sl: 0,
    tp: 0,
    profit: -15.0,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 10_000,
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };

  const exhaustedBasket: HedgeBasket = {
    basketId: 'basket-1009',
    dataSourceMode: 'LIVE_MT5',
    symbol: 'EURUSDm',
    canonicalBase: 'EURUSD',
    originalTicket: 1009,
    originalSide: 'BUY',
    originalLots: 0.10,
    originalEntryPrice: 1.10150,
    originalCurrentPrice: 1.10000,
    originalFloatingProfit: -15.0,
    originalOpenedAt: '10:00:00',
    originalComment: BOT_AUTO_COMMENT,
    originalOpen: true,
    hedges: [],
    status: 'HEDGE_REJECTED',
    statusDetail: '10018 Market closed',
    rejectionReason: '10018 Market closed',
    retryCount: 3, // > retryLimit (2)
    adverseMovePips: 15,
    triggerPips: 8,
    currentHedgeRatio: 0,
    combinedNetPnL: -15,
    createdAt: '2026-12-12T10:00:00Z',
    updatedAt: '2026-12-12T10:00:10Z',
  };

  const res = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [origTrade],
    markets: [EURUSD_MKT],
    baskets: [exhaustedBasket],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });

  assert.equal(res.decisions[0].action, 'BLOCKED');
  assert.equal(res.decisions[0].status, 'HEDGE_REJECTED');
  assert.equal(res.decisions[0].reason, '10018 Market closed');
});

test('Scenario 10: Original position closes before hedge execution -> reconciliation marks basket closed, never opens orphan', () => {
  const cfg = makeEnabledConfig();
  const nowMs = 1_760_000_070_000;

  const evalWhenAlreadyClosed = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'HEDGING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [], // Original position #1010 already closed
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  assert.equal(evalWhenAlreadyClosed.decisions.length, 0);

  // If a pending Monitoring/Submitted basket existed and original closed cleanly:
  const pendingBasket: HedgeBasket = {
    basketId: 'basket-1010',
    dataSourceMode: 'LIVE_MT5',
    symbol: 'EURUSDm',
    canonicalBase: 'EURUSD',
    originalTicket: 1010,
    originalSide: 'BUY',
    originalLots: 0.10,
    originalEntryPrice: 1.10100,
    originalCurrentPrice: 1.10000,
    originalFloatingProfit: -10.0,
    originalOpenedAt: '10:00:00',
    originalComment: BOT_AUTO_COMMENT,
    originalOpen: true,
    hedges: [],
    status: 'ADVERSE_DETECTED',
    statusDetail: 'Preparing hedge',
    rejectionReason: null,
    retryCount: 0,
    adverseMovePips: 10,
    triggerPips: 8,
    currentHedgeRatio: 0,
    combinedNetPnL: -10,
    createdAt: '2026-12-12T10:00:00Z',
    updatedAt: '2026-12-12T10:00:05Z',
  };

  const closedOrig: ClosedTrade = {
    id: 1010,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10100,
    closePrice: 1.10000,
    sl: 1.10000,
    tp: 1.10500,
    profit: -10.0,
    openedAt: '10:00:00',
    closedAt: '10:00:05',
    closeReason: 'Stop Loss',
    source: 'AUTO',
  };

  const [reconciled] = reconcileHedgeBaskets({
    existingBaskets: [pendingBasket],
    openTrades: [],
    closedTrades: [closedOrig],
    markets: [EURUSD_MKT],
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
  });
  assert.equal(reconciled.originalOpen, false);
  assert.equal(reconciled.status, 'BASKET_CLOSED');
});

test('Scenario 11: Netting vs Hedging guard, non-martingale cap, manual/external EA exclusion, & Forex/Gold/BTC/ETH specs', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 5 });
  const nowMs = 1_760_000_080_000;

  // A: Netting & Exchange accounts cleanly block immediate hedging
  const nettingRes = evaluateImmediateHedgeCandidates({
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    marginMode: 'NETTING',
    tradeAllowed: true,
    freeMargin: 500,
    openTrades: [],
    markets: [EURUSD_MKT],
    baskets: [],
    nowMs,
    inFlightOriginals: new Set(),
    emergencyStopped: false,
  });
  assert.ok(nettingRes.accountBlockedReason);
  assert.match(nettingRes.accountBlockedReason, /NETTING/);

  // B: Manual and third-party EA trades are strictly excluded
  const manualTrade: OpenTrade = {
    id: 3001,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10500,
    sl: 0,
    tp: 0,
    profit: -50,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 30_000,
    comment: BOT_MANUAL_COMMENT,
    source: 'MANUAL',
  };
  const externalEaTrade: OpenTrade = {
    id: 3002,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 1.10500,
    sl: 0,
    tp: 0,
    profit: -50,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 30_000,
    comment: 'SomeOtherEA-v2',
    source: 'AUTO',
  };
  assert.equal(isEligibleBotOriginalTrade(manualTrade, []), false);
  assert.equal(isEligibleBotOriginalTrade(externalEaTrade, []), false);

  // C: Non-martingale ratio cap rejects > 1.00 and calculates broker-step volumes accurately
  const invalidCfg = validateImmediateHedgeConfig({ hedgeRatio: 1.5, observationSeconds: 12 });
  assert.equal(invalidCfg.valid, false);
  assert.ok(invalidCfg.errors.hedgeRatio);
  assert.ok(invalidCfg.errors.observationSeconds);

  const btcVol = calculatePermittedHedgeVolume(0.015, 0.5, BTCUSD_MKT); // 0.0075 -> floor to 0.007 step
  assert.equal(btcVol.ok, true);
  assert.equal(btcVol.lots, 0.007);

  // D: Crypto pip calculation (BTCUSD & ETHUSD)
  const btcAdverse = calculateAdverseMovePips(
    { type: 'BUY', entryPrice: 98180 },
    BTCUSD_MKT // bid 98000 -> 180 pips adverse (> 150 trigger)
  );
  assert.equal(btcAdverse.adversePips, 180);

  const ethAdverse = calculateAdverseMovePips(
    { type: 'SELL', entryPrice: 3388 },
    ETHUSD_MKT // ask 3402.50 -> 14.5 pips adverse (> 12 trigger)
  );
  assert.equal(ethAdverse.adversePips, 14.5);

  // E: Order comment roundtrip fits MT5 31-char limit even with 12-digit tickets
  const bigTicket = 987654321012;
  const comment = buildHedgeOrderComment(bigTicket);
  assert.ok(comment.length <= 31);
  assert.equal(isHedgeOrderComment(comment), true);
  assert.equal(parseOriginalTicketFromHedgeComment(comment), bigTicket);

  // Status labels check (all 7 states)
  assert.equal(formatHedgeStatusLabel('MONITORING_ORIGINAL'), 'Monitoring original position');
  assert.equal(formatHedgeStatusLabel('ADVERSE_DETECTED'), 'Adverse movement detected');
  assert.equal(formatHedgeStatusLabel('HEDGE_SUBMITTED'), 'Hedge order submitted');
  assert.equal(formatHedgeStatusLabel('HEDGE_CONFIRMED'), 'Hedge confirmed');
  assert.equal(formatHedgeStatusLabel('HEDGE_REJECTED'), 'Hedge rejected');
  assert.equal(formatHedgeStatusLabel('BASKET_ACTIVE'), 'Basket management active');
  assert.equal(formatHedgeStatusLabel('BASKET_CLOSED'), 'Basket closed');
});

test('Scenario 12: Restart / crash recovery from MT5 comments, orphan hedge protection, & /api/settings + /api/hedge-baskets persistence', async () => {
  const cfg = makeEnabledConfig({ orphanHedgeAction: 'CLOSE_IMMEDIATELY' });

  // A: Cold restart with empty in-memory baskets array still recovers link from MT5 hedge order comment
  const openOrig: OpenTrade = {
    id: 5001,
    symbol: 'XAUUSDm',
    type: 'BUY',
    lots: 0.20,
    entryPrice: 2652.00,
    sl: 0,
    tp: 0,
    profit: -40.0,
    openedAt: '10:00:00',
    comment: BOT_AUTO_COMMENT,
    source: 'AUTO',
  };
  const openHedge: OpenTrade = {
    id: 5002,
    symbol: 'XAUUSDm',
    type: 'SELL',
    lots: 0.10,
    entryPrice: 2650.40,
    sl: 0,
    tp: 0,
    profit: 4.0,
    openedAt: '10:00:06',
    comment: buildHedgeOrderComment(5001),
    source: 'AUTO',
  };

  const recovered = reconcileHedgeBaskets({
    existingBaskets: [],
    openTrades: [openOrig, openHedge],
    closedTrades: [],
    markets: [XAUUSD_MKT],
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
  });
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].originalTicket, 5001);
  assert.equal(recovered[0].hedges.length, 1);
  assert.equal(recovered[0].hedges[0].ticket, 5002);
  assert.equal(recovered[0].currentHedgeRatio, 0.50);
  assert.equal(recovered[0].combinedNetPnL, -36.0);
  assert.equal(recovered[0].status, 'BASKET_ACTIVE');

  // B: If original leg hits SL/TP while hedge leg remains open -> orphan exit triggers immediately
  const [orphaned] = reconcileHedgeBaskets({
    existingBaskets: recovered,
    openTrades: [openHedge],
    closedTrades: [],
    markets: [XAUUSD_MKT],
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
  });
  const orphanDecision = evaluateBasketExitDecision(orphaned, cfg);
  assert.equal(orphanDecision.shouldExit, true);
  assert.equal(orphanDecision.closeCategory, 'Hedge Orphan Close');
  assert.deepEqual(orphanDecision.orderedTicketsToClose, [5002]);

  // C: End-to-end persistence over HTTP (/api/settings & /api/hedge-baskets) across Express server restarts
  const workDir = makeTempDir('exness-hedge-persist-');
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
      body: JSON.stringify({
        immediateHedge: {
          ...cfg,
          observationSeconds: 7,
          hedgeRatio: 0.4,
          basketNetProfitTarget: 6.5,
        },
      }),
    });
    assert.equal(putSettingsRes.status, 200);

    const putBasketsRes = await fetch(`http://127.0.0.1:${port1}/api/hedge-baskets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baskets: recovered }),
    });
    assert.equal(putBasketsRes.status, 200);
  } finally {
    proc1.kill();
    await new Promise((r) => setTimeout(r, 300));
  }

  // Boot fresh server pointing to same data dir -> verify full recovery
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
    ).json()) as { data?: { immediateHedge?: ImmediateHedgeConfig } };
    assert.equal(reloadedSettings.data?.immediateHedge?.enabled, true);
    assert.equal(reloadedSettings.data?.immediateHedge?.observationSeconds, 7);
    assert.equal(reloadedSettings.data?.immediateHedge?.hedgeRatio, 0.4);
    assert.equal(reloadedSettings.data?.immediateHedge?.basketNetProfitTarget, 6.5);

    const reloadedBaskets = (await (
      await fetch(`http://127.0.0.1:${port2}/api/hedge-baskets`)
    ).json()) as { baskets?: HedgeBasket[] };
    assert.equal(reloadedBaskets.baskets?.length, 1);
    assert.equal(reloadedBaskets.baskets?.[0].originalTicket, 5001);
    assert.equal(reloadedBaskets.baskets?.[0].hedges[0].ticket, 5002);
  } finally {
    proc2.kill();
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('Scenario 13 (Regression): Enforces BUY->SELL and SELL->BUY on EURUSDm & XAUUSDm, identifies bot/hedge positions via tickets/baskets/comments without Magic Numbers, and excludes manual/third-party EA trades', () => {
  const cfg = makeEnabledConfig({ observationSeconds: 5, hedgeRatio: 0.5 });
  const nowMs = 1_760_000_200_000;

  const cases: Array<{
    id: number;
    market: MarketSymbol;
    origSide: 'BUY' | 'SELL';
    expectedHedge: 'BUY' | 'SELL';
    entryPrice: number;
  }> = [
    { id: 8101, market: EURUSD_MKT, origSide: 'BUY', expectedHedge: 'SELL', entryPrice: 1.1012 },
    { id: 8102, market: EURUSD_MKT, origSide: 'SELL', expectedHedge: 'BUY', entryPrice: 1.0989 },
    { id: 8103, market: XAUUSD_MKT, origSide: 'BUY', expectedHedge: 'SELL', entryPrice: 2652.0 },
    { id: 8104, market: XAUUSD_MKT, origSide: 'SELL', expectedHedge: 'BUY', entryPrice: 2648.0 },
  ];

  for (const c of cases) {
    const trade: OpenTrade = {
      id: c.id,
      symbol: c.market.symbol,
      type: c.origSide,
      lots: 0.2,
      entryPrice: c.entryPrice,
      sl: 0,
      tp: 0,
      profit: -25,
      openedAt: '10:00:00',
      openTimestampMs: nowMs - 10_000,
      comment: BOT_AUTO_COMMENT,
      source: 'AUTO',
    };

    // Simulate corrupted persisted basket with inverted originalSide -> must self-heal from live trade
    const staleBasket: HedgeBasket = {
      basketId: `basket-${c.id}`,
      dataSourceMode: 'LIVE_MT5',
      symbol: c.market.symbol,
      canonicalBase: c.market.symbol.replace('m', ''),
      originalTicket: c.id,
      originalSide: c.expectedHedge, // intentionally wrong!
      originalLots: 0.2,
      originalEntryPrice: c.entryPrice,
      originalCurrentPrice: c.entryPrice,
      originalFloatingProfit: -25,
      originalOpenedAt: '10:00:00',
      originalComment: BOT_AUTO_COMMENT,
      originalOpen: true,
      hedges: [],
      status: 'MONITORING_ORIGINAL',
      statusDetail: 'Monitoring',
      rejectionReason: null,
      retryCount: 0,
      adverseMovePips: 0,
      triggerPips: 8,
      currentHedgeRatio: 0,
      combinedNetPnL: -25,
      createdAt: new Date(nowMs - 10_000).toISOString(),
      updatedAt: new Date(nowMs - 5_000).toISOString(),
    };

    const [reconciled] = reconcileHedgeBaskets({
      existingBaskets: [staleBasket],
      openTrades: [trade],
      closedTrades: [],
      markets: [c.market],
      config: cfg,
      dataSourceMode: 'LIVE_MT5',
    });
    assert.equal(reconciled.originalSide, c.origSide);

    const evalRes = evaluateImmediateHedgeCandidates({
      config: cfg,
      dataSourceMode: 'LIVE_MT5',
      marginMode: 'HEDGING',
      tradeAllowed: true,
      freeMargin: 1000,
      openTrades: [trade],
      markets: [c.market],
      baskets: [staleBasket],
      nowMs,
      inFlightOriginals: new Set(),
      emergencyStopped: false,
    });
    assert.equal(evalRes.decisions.length, 1);
    assert.equal(evalRes.decisions[0].action, 'READY_TO_HEDGE');
    assert.equal(evalRes.decisions[0].oppositeSide, c.expectedHedge);
    assert.notEqual(evalRes.decisions[0].oppositeSide, c.origSide);
    assert.equal(evalRes.decisions[0].basket.originalSide, c.origSide);
  }

  // Persisted bot trade record + basket ID recovers both original & hedge leg even if broker clears comments
  const persistedRecords: PersistedBotTradeRecord[] = [
    {
      ticket: 8801,
      symbol: 'EURUSDm',
      side: 'BUY',
      role: 'AUTO',
      comment: BOT_AUTO_COMMENT,
      openedAt: '2026-12-14T10:00:00Z',
    },
    {
      ticket: 8802,
      symbol: 'EURUSDm',
      side: 'SELL',
      role: 'HEDGE',
      originalTicket: 8801,
      basketId: 'basket-8801',
      comment: buildHedgeOrderComment(8801),
      openedAt: '2026-12-14T10:01:00Z',
    },
  ];
  const knownSets = collectKnownBotTicketSets({ persistedRecords });
  assert.equal(knownSets.autoOriginalTickets.has(8801), true);
  assert.equal(knownSets.hedgeLegTickets.has(8802), true);

  const trackedBotOrigNoComment: OpenTrade = {
    id: 8801,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 1.102,
    sl: 0,
    tp: 0,
    profit: -20,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 15_000,
    comment: '',
    source: 'MANUAL', // e.g., broker cleared comment on restart
  };
  const trackedHedgeLegNoComment: OpenTrade = {
    id: 8802,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.05,
    entryPrice: 1.100,
    sl: 0,
    tp: 0,
    profit: 5,
    openedAt: '10:01:00',
    openTimestampMs: nowMs - 5_000,
    comment: '',
    source: 'AUTO',
  };
  assert.equal(isEligibleBotOriginalTrade(trackedBotOrigNoComment, [], knownSets.autoOriginalTickets), true);

  const recoveredBaskets = reconcileHedgeBaskets({
    existingBaskets: [],
    openTrades: [trackedBotOrigNoComment, trackedHedgeLegNoComment],
    closedTrades: [],
    markets: [EURUSD_MKT],
    config: cfg,
    dataSourceMode: 'LIVE_MT5',
    persistedBotRecords: persistedRecords,
  });
  assert.equal(recoveredBaskets.length, 1);
  assert.equal(recoveredBaskets[0].basketId, 'basket-8801');
  assert.equal(recoveredBaskets[0].originalTicket, 8801);
  assert.equal(recoveredBaskets[0].originalSide, 'BUY');
  assert.equal(recoveredBaskets[0].hedges.length, 1);
  assert.equal(recoveredBaskets[0].hedges[0].ticket, 8802);
  assert.equal(recoveredBaskets[0].hedges[0].side, 'SELL');

  // Unrelated manual trades & third-party EA positions must NEVER be managed
  const unrelatedManualBlank: OpenTrade = {
    id: 8997,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 1.102,
    sl: 0,
    tp: 0,
    profit: -20,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 15_000,
    comment: '',
    source: 'MANUAL',
  };
  const thirdPartyEaNamed: OpenTrade = {
    id: 8998,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 1.102,
    sl: 0,
    tp: 0,
    profit: -20,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 15_000,
    comment: 'GridMasterEA-v4',
    source: 'AUTO',
  };
  const thirdPartyEaBlankAuto: OpenTrade = {
    id: 8999,
    symbol: 'EURUSDm',
    type: 'BUY',
    lots: 0.1,
    entryPrice: 1.102,
    sl: 0,
    tp: 0,
    profit: -20,
    openedAt: '10:00:00',
    openTimestampMs: nowMs - 15_000,
    comment: '',
    source: 'AUTO',
  };
  assert.equal(isEligibleBotOriginalTrade(unrelatedManualBlank, recoveredBaskets, knownSets.autoOriginalTickets), false);
  assert.equal(isEligibleBotOriginalTrade(thirdPartyEaNamed, recoveredBaskets, knownSets.autoOriginalTickets), false);
  assert.equal(isEligibleBotOriginalTrade(thirdPartyEaBlankAuto, recoveredBaskets, knownSets.autoOriginalTickets), false);
});

