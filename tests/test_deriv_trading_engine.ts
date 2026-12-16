import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DerivEngineSocket, DerivTradingEngine } from '../src/server/derivEngine';
import {
  clearDerivToken,
  getDerivTokenVaultPath,
  loadDerivToken,
  redactDerivSecrets,
  saveDerivToken,
} from '../src/server/derivTokenStore';
import {
  buildDerivProposalRequest,
  DEFAULT_DERIV_BOT_CONFIG,
  resolveOptionContractSelection,
} from '../src/services/derivStrategies';
import { savePersistedSettings, loadPersistedSettings } from '../src/server/settingsStore';
import { DerivBotConfig } from '../src/types/deriv';

class MockDerivSocket implements DerivEngineSocket {
  public readyState = 0;
  public sentPayloads: any[] = [];
  private listeners = new Map<string, Set<(ev: any) => void>>();

  constructor(
    private handler: (payload: any, socket: MockDerivSocket) => void,
    autoOpen = true
  ) {
    if (autoOpen) {
      queueMicrotask(() => {
        this.readyState = 1;
        this.emit('open', {});
      });
    }
  }

  addEventListener(type: string, listener: (ev: any) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (ev: any) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: string, event: any): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  send(raw: string): void {
    const parsed = JSON.parse(raw);
    this.sentPayloads.push(parsed);
    this.handler(parsed, this);
  }

  pushMessage(payload: Record<string, unknown>): void {
    this.emit('message', { data: JSON.stringify(payload) });
  }

  close(): void {
    this.readyState = 3;
  }

  dropUnexpectedly(): void {
    this.readyState = 3;
    this.emit('close', {});
  }
}

function makeTempDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'deriv-engine-test-'));
}

function makeConfig(overrides: Partial<DerivBotConfig> = {}): DerivBotConfig {
  return {
    ...DEFAULT_DERIV_BOT_CONFIG,
    ...overrides,
  };
}

