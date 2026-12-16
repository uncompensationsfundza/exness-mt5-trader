import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceDerivSessionState,
  DEFAULT_DERIV_BOT_CONFIG,
  DERIV_STRATEGY_TEMPLATES,
  evaluateSessionThresholds,
  getDerivStrategyTemplate,
  getStrategiesForTradeType,
  initDerivSessionState,
  isFieldRelevantForStrategy,
  mapStrategyAcrossTradeType,
  validateDerivBotConfig,
} from '../src/services/derivStrategies';
import {
  canStartDerivExecution,
  evaluateContractsForResponse,
  FALLBACK_VOLATILITY_INDEX_ASSETS,
  normalizeVolatilityAssets,
} from '../src/services/derivApiClient';
import type { DerivBotConfig, DerivContractCheckResult } from '../src/types/deriv';

function makeConfig(overrides: Partial<DerivBotConfig> = {}): DerivBotConfig {
  return {
    ...DEFAULT_DERIV_BOT_CONFIG,
    ...overrides,
  };
}

describe('Deriv Bot Builder Strategy Templates & Relevant Fields', () => {
  it('exposes all 13 Deriv strategy templates (6 Accumulators + 7 Options)', () => {
    assert.equal(DERIV_STRATEGY_TEMPLATES.length, 13);
    const accu = getStrategiesForTradeType('ACCUMULATORS');
    const opt = getStrategiesForTradeType('OPTIONS');
    assert.equal(accu.length, 6);
    assert.equal(opt.length, 7);

    const uniqueIds = new Set(DERIV_STRATEGY_TEMPLATES.map((t) => t.id));
    assert.equal(uniqueIds.size, 13);
  });

  it('maps equivalent strategies cleanly across trade types and falls back for Fixed Stake', () => {
    assert.equal(
      mapStrategyAcrossTradeType('accu_oscars_grind', 'OPTIONS'),
      'opt_oscars_grind'
    );
    assert.equal(
      mapStrategyAcrossTradeType('opt_reverse_dalembert', 'ACCUMULATORS'),
      'accu_reverse_dalembert'
    );
    assert.equal(
      mapStrategyAcrossTradeType('opt_fixed_stake', 'ACCUMULATORS'),
      'accu_martingale'
    );
  });

  it('shows only strategy-relevant parameters for each strategy template', () => {
    // Accumulators Martingale has growthRate, sellCondition, takeProfit, size — no Options fields
    assert.equal(isFieldRelevantForStrategy('accu_martingale', 'growthRate'), true);
    assert.equal(isFieldRelevantForStrategy('accu_martingale', 'sellCondition'), true);
    assert.equal(isFieldRelevantForStrategy('accu_martingale', 'takeProfit'), true);
    assert.equal(isFieldRelevantForStrategy('accu_martingale', 'size'), true);
    assert.equal(isFieldRelevantForStrategy('accu_martingale', 'optionContractType'), false);
    assert.equal(isFieldRelevantForStrategy('accu_martingale', 'duration'), false);

    // Oscar's Grind & 1-3-2-6 & Fixed Stake do NOT use generic Size
    assert.equal(isFieldRelevantForStrategy('accu_oscars_grind', 'size'), false);
    assert.equal(isFieldRelevantForStrategy('opt_oscars_grind', 'size'), false);
    assert.equal(isFieldRelevantForStrategy('accu_1_3_2_6', 'size'), false);
    assert.equal(isFieldRelevantForStrategy('opt_1_3_2_6', 'size'), false);
    assert.equal(isFieldRelevantForStrategy('opt_fixed_stake', 'size'), false);

    // Options Martingale has optionContractType & duration — no Accumulators growthRate/takeProfit
    assert.equal(isFieldRelevantForStrategy('opt_martingale', 'optionContractType'), true);
    assert.equal(isFieldRelevantForStrategy('opt_martingale', 'duration'), true);
    assert.equal(isFieldRelevantForStrategy('opt_martingale', 'growthRate'), false);
    assert.equal(isFieldRelevantForStrategy('opt_martingale', 'takeProfit'), false);
    assert.equal(isFieldRelevantForStrategy('opt_martingale', 'sellCondition'), false);
  });
});