describe('Encrypted Deriv Token Store & Log Redaction', () => {
  it('stores encrypted tokens per mode, never exposes plaintext in vault/settings, and redacts secrets', () => {
    const tmpDir = makeTempDataDir();
    const prevDir = process.env.EXNESS_DATA_DIR;
    process.env.EXNESS_DATA_DIR = tmpDir;

    try {
      const demoSecret = 'demo-secret-tok-9911';
      const realSecret = 'real-secret-tok-8822';
      saveDerivToken('DEMO', demoSecret);
      saveDerivToken('REAL', realSecret);

      assert.equal(loadDerivToken('DEMO'), demoSecret);
      assert.equal(loadDerivToken('REAL'), realSecret);

      const vaultContents = fs.readFileSync(getDerivTokenVaultPath(), 'utf8');
      assert.equal(vaultContents.includes(demoSecret), false);
      assert.equal(vaultContents.includes(realSecret), false);

      // settingsStore strips apiToken so plaintext tokens are never written to settings.json
      const settingsPath = path.join(tmpDir, 'settings.json');
      savePersistedSettings(
        {
          derivBotConfig: {
            ...DEFAULT_DERIV_BOT_CONFIG,
            apiToken: demoSecret,
          },
        },
        settingsPath
      );
      const settingsRaw = fs.readFileSync(settingsPath, 'utf8');
      assert.equal(settingsRaw.includes(demoSecret), false);
      const loaded = loadPersistedSettings(settingsPath);
      assert.equal(loaded.data.derivBotConfig.apiToken, '');

      const redacted = redactDerivSecrets(
        `Failed authorize with token ${demoSecret} and {"authorize":"${realSecret}"}`,
        [demoSecret, realSecret]
      );
      assert.equal(redacted.includes(demoSecret), false);
      assert.equal(redacted.includes(realSecret), false);

      clearDerivToken('DEMO');
      assert.equal(loadDerivToken('DEMO'), '');
      assert.equal(loadDerivToken('REAL'), realSecret);
    } finally {
      if (prevDir === undefined) delete process.env.EXNESS_DATA_DIR;
      else process.env.EXNESS_DATA_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Official Proposal Builders (Accumulators & Options)', () => {
  it('builds ACCU proposal with growth_rate and server-side limit_order.take_profit', () => {
    const res = buildDerivProposalRequest({
      config: makeConfig({
        tradeType: 'ACCUMULATORS',
        symbol: 'R_100',
        growthRate: 0.03,
        takeProfit: 2.5,
      }),
      stake: 4,
      currency: 'USD',
      supportedGrowthRates: [0.01, 0.02, 0.03, 0.04, 0.05],
    });
    assert.equal(res.supported, true);
    assert.equal(res.contractType, 'ACCU');
    assert.deepEqual(res.payload, {
      proposal: 1,
      amount: 4,
      basis: 'stake',
      contract_type: 'ACCU',
      currency: 'USD',
      symbol: 'R_100',
      growth_rate: 0.03,
      limit_order: { take_profit: 2.5 },
    });
  });

  it('builds Options DIGITOVER / DIGITUNDER proposal with user barrier instead of hardcoded DIGIT OVER 4', () => {
    const res = buildDerivProposalRequest({
      config: makeConfig({
        tradeType: 'OPTIONS',
        strategyId: 'opt_fixed_stake',
        symbol: '1HZ10V',
        optionContractType: 'OVER_UNDER',
        optionDirectionMode: 'UNDER',
        optionDigitBarrier: 6,
        duration: 3,
        durationUnit: 't',
      }),
      stake: 5,
      currency: 'USD',
      supportedOptionTypes: ['CALL', 'PUT', 'DIGITEVEN', 'DIGITODD', 'DIGITOVER', 'DIGITUNDER'],
    });
    assert.equal(res.supported, true);
    assert.equal(res.contractType, 'DIGITUNDER');
    assert.deepEqual(res.payload, {
      proposal: 1,
      amount: 5,
      basis: 'stake',
      contract_type: 'DIGITUNDER',
      currency: 'USD',
      symbol: '1HZ10V',
      duration: 3,
      duration_unit: 't',
      barrier: '6',
    });

    // Rejects unsupported contract type instead of substituting silently
    const unsupported = buildDerivProposalRequest({
      config: makeConfig({
        tradeType: 'OPTIONS',
        strategyId: 'opt_fixed_stake',
        symbol: 'R_10',
        optionContractType: 'OVER_UNDER',
        optionDirectionMode: 'OVER',
        optionDigitBarrier: 5,
      }),
      stake: 2,
      supportedOptionTypes: ['CALL', 'PUT'],
    });
    assert.equal(unsupported.supported, false);

    const trendDir = resolveOptionContractSelection({
      optionContractType: 'CALL_PUT',
      optionDirectionMode: 'TREND_FOLLOW',
      recentTicks: [
        { symbol: 'R_100', epoch: 1, quote: 100.1 },
        { symbol: 'R_100', epoch: 2, quote: 99.8 },
      ],
    });
    assert.equal(trendDir.contractType, 'PUT');
  });
});

describe('DerivTradingEngine Lifecycle (Mocked Official Deriv WebSocket Responses)', () => {
  it('enforces Demo vs Real token safeguards and synchronizes actual balance & history', async () => {
    const tmpDir = makeTempDataDir();
    const prevDir = process.env.EXNESS_DATA_DIR;
    process.env.EXNESS_DATA_DIR = tmpDir;

    const sockets: MockDerivSocket[] = [];
    const engine = new DerivTradingEngine({
      socketFactory: () => {
        const sock = new MockDerivSocket((payload, s) => {
          if (payload.authorize === 'real-tok-123') {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'authorize',
              authorize: {
                loginid: 'CR900001',
                currency: 'USD',
                balance: 2500.5,
                is_virtual: 0,
                scopes: ['read', 'trade'],
              },
            });
          } else if (payload.authorize === 'readonly-tok-000') {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'authorize',
              authorize: {
                loginid: 'VRTC123456',
                currency: 'USD',
                balance: 10000.0,
                is_virtual: 1,
                scopes: ['read'],
              },
            });
          } else if (payload.authorize === 'vrtc-tok-456') {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'authorize',
              authorize: {
                loginid: 'VRTC123456',
                currency: 'USD',
                balance: 10000.0,
                is_virtual: 1,
                scopes: ['read', 'trade'],
              },
            });
          } else if (payload.balance) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'balance',
              subscription: { id: 'sub-bal-1' },
              balance: { balance: 10000.0, currency: 'USD', loginid: 'VRTC123456' },
            });
          } else if (payload.portfolio) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'portfolio',
              portfolio: { contracts: [] },
            });
          } else if (payload.profit_table) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'profit_table',
              profit_table: {
                transactions: [
                  {
                    contract_id: 900111,
                    transaction_id: 800111,
                    buy_price: 2,
                    sell_price: 3.9,
                    purchase_time: 1700000000,
                    sell_time: 1700000010,
                    underlying_symbol: 'R_100',
                    shortcode: 'CALL_R_100_10_1700000000_5T',
                    longcode: 'Win if Volatility 100 rises',
                  },
                ],
              },
            });
          } else if (payload.statement) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'statement',
              statement: {
                transactions: [
                  { contract_id: 900111, action_type: 'sell', balance_after: 10000.0 },
                ],
              },
            });
          } else if (payload.ticks) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'tick',
              subscription: { id: 'sub-tick-1' },
              tick: { symbol: payload.ticks, epoch: 1700000100, quote: 1234.56 },
            });
          }
        });
        sockets.push(sock);
        return sock;
      },
    });

    try {
      // 1. Reject Real token inside DEMO mode
      await assert.rejects(
        () => engine.connect({ accountMode: 'DEMO', appId: '1089', token: 'real-tok-123' }),
        /Demo mode requires a Deriv Virtual/
      );

      // 1b. Reject Read-only token missing "trade" scope
      await assert.rejects(
        () => engine.connect({ accountMode: 'DEMO', appId: '1089', token: 'readonly-tok-000' }),
        /lacks the "trade" permission scope/
      );

      // 2. Reject unconfirmed REAL mode
      await assert.rejects(
        () =>
          engine.connect({
            accountMode: 'REAL',
            appId: '1089',
            token: 'real-tok-123',
            realConfirmed: false,
          }),
        /Explicit user confirmation/
      );

      // 3. Reject Virtual token inside REAL mode
      await assert.rejects(
        () =>
          engine.connect({
            accountMode: 'REAL',
            appId: '1089',
            token: 'vrtc-tok-456',
            realConfirmed: true,
          }),
        /Real mode requires a non-virtual Real Deriv token/
      );

      // 4. Succeed with VRTC token in DEMO mode + sync balance & history
      const snap = await engine.connect({
        accountMode: 'DEMO',
        appId: '1089',
        token: 'vrtc-tok-456',
      });
      assert.equal(snap.account.authorized, true);
      assert.equal(snap.account.isVirtual, true);
      assert.equal(snap.account.loginid, 'VRTC123456');
      assert.equal(snap.account.balance, 10000);
      assert.equal(snap.trades.length, 1);
      assert.equal(snap.trades[0].contractId, '900111');
      assert.equal(snap.trades[0].profit, 1.9);
      assert.equal(snap.trades[0].balanceAfter, 10000);

      // Live balance push updates balance
      sockets[sockets.length - 1].pushMessage({
        msg_type: 'balance',
        balance: { balance: 10005.25, currency: 'USD', loginid: 'VRTC123456' },
      });
      assert.equal(engine.getSnapshot().account.balance, 10005.25);

      // Ensure raw token does NOT leak in logs
      const logsText = JSON.stringify(engine.getSnapshot().logs);
      assert.equal(logsText.includes('vrtc-tok-456'), false);
      assert.equal(logsText.includes('readonly-tok-000'), false);
    } finally {
      engine.destroy();
      if (prevDir === undefined) delete process.env.EXNESS_DATA_DIR;
      else process.env.EXNESS_DATA_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('executes proposal -> buy -> monitor -> early sell & advances strategy only on settled result', async () => {
    const tmpDir = makeTempDataDir();
    const prevDir = process.env.EXNESS_DATA_DIR;
    process.env.EXNESS_DATA_DIR = tmpDir;

    let currentSocket!: MockDerivSocket;
    let nextContractId = 777001;
    let contractSold = false;
    const sentActions: any[] = [];

    const engine = new DerivTradingEngine({
      socketFactory: () => {
        currentSocket = new MockDerivSocket((payload, s) => {
          sentActions.push(payload);
          if (payload.authorize) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'authorize',
              authorize: { loginid: 'VRTC999', currency: 'USD', balance: 500, is_virtual: 1 },
            });
          } else if (payload.balance) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'balance',
              subscription: { id: 'bal-1' },
              balance: { balance: 500, currency: 'USD', loginid: 'VRTC999' },
            });
          } else if (payload.portfolio) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'portfolio',
              portfolio: { contracts: [] },
            });
          } else if (payload.profit_table) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'profit_table',
              profit_table: { transactions: [] },
            });
          } else if (payload.statement) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'statement',
              statement: { transactions: [] },
            });
          } else if (payload.ticks) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'tick',
              subscription: { id: 'tick-1' },
              tick: { symbol: payload.ticks, epoch: 1700001000, quote: 2500.12 },
            });
          } else if (payload.contracts_for) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'contracts_for',
              contracts_for: {
                available: [
                  {
                    contract_type: 'ACCU',
                    contract_category: 'accumulator',
                    growth_rate_range: [0.01, 0.02, 0.03, 0.04, 0.05],
                  },
                ],
              },
            });
          } else if (payload.proposal) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'proposal',
              proposal: {
                id: 'prop-accu-1',
                ask_price: payload.amount,
                payout: 20,
                spot: 2500.12,
                spot_time: 1700001005,
                longcode: `Accumulate 2% per tick on ${payload.symbol} with TP ${payload.limit_order?.take_profit}`,
              },
            });
          } else if (payload.buy) {
            const cid = nextContractId++;
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'buy',
              buy: {
                contract_id: cid,
                transaction_id: 550001,
                buy_price: payload.price,
                balance_after: 500 - payload.price,
                payout: 20,
                start_time: 1700001006,
                longcode: 'Accumulate 2% per tick',
                shortcode: `ACCU_${payload.buy}_10`,
              },
            });
          } else if (payload.proposal_open_contract && payload.subscribe) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'proposal_open_contract',
              subscription: { id: 'poc-sub-1' },
              proposal_open_contract: {
                contract_id: payload.contract_id,
                contract_type: 'ACCU',
                underlying: 'R_100',
                buy_price: 2,
                bid_price: 2.35,
                profit: 0.35,
                status: 'open',
                is_sold: 0,
                is_settled: 0,
                is_valid_to_sell: 1,
                entry_spot: 2500.12,
                current_spot: 2500.25,
                tick_count: 8,
              },
            });
          } else if (payload.sell) {
            contractSold = true;
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'sell',
              sell: {
                contract_id: payload.sell,
                sold_for: 2.35,
                transaction_id: 550099,
                balance_after: 500.35,
              },
            });
          } else if (payload.proposal_open_contract && !payload.subscribe) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'proposal_open_contract',
              proposal_open_contract: contractSold
                ? {
                    contract_id: payload.contract_id,
                    contract_type: 'ACCU',
                    underlying: 'R_100',
                    buy_price: 2,
                    sell_price: 2.35,
                    profit: 0.35,
                    status: 'sold',
                    is_sold: 1,
                    is_settled: 1,
                    is_valid_to_sell: 0,
                    exit_tick: 2500.25,
                    transaction_ids: { buy: 550001, sell: 550099 },
                  }
                : {
                    contract_id: payload.contract_id,
                    contract_type: 'ACCU',
                    underlying: 'R_100',
                    buy_price: 2,
                    bid_price: 2.35,
                    profit: 0.35,
                    status: 'open',
                    is_sold: 0,
                    is_settled: 0,
                    is_valid_to_sell: 1,
                    entry_spot: 2500.12,
                    current_spot: 2500.25,
                    tick_count: 8,
                  },
            });
          }
        });
        return currentSocket;
      },
    });

    try {
      await engine.connect({ accountMode: 'DEMO', appId: '1089', token: 'vrtc-demo-1' });
      const cfg = makeConfig({
        tradeType: 'ACCUMULATORS',
        strategyId: 'accu_reverse_martingale',
        initialStake: 2,
        size: 2,
        growthRate: 0.02,
        takeProfit: 5,
        profitThreshold: 20,
        lossThreshold: 20,
      });

      const quote = await engine.requestProposal(cfg);
      assert.equal(quote.id, 'prop-accu-1');
      assert.equal(quote.askPrice, 2);

      await engine.startBot(cfg);
      // Wait briefly for cycle timer (50ms) to request proposal + buy
      await new Promise((r) => setTimeout(r, 150));

      let snap = engine.getSnapshot();
      assert.equal(snap.openContracts.length, 1);
      assert.equal(snap.openContracts[0].contractId, 777001);
      assert.equal(snap.openContracts[0].isValidToSell, true);
      assert.equal(snap.sessionState.totalTrades, 0); // NOT settled yet!

      // Duplicate cycle guard: calling executeNextContractCycle while contract is open does NOT buy a second contract
      await engine.executeNextContractCycle();
      const buyCount = sentActions.filter((a) => Boolean(a.buy)).length;
      assert.equal(buyCount, 1);

      // Stop bot first so we inspect settlement of #777001 cleanly without auto-buying #2
      engine.stopBot('User testing early sell');
      assert.equal(engine.getSnapshot().running, false);
      assert.equal(engine.getSnapshot().openContracts.length, 1);

      const sellRes = await engine.sellContract(777001);
      assert.equal(sellRes.sold, true);
      assert.equal(sellRes.soldFor, 2.35);

      snap = engine.getSnapshot();
      assert.equal(snap.openContracts.length, 0);
      assert.equal(snap.trades.length, 1);
      assert.equal(snap.trades[0].contractId, '777001');
      assert.equal(snap.trades[0].profit, 0.35);
      // Reverse Martingale won (+0.35): next stake multiplies $2 * 2 = $4
      assert.equal(snap.sessionState.wins, 1);
      assert.equal(snap.sessionState.currentStake, 4);
    } finally {
      engine.destroy();
      if (prevDir === undefined) delete process.env.EXNESS_DATA_DIR;
      else process.env.EXNESS_DATA_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('refuses early sell when is_valid_to_sell is 0, handles rejected buy, and recovers uncertain buy via portfolio without double buying', async () => {
    const tmpDir = makeTempDataDir();
    const prevDir = process.env.EXNESS_DATA_DIR;
    process.env.EXNESS_DATA_DIR = tmpDir;

    let mode: 'NORMAL' | 'DROP_ON_BUY' | 'REJECT_BUY' = 'DROP_ON_BUY';
    let sockets: MockDerivSocket[] = [];
    let buyRequests = 0;

    const engine = new DerivTradingEngine({
      socketFactory: () => {
        const sock = new MockDerivSocket((payload, s) => {
          if (payload.authorize) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'authorize',
              authorize: { loginid: 'VRTC777', currency: 'USD', balance: 200, is_virtual: 1 },
            });
          } else if (payload.balance) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'balance',
              subscription: { id: 'b1' },
              balance: { balance: 200, currency: 'USD', loginid: 'VRTC777' },
            });
          } else if (payload.portfolio) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'portfolio',
              portfolio: {
                contracts:
                  mode === 'DROP_ON_BUY' && buyRequests >= 1
                    ? [
                        {
                          contract_id: 888555,
                          contract_type: 'DIGITODD',
                          symbol: 'R_50',
                          buy_price: 5,
                          payout: 9.75,
                          date_start: Math.floor(Date.now() / 1000),
                          shortcode: 'DIGITODD_R_50_5_1700000000_5T',
                        },
                      ]
                    : [],
              },
            });
          } else if (payload.profit_table) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'profit_table',
              profit_table: { transactions: [] },
            });
          } else if (payload.statement) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'statement',
              statement: { transactions: [] },
            });
          } else if (payload.ticks) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'tick',
              subscription: { id: 't1' },
              tick: { symbol: payload.ticks, epoch: 1700002000, quote: 150.25 },
            });
          } else if (payload.contracts_for) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'contracts_for',
              contracts_for: {
                available: [{ contract_type: 'DIGITODD' }, { contract_type: 'DIGITEVEN' }],
              },
            });
          } else if (payload.proposal) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'proposal',
              proposal: {
                id: 'prop-opt-1',
                ask_price: 5,
                payout: 9.75,
                spot: 150.25,
                spot_time: 1700002000,
                longcode: 'Win payout if last digit is odd',
              },
            });
          } else if (payload.buy) {
            buyRequests += 1;
            if (mode === 'DROP_ON_BUY') {
              // Simulate socket dropping BEFORE Deriv sends buy response!
              s.dropUnexpectedly();
            } else if (mode === 'REJECT_BUY') {
              s.pushMessage({
                req_id: payload.req_id,
                msg_type: 'buy',
                error: { code: 'InsufficientBalance', message: 'Your account balance is insufficient.' },
              });
            }
          } else if (payload.proposal_open_contract) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'proposal_open_contract',
              ...(payload.subscribe ? { subscription: { id: 'poc-888555' } } : {}),
              proposal_open_contract: {
                contract_id: payload.contract_id,
                contract_type: 'DIGITODD',
                underlying: 'R_50',
                buy_price: 5,
                payout: 9.75,
                profit: -0.5,
                status: 'open',
                is_sold: 0,
                is_settled: 0,
                is_valid_to_sell: 0,
                validation_error: 'Resale of this contract is not offered.',
              },
            });
          }
        });
        sockets.push(sock);
        return sock;
      },
    });

    try {
      await engine.connect({ accountMode: 'DEMO', appId: '1089', token: 'vrtc-777' });
      const cfg = makeConfig({
        tradeType: 'OPTIONS',
        strategyId: 'opt_martingale',
        symbol: 'R_50',
        initialStake: 5,
        size: 2,
        profitThreshold: 25,
        lossThreshold: 25,
        optionContractType: 'EVEN_ODD',
        optionDirectionMode: 'ODD',
        duration: 5,
        durationUnit: 't',
      });

      await engine.startBot(cfg);
      await new Promise((r) => setTimeout(r, 150));

      // Socket dropped mid-buy: must enter recovery, stop running, and NOT submit a 2nd buy
      assert.equal(buyRequests, 1);
      assert.equal(engine.getSnapshot().running, false);
      assert.equal(engine.getSnapshot().pendingRecovery, true);
      assert.equal(engine.getSnapshot().executionPhase, 'RECOVERING_PURCHASE');

      // Reconnect recovers the accepted contract #888555 from portfolio!
      await new Promise((r) => setTimeout(r, 1300));
      let snap = engine.getSnapshot();
      assert.equal(buyRequests, 1); // Still only 1 buy!
      assert.equal(snap.pendingRecovery, false);
      assert.equal(snap.openContracts.length, 1);
      assert.equal(snap.openContracts[0].contractId, 888555);
      assert.equal(snap.openContracts[0].isValidToSell, false);

      // Early sell must be blocked cleanly with Deriv's validation_error
      await assert.rejects(() => engine.sellContract(888555), /Resale of this contract is not offered/);

      // Settle #888555 as a loss (-5) via pushed proposal_open_contract
      sockets[sockets.length - 1].pushMessage({
        msg_type: 'proposal_open_contract',
        proposal_open_contract: {
          contract_id: 888555,
          contract_type: 'DIGITODD',
          underlying: 'R_50',
          buy_price: 5,
          sell_price: 0,
          profit: -5,
          status: 'lost',
          is_sold: 1,
          is_settled: 1,
          is_valid_to_sell: 0,
          exit_tick: 150.24,
        },
      });
      snap = engine.getSnapshot();
      assert.equal(snap.openContracts.length, 0);
      assert.equal(snap.sessionState.losses, 1);
      // Martingale lost $5 with size 2 -> next stake $10
      assert.equal(snap.sessionState.currentStake, 10);

      // Test rejected buy halts cleanly without modifying session stats
      mode = 'REJECT_BUY';
      await engine.startBot(cfg);
      await new Promise((r) => setTimeout(r, 150));
      snap = engine.getSnapshot();
      assert.equal(snap.running, false);
      assert.match(snap.lastError || '', /insufficient/i);
      assert.equal(snap.sessionState.totalTrades, 1);
    } finally {
      engine.destroy();
      if (prevDir === undefined) delete process.env.EXNESS_DATA_DIR;
      else process.env.EXNESS_DATA_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('continues to next cycle after pre-existing recovered open contract settles while running and protects in-flight PURCHASING on stop/start', async () => {
    const tmpDir = makeTempDataDir();
    const prevDir = process.env.EXNESS_DATA_DIR;
    process.env.EXNESS_DATA_DIR = tmpDir;

    let currentSocket!: MockDerivSocket;
    let portfolioPhase: 'PREEXISTING' | 'EMPTY' = 'PREEXISTING';
    let holdBuyResponse = false;
    const delayed: { reply: (() => void) | null } = { reply: null };
    let buyCount = 0;

    const engine = new DerivTradingEngine({
      socketFactory: () => {
        currentSocket = new MockDerivSocket((payload, s) => {
          if (payload.authorize) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'authorize',
              authorize: { loginid: 'VRTC555', currency: 'USD', balance: 400, is_virtual: 1 },
            });
          } else if (payload.balance) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'balance',
              subscription: { id: 'b555' },
              balance: { balance: 400, currency: 'USD', loginid: 'VRTC555' },
            });
          } else if (payload.portfolio) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'portfolio',
              portfolio: {
                contracts:
                  portfolioPhase === 'PREEXISTING'
                    ? [
                        {
                          contract_id: 660001,
                          contract_type: 'ACCU',
                          symbol: 'R_100',
                          buy_price: 1,
                          payout: 10,
                          date_start: 1700003000,
                          shortcode: 'ACCU_R_100_1',
                        },
                      ]
                    : [],
              },
            });
          } else if (payload.profit_table) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'profit_table',
              profit_table: { transactions: [] },
            });
          } else if (payload.statement) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'statement',
              statement: { transactions: [] },
            });
          } else if (payload.ticks) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'tick',
              subscription: { id: 't555' },
              tick: { symbol: payload.ticks, epoch: 1700003005, quote: 1500.0 },
            });
          } else if (payload.contracts_for) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'contracts_for',
              contracts_for: {
                available: [
                  {
                    contract_type: 'ACCU',
                    contract_category: 'accumulator',
                    growth_rate_range: [0.01, 0.02, 0.03, 0.04, 0.05],
                  },
                ],
              },
            });
          } else if (payload.proposal) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'proposal',
              proposal: {
                id: 'prop-next-1',
                ask_price: payload.amount,
                payout: 15,
                spot: 1500.0,
                spot_time: 1700003010,
                longcode: 'Accumulate',
              },
            });
          } else if (payload.buy) {
            buyCount += 1;
            const reply = () => {
              s.pushMessage({
                req_id: payload.req_id,
                msg_type: 'buy',
                buy: {
                  contract_id: 660000 + buyCount + 10,
                  transaction_id: 9000 + buyCount,
                  buy_price: payload.price,
                  balance_after: 400 - payload.price,
                  payout: 15,
                  start_time: 1700003011,
                },
              });
            };
            if (holdBuyResponse) {
              delayed.reply = reply;
            } else {
              reply();
            }
          } else if (payload.proposal_open_contract) {
            s.pushMessage({
              req_id: payload.req_id,
              msg_type: 'proposal_open_contract',
              ...(payload.subscribe ? { subscription: { id: `poc-${payload.contract_id}` } } : {}),
              proposal_open_contract: {
                contract_id: payload.contract_id,
                contract_type: 'ACCU',
                underlying: 'R_100',
                buy_price: 1,
                profit: 0.1,
                status: 'open',
                is_sold: 0,
                is_settled: 0,
                is_valid_to_sell: 1,
              },
            });
          }
        });
        return currentSocket;
      },
    });

    try {
      await engine.connect({ accountMode: 'DEMO', appId: '1089', token: 'vrtc-555' });
      const cfg = makeConfig({
        tradeType: 'ACCUMULATORS',
        strategyId: 'accu_martingale',
        initialStake: 1,
        growthRate: 0.02,
        takeProfit: 2,
        profitThreshold: 10,
        lossThreshold: 10,
      });

      // Start bot while pre-existing contract #660001 (no trackedMeta) is open
      await engine.startBot(cfg);
      assert.equal(engine.getSnapshot().executionPhase, 'OPEN_CONTRACT');
      assert.equal(buyCount, 0);

      // Settle pre-existing contract #660001 while bot is still running
      portfolioPhase = 'EMPTY';
      currentSocket.pushMessage({
        msg_type: 'proposal_open_contract',
        proposal_open_contract: {
          contract_id: 660001,
          contract_type: 'ACCU',
          underlying: 'R_100',
          buy_price: 1,
          sell_price: 1.5,
          profit: 0.5,
          status: 'sold',
          is_sold: 1,
          is_settled: 1,
          is_valid_to_sell: 0,
        },
      });

      // Wait >1.2s scheduled cycle to verify bot automatically proceeds to buy the next contract
      await new Promise((r) => setTimeout(r, 1350));
      assert.equal(buyCount, 1);

      // Clean up open contract #660011 and verify PURCHASING stop/start guard
      engine.stopBot('pause before delayed buy test');
      currentSocket.pushMessage({
        msg_type: 'proposal_open_contract',
        proposal_open_contract: {
          contract_id: 660011,
          contract_type: 'ACCU',
          underlying: 'R_100',
          buy_price: 1,
          sell_price: 1.2,
          profit: 0.2,
          status: 'sold',
          is_sold: 1,
          is_settled: 1,
          is_valid_to_sell: 0,
        },
      });

      holdBuyResponse = true;
      await engine.startBot(cfg);
      await new Promise((r) => setTimeout(r, 100));
      assert.equal(engine.getSnapshot().executionPhase, 'PURCHASING');

      // Stopping during an in-flight buy must preserve PURCHASING (not falsely flip IDLE)
      const stoppedSnap = engine.stopBot('user clicked stop mid-buy');
      assert.equal(stoppedSnap.running, false);
      assert.equal(stoppedSnap.executionPhase, 'PURCHASING');

      // Starting another cycle while in-flight buy has not settled must be blocked
      await assert.rejects(() => engine.startBot(cfg), /in-flight/i);

      // Resolve delayed buy reply cleanly
      delayed.reply?.();
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(engine.getSnapshot().executionPhase, 'OPEN_CONTRACT');
      assert.equal(engine.getSnapshot().openContracts.length, 1);
    } finally {
      engine.destroy();
      if (prevDir === undefined) delete process.env.EXNESS_DATA_DIR;
      else process.env.EXNESS_DATA_DIR = prevDir;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('invalidates vault cache cleanly across EXNESS_DATA_DIR switches and token updates', () => {
    const dirA = makeTempDataDir();
    const dirB = makeTempDataDir();
    const prevDir = process.env.EXNESS_DATA_DIR;

    try {
      process.env.EXNESS_DATA_DIR = dirA;
      saveDerivToken('DEMO', 'tok-dir-a');
      assert.equal(loadDerivToken('DEMO'), 'tok-dir-a');

      process.env.EXNESS_DATA_DIR = dirB;
      assert.equal(loadDerivToken('DEMO'), '');
      saveDerivToken('DEMO', 'tok-dir-b');
      assert.equal(loadDerivToken('DEMO'), 'tok-dir-b');

      process.env.EXNESS_DATA_DIR = dirA;
      assert.equal(loadDerivToken('DEMO'), 'tok-dir-a');
    } finally {
      if (prevDir === undefined) delete process.env.EXNESS_DATA_DIR;
      else process.env.EXNESS_DATA_DIR = prevDir;
      fs.rmSync(dirA, { recursive: true, force: true });
      fs.rmSync(dirB, { recursive: true, force: true });
    }
  });
});