describe('Deriv Staking Rules Progression Math', () => {
  it('applies Martingale (multiply on loss, reset on win)', () => {
    const cfg = makeConfig({
      strategyId: 'accu_martingale',
      initialStake: 2,
      size: 2,
      profitThreshold: 50,
      lossThreshold: 50,
    });
    let state = initDerivSessionState(cfg);
    assert.equal(state.currentStake, 2);

    state = advanceDerivSessionState(state, cfg, -2);
    assert.equal(state.currentStake, 4);

    state = advanceDerivSessionState(state, cfg, -4);
    assert.equal(state.currentStake, 8);

    state = advanceDerivSessionState(state, cfg, 7);
    assert.equal(state.currentStake, 2);
  });

  it("applies D'Alembert (+Size unit on loss, -Size unit on win, min Initial stake)", () => {
    const cfg = makeConfig({
      tradeType: 'OPTIONS',
      strategyId: 'opt_dalembert',
      initialStake: 2,
      size: 1,
      profitThreshold: 100,
      lossThreshold: 100,
    });
    let state = initDerivSessionState(cfg);
    state = advanceDerivSessionState(state, cfg, -2);
    assert.equal(state.currentStake, 4);
    state = advanceDerivSessionState(state, cfg, -4);
    assert.equal(state.currentStake, 6);
    state = advanceDerivSessionState(state, cfg, 5.7);
    assert.equal(state.currentStake, 4);
    state = advanceDerivSessionState(state, cfg, 3.8);
    assert.equal(state.currentStake, 2);
    // Does not drop below Initial stake
    state = advanceDerivSessionState(state, cfg, 1.9);
    assert.equal(state.currentStake, 2);
  });

  it("applies Oscar's Grind (hold on loss, step +1 on win capped to +1 unit cycle, reset on cycle finish)", () => {
    const cfg = makeConfig({
      tradeType: 'OPTIONS',
      strategyId: 'opt_oscars_grind',
      initialStake: 1,
      profitThreshold: 50,
      lossThreshold: 50,
    });
    let state = initDerivSessionState(cfg);
    // Lose 1 -> hold at $1
    state = advanceDerivSessionState(state, cfg, -1);
    assert.equal(state.currentStake, 1);
    assert.equal(state.oscarUnitBalance, -1);

    // Lose another 1 -> hold at $1, balance -2
    state = advanceDerivSessionState(state, cfg, -1);
    assert.equal(state.currentStake, 1);
    assert.equal(state.oscarUnitBalance, -2);

    // Win +1 -> balance -1 -> steps up to 2 units ($2)
    state = advanceDerivSessionState(state, cfg, 1);
    assert.equal(state.currentStake, 2);

    // Win +2 -> balance +1 -> cycle reached -> resets to 1 unit ($1)
    state = advanceDerivSessionState(state, cfg, 2);
    assert.equal(state.currentStake, 1);
    assert.equal(state.oscarUnitBalance, 0);
  });

  it('applies Reverse Martingale (multiply on win, reset on loss)', () => {
    const cfg = makeConfig({
      strategyId: 'accu_reverse_martingale',
      initialStake: 1,
      size: 2,
      profitThreshold: 100,
      lossThreshold: 100,
    });
    let state = initDerivSessionState(cfg);
    state = advanceDerivSessionState(state, cfg, 1);
    assert.equal(state.currentStake, 2);
    state = advanceDerivSessionState(state, cfg, 2);
    assert.equal(state.currentStake, 4);
    state = advanceDerivSessionState(state, cfg, -4);
    assert.equal(state.currentStake, 1);
  });

  it("applies Reverse D'Alembert (+Size unit on win, -Size unit on loss)", () => {
    const cfg = makeConfig({
      tradeType: 'OPTIONS',
      strategyId: 'opt_reverse_dalembert',
      initialStake: 2,
      size: 1,
      profitThreshold: 100,
      lossThreshold: 100,
    });
    let state = initDerivSessionState(cfg);
    state = advanceDerivSessionState(state, cfg, 2);
    assert.equal(state.currentStake, 4);
    state = advanceDerivSessionState(state, cfg, 4);
    assert.equal(state.currentStake, 6);
    state = advanceDerivSessionState(state, cfg, -6);
    assert.equal(state.currentStake, 4);
  });

  it('applies 1-3-2-6 sequence on consecutive wins and resets on loss or completion', () => {
    const cfg = makeConfig({
      strategyId: 'accu_1_3_2_6',
      initialStake: 2,
      profitThreshold: 100,
      lossThreshold: 100,
    });
    let state = initDerivSessionState(cfg);
    assert.equal(state.currentStake, 2); // 1x

    state = advanceDerivSessionState(state, cfg, 2);
    assert.equal(state.currentStake, 6); // 3x

    state = advanceDerivSessionState(state, cfg, 2);
    assert.equal(state.currentStake, 4); // 2x

    state = advanceDerivSessionState(state, cfg, 2);
    assert.equal(state.currentStake, 12); // 6x

    state = advanceDerivSessionState(state, cfg, 2);
    assert.equal(state.currentStake, 2); // wraps back to 1x

    state = advanceDerivSessionState(state, cfg, 2);
    assert.equal(state.currentStake, 6); // 3x
    state = advanceDerivSessionState(state, cfg, -6);
    assert.equal(state.currentStake, 2); // resets on loss
  });

  it('applies Fixed Stake strictly with constant initialStake', () => {
    const cfg = makeConfig({
      tradeType: 'OPTIONS',
      strategyId: 'opt_fixed_stake',
      initialStake: 5,
      size: 4, // should be ignored completely
      profitThreshold: 100,
      lossThreshold: 100,
    });
    let state = initDerivSessionState(cfg);
    state = advanceDerivSessionState(state, cfg, -5);
    assert.equal(state.currentStake, 5);
    state = advanceDerivSessionState(state, cfg, 4.75);
    assert.equal(state.currentStake, 5);
  });

  it('stops cleanly when Profit Threshold or Loss Threshold is hit and clamps remaining loss room', () => {
    const cfg = makeConfig({
      strategyId: 'accu_martingale',
      initialStake: 2,
      size: 3,
      profitThreshold: 10,
      lossThreshold: 5,
    });
    let state = initDerivSessionState(cfg);
    // Losing $2 leaves $3 loss room (< 2 * 3 = $6), so next stake clamps to $3
    state = advanceDerivSessionState(state, cfg, -2);
    assert.equal(state.currentStake, 3);
    assert.equal(state.stoppedReason, null);

    // Losing $3 brings sessionProfit to -$5 -> hits LOSS_THRESHOLD
    state = advanceDerivSessionState(state, cfg, -3);
    assert.equal(state.stoppedReason, 'LOSS_THRESHOLD');

    assert.equal(evaluateSessionThresholds(10, cfg), 'PROFIT_THRESHOLD');
    assert.equal(evaluateSessionThresholds(-10, cfg), 'LOSS_THRESHOLD');
    assert.equal(evaluateSessionThresholds(2.5, cfg), null);
  });
});

describe('Deriv API Discovery, Contract Verification & Safety Gates', () => {
  it('filters and sorts discovered Volatility Indices from Deriv active_symbols', () => {
    const assets = normalizeVolatilityAssets([
      { symbol: 'frxEURUSD', display_name: 'EUR/USD', market: 'forex', submarket: 'major_pairs' },
      {
        symbol: 'R_100',
        display_name: 'Volatility 100 Index',
        market: 'synthetic_index',
        submarket: 'random_index',
        pip: 0.01,
        exchange_is_open: 1,
      },
      {
        symbol: '1HZ10V',
        display_name: 'Volatility 10 (1s) Index',
        market: 'synthetic_index',
        submarket: 'random_index',
        pip: 0.01,
        exchange_is_open: 1,
      },
      {
        symbol: 'R_10',
        display_name: 'Volatility 10 Index',
        market: 'synthetic_index',
        submarket: 'random_index',
        pip: 0.001,
        exchange_is_open: 1,
      },
    ]);

    assert.deepEqual(
      assets.map((a) => a.symbol),
      ['1HZ10V', 'R_10', 'R_100']
    );
    assert.equal(assets[0].isOneSecond, true);
    assert.equal(assets[1].isOneSecond, false);
    assert.equal(assets[0].discoveredFromApi, true);

    // Fallback catalog includes all Continuous (1s) & standard Volatility Indices in order
    assert.deepEqual(
      FALLBACK_VOLATILITY_INDEX_ASSETS.map((a) => a.symbol),
      [
        '1HZ10V',
        '1HZ15V',
        '1HZ25V',
        '1HZ30V',
        '1HZ50V',
        '1HZ75V',
        '1HZ90V',
        '1HZ100V',
        'R_10',
        'R_25',
        'R_50',
        'R_75',
        'R_100',
      ]
    );

    const sortedApi = normalizeVolatilityAssets([
      { symbol: 'R_10', display_name: 'Volatility 10 Index', market: 'synthetic_index', submarket: 'random_index' },
      { symbol: '1HZ90V', display_name: 'Volatility 90 (1s) Index', market: 'synthetic_index', submarket: 'random_index' },
      { symbol: '1HZ15V', display_name: 'Volatility 15 (1s) Index', market: 'synthetic_index', submarket: 'random_index' },
      { symbol: '1HZ30V', display_name: 'Volatility 30 (1s) Index', market: 'synthetic_index', submarket: 'random_index' },
      { symbol: '1HZ100V', display_name: 'Volatility 100 (1s) Index', market: 'synthetic_index', submarket: 'random_index' },
    ]);
    assert.deepEqual(
      sortedApi.map((a) => a.symbol),
      ['1HZ15V', '1HZ30V', '1HZ90V', '1HZ100V', 'R_10']
    );
  });

  it('evaluates Accumulators growth rates & Options availability from contracts_for', () => {
    const accuOk = evaluateContractsForResponse({
      symbol: 'R_100',
      tradeType: 'ACCUMULATORS',
      growthRate: 0.03,
      contractsFor: {
        available: [
          {
            contract_type: 'ACCU',
            contract_category: 'accumulator',
            growth_rate_range: [0.01, 0.02, 0.03, 0.04, 0.05],
          },
          { contract_type: 'CALL', contract_category: 'callput' },
        ],
      },
    });
    assert.equal(accuOk.verified, true);
    assert.equal(accuOk.available, true);

    const accuUnsupportedRate = evaluateContractsForResponse({
      symbol: 'R_100',
      tradeType: 'ACCUMULATORS',
      growthRate: 0.05,
      contractsFor: {
        available: [
          {
            contract_type: 'ACCU',
            contract_category: 'accumulator',
            growth_rate_range: [0.01, 0.02],
          },
        ],
      },
    });
    assert.equal(accuUnsupportedRate.verified, true);
    assert.equal(accuUnsupportedRate.available, false);

    const optOk = evaluateContractsForResponse({
      symbol: '1HZ10V',
      tradeType: 'OPTIONS',
      contractsFor: {
        available: [{ contract_type: 'CALL' }, { contract_type: 'PUT' }],
      },
    });
    assert.equal(optOk.verified, true);
    assert.equal(optOk.available, true);
  });

  it('enforces DEMO default and blocks unverified contracts or unconfirmed REAL execution', () => {
    assert.equal(DEFAULT_DERIV_BOT_CONFIG.accountMode, 'DEMO');
    assert.equal(DEFAULT_DERIV_BOT_CONFIG.realConfirmed, false);

    const verifiedCheck: DerivContractCheckResult = {
      symbol: 'R_100',
      tradeType: 'ACCUMULATORS',
      verified: true,
      available: true,
      checking: false,
      source: 'DERIV_API',
      supportedGrowthRates: [0.01, 0.02, 0.03, 0.04, 0.05],
      supportedOptionTypes: [],
      message: 'Verified',
      checkedAt: Date.now(),
    };

    assert.equal(
      canStartDerivExecution({
        accountMode: 'DEMO',
        realConfirmed: false,
        contractCheck: verifiedCheck,
      }).allowed,
      true
    );

    assert.equal(
      canStartDerivExecution({
        accountMode: 'DEMO',
        realConfirmed: false,
        contractCheck: null,
      }).allowed,
      false
    );

    assert.equal(
      canStartDerivExecution({
        accountMode: 'REAL',
        realConfirmed: false,
        contractCheck: verifiedCheck,
        apiToken: 'real-tok',
      }).allowed,
      false
    );

    assert.equal(
      canStartDerivExecution({
        accountMode: 'REAL',
        realConfirmed: true,
        contractCheck: verifiedCheck,
        apiToken: '',
      }).allowed,
      false
    );

    assert.equal(
      canStartDerivExecution({
        accountMode: 'REAL',
        realConfirmed: true,
        contractCheck: verifiedCheck,
        apiToken: 'real-tok',
      }).allowed,
      true
    );
  });

  it('validates config bounds & strategy-tradeType consistency', () => {
    assert.equal(validateDerivBotConfig(DEFAULT_DERIV_BOT_CONFIG).valid, true);
    const bad = validateDerivBotConfig(
      makeConfig({
        tradeType: 'OPTIONS',
        strategyId: 'accu_martingale',
        initialStake: 0,
        accountMode: 'REAL',
        realConfirmed: false,
      })
    );
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.strategyId);
    assert.ok(bad.errors.initialStake);
    assert.ok(bad.errors.accountMode);
    assert.equal(getDerivStrategyTemplate('opt_fixed_stake').name, 'Fixed Stake');
  });
});
