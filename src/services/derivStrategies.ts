import {
  DerivBotConfig,
  DerivGrowthRate,
  DerivOptionContractType,
  DerivOptionDirectionMode,
  DerivRelevantField,
  DerivSessionState,
  DerivStrategyId,
  DerivStrategyTemplate,
  DerivTickPoint,
  DerivTradeType,
} from '../types/deriv';

export const DERIV_GROWTH_RATES: readonly DerivGrowthRate[] = [0.01, 0.02, 0.03, 0.04, 0.05];

export const SEQUENCE_1_3_2_6 = [1, 3, 2, 6] as const;

export const DERIV_STRATEGY_TEMPLATES: readonly DerivStrategyTemplate[] = [
  // === ACCUMULATORS (6 strategies) ===
  {
    id: 'accu_martingale',
    tradeType: 'ACCUMULATORS',
    name: 'Martingale',
    shortTag: 'Negative progression',
    description:
      'Compounds tick-by-tick within the barrier range and multiplies the next stake after a barrier knockout to recover drawdowns on the next win.',
    stakingRuleSummary: 'After loss: stake × Size · After win: reset to Initial stake',
    sizeRole: 'multiplier',
    sizeLabel: 'Size',
    sizeHelperText: 'Stake multiplier after a loss (1× keeps stake flat; e.g., 2× doubles after a loss).',
    relevantFields: [
      'initialStake',
      'growthRate',
      'profitThreshold',
      'lossThreshold',
      'size',
      'sellCondition',
      'takeProfit',
    ],
  },
  {
    id: 'accu_dalembert',
    tradeType: 'ACCUMULATORS',
    name: "D'Alembert",
    shortTag: 'Linear negative step',
    description:
      'Controlled Accumulator recovery that increases stake linearly by Size units after a loss and steps down by Size units after a win.',
    stakingRuleSummary: 'After loss: + Size base units · After win: − Size base units (min Initial stake)',
    sizeRole: 'unit_step',
    sizeLabel: 'Size',
    sizeHelperText: 'Base stake units added after a loss and subtracted after a win.',
    relevantFields: [
      'initialStake',
      'growthRate',
      'profitThreshold',
      'lossThreshold',
      'size',
      'sellCondition',
      'takeProfit',
    ],
  },
  {
    id: 'accu_oscars_grind',
    tradeType: 'ACCUMULATORS',
    name: "Oscar's Grind",
    shortTag: 'Conservative grind',
    description:
      'Holds the same stake after an Accumulator knockout and adds 1 base unit after a win until the cycle reaches +1 base unit of net profit.',
    stakingRuleSummary: 'After loss: hold stake · After win: +1 unit (capped to close cycle at +1 unit) · Cycle win resets',
    relevantFields: [
      'initialStake',
      'growthRate',
      'profitThreshold',
      'lossThreshold',
      'sellCondition',
      'takeProfit',
    ],
  },
  {
    id: 'accu_reverse_martingale',
    tradeType: 'ACCUMULATORS',
    name: 'Reverse Martingale',
    shortTag: 'Positive progression',
    description:
      'Multiplies your Accumulator stake by Size on winning streaks and resets immediately to Initial stake on any knockout.',
    stakingRuleSummary: 'After win: stake × Size · After loss: reset to Initial stake',
    sizeRole: 'multiplier',
    sizeLabel: 'Size',
    sizeHelperText: 'Stake multiplier applied after a winning Take Profit exit.',
    relevantFields: [
      'initialStake',
      'growthRate',
      'profitThreshold',
      'lossThreshold',
      'size',
      'sellCondition',
      'takeProfit',
    ],
  },
  {
    id: 'accu_reverse_dalembert',
    tradeType: 'ACCUMULATORS',
    name: "Reverse D'Alembert",
    shortTag: 'Linear positive step',
    description:
      'Steps Accumulator stake up by Size base units following winning exits and scales back by Size base units when knocked out.',
    stakingRuleSummary: 'After win: + Size base units · After loss: − Size base units (min Initial stake)',
    sizeRole: 'unit_step',
    sizeLabel: 'Size',
    sizeHelperText: 'Base stake units added after a win and subtracted after a loss.',
    relevantFields: [
      'initialStake',
      'growthRate',
      'profitThreshold',
      'lossThreshold',
      'size',
      'sellCondition',
      'takeProfit',
    ],
  },
  {
    id: 'accu_1_3_2_6',
    tradeType: 'ACCUMULATORS',
    name: '1-3-2-6',
    shortTag: '4-step sequence',
    description:
      'Follows the fixed positive unit sequence (1 → 3 → 2 → 6 × Initial stake) across consecutive Accumulator Take Profit hits.',
    stakingRuleSummary: 'On win: advance 1 → 3 → 2 → 6 · On loss or after step 6: reset to 1 × Initial stake',
    relevantFields: [
      'initialStake',
      'growthRate',
      'profitThreshold',
      'lossThreshold',
      'sellCondition',
      'takeProfit',
    ],
  },

  // === OPTIONS (7 strategies) ===
  {
    id: 'opt_martingale',
    tradeType: 'OPTIONS',
    name: 'Martingale',
    shortTag: 'Negative progression',
    description:
      'Multiplies the Options contract stake by Size after each loss and returns to Initial stake after a winning contract.',
    stakingRuleSummary: 'After loss: stake × Size · After win: reset to Initial stake',
    sizeRole: 'multiplier',
    sizeLabel: 'Size',
    sizeHelperText: 'Stake multiplier after a losing contract (1× keeps stake flat; e.g., 2× doubles on loss).',
    relevantFields: [
      'initialStake',
      'profitThreshold',
      'lossThreshold',
      'size',
      'optionContractType',
      'duration',
    ],
  },
  {
    id: 'opt_dalembert',
    tradeType: 'OPTIONS',
    name: "D'Alembert",
    shortTag: 'Linear negative step',
    description:
      'Increases Options stake by Size base units on a loss and reduces it by Size base units on a win, floored at Initial stake.',
    stakingRuleSummary: 'After loss: + Size base units · After win: − Size base units (min Initial stake)',
    sizeRole: 'unit_step',
    sizeLabel: 'Size',
    sizeHelperText: 'Base stake units added on loss and deducted on win.',
    relevantFields: [
      'initialStake',
      'profitThreshold',
      'lossThreshold',
      'size',
      'optionContractType',
      'duration',
    ],
  },
  {
    id: 'opt_oscars_grind',
    tradeType: 'OPTIONS',
    name: "Oscar's Grind",
    shortTag: 'Conservative grind',
    description:
      'Aims for +1 base unit net profit per cycle on Options: holds stake steady on losses and steps up by 1 unit after wins until cycle target is reached.',
    stakingRuleSummary: 'After loss: hold stake · After win: +1 unit capped at +1 unit cycle profit · Reset on cycle win',
    relevantFields: [
      'initialStake',
      'profitThreshold',
      'lossThreshold',
      'optionContractType',
      'duration',
    ],
  },
  {
    id: 'opt_reverse_martingale',
    tradeType: 'OPTIONS',
    name: 'Reverse Martingale',
    shortTag: 'Positive progression',
    description:
      'Compounds winning Options trades by multiplying stake by Size on wins and snapping back to Initial stake after any loss.',
    stakingRuleSummary: 'After win: stake × Size · After loss: reset to Initial stake',
    sizeRole: 'multiplier',
    sizeLabel: 'Size',
    sizeHelperText: 'Stake multiplier applied after a winning Options contract.',
    relevantFields: [
      'initialStake',
      'profitThreshold',
      'lossThreshold',
      'size',
      'optionContractType',
      'duration',
    ],
  },
  {
    id: 'opt_reverse_dalembert',
    tradeType: 'OPTIONS',
    name: "Reverse D'Alembert",
    shortTag: 'Linear positive step',
    description:
      'Increases Options stake by Size base units after a win and reduces by Size base units after a loss while riding momentum.',
    stakingRuleSummary: 'After win: + Size base units · After loss: − Size base units (min Initial stake)',
    sizeRole: 'unit_step',
    sizeLabel: 'Size',
    sizeHelperText: 'Base stake units added after a win and deducted after a loss.',
    relevantFields: [
      'initialStake',
      'profitThreshold',
      'lossThreshold',
      'size',
      'optionContractType',
      'duration',
    ],
  },
  {
    id: 'opt_1_3_2_6',
    tradeType: 'OPTIONS',
    name: '1-3-2-6',
    shortTag: '4-step sequence',
    description:
      'Scales winning Options contracts strictly along the 1 → 3 → 2 → 6 unit progression and resets to 1 unit on a loss or cycle finish.',
    stakingRuleSummary: 'On win: advance 1 → 3 → 2 → 6 · On loss or after step 6: reset to 1 × Initial stake',
    relevantFields: [
      'initialStake',
      'profitThreshold',
      'lossThreshold',
      'optionContractType',
      'duration',
    ],
  },
  {
    id: 'opt_fixed_stake',
    tradeType: 'OPTIONS',
    name: 'Fixed Stake',
    shortTag: 'Constant unit',
    description:
      'Executes every Options contract using your exact Initial stake without progressive scaling, respecting Profit and Loss thresholds.',
    stakingRuleSummary: 'Every trade uses exact Initial stake (no progressive scaling)',
    relevantFields: [
      'initialStake',
      'profitThreshold',
      'lossThreshold',
      'optionContractType',
      'duration',
    ],
  },
];

export const DEFAULT_DERIV_BOT_CONFIG: DerivBotConfig = {
  tradeType: 'ACCUMULATORS',
  strategyId: 'accu_martingale',
  symbol: 'R_100',
  initialStake: 1,
  growthRate: 0.01,
  profitThreshold: 10,
  lossThreshold: 10,
  size: 1,
  sellCondition: 'TAKE_PROFIT',
  takeProfit: 2,
  optionContractType: 'CALL_PUT',
  optionDirectionMode: 'TREND_FOLLOW',
  optionDigitBarrier: 4,
  duration: 5,
  durationUnit: 't',
  accountMode: 'DEMO',
  realConfirmed: false,
  appId: '1089',
  apiToken: '',
};

export function getDefaultDirectionForOptionType(
  optionType: DerivOptionContractType
): DerivOptionDirectionMode {
  if (optionType === 'EVEN_ODD') return 'EVEN';
  if (optionType === 'OVER_UNDER') return 'OVER';
  return 'TREND_FOLLOW';
}

export function normalizeOptionDirectionMode(
  optionType: DerivOptionContractType,
  mode?: DerivOptionDirectionMode
): DerivOptionDirectionMode {
  if (optionType === 'CALL_PUT') {
    if (mode === 'RISE' || mode === 'FALL' || mode === 'TREND_FOLLOW') return mode;
    return 'TREND_FOLLOW';
  }
  if (optionType === 'EVEN_ODD') {
    if (mode === 'EVEN' || mode === 'ODD' || mode === 'ALTERNATE') return mode;
    return 'EVEN';
  }
  if (mode === 'OVER' || mode === 'UNDER') return mode;
  return 'OVER';
}

export function getStrategiesForTradeType(tradeType: DerivTradeType): DerivStrategyTemplate[] {
  return DERIV_STRATEGY_TEMPLATES.filter((template) => template.tradeType === tradeType);
}

export function getDerivStrategyTemplate(strategyId: string): DerivStrategyTemplate {
  return (
    DERIV_STRATEGY_TEMPLATES.find((template) => template.id === strategyId) ??
    DERIV_STRATEGY_TEMPLATES[0]
  );
}

export function getDefaultStrategyForTradeType(tradeType: DerivTradeType): DerivStrategyId {
  return tradeType === 'ACCUMULATORS' ? 'accu_martingale' : 'opt_martingale';
}

export function mapStrategyAcrossTradeType(
  currentStrategyId: DerivStrategyId,
  targetTradeType: DerivTradeType
): DerivStrategyId {
  const current = getDerivStrategyTemplate(currentStrategyId);
  if (current.tradeType === targetTradeType) return current.id;

  const baseKey = current.id.replace(/^(accu_|opt_)/, '');
  const matching = DERIV_STRATEGY_TEMPLATES.find(
    (item) => item.tradeType === targetTradeType && item.id.endsWith(`_${baseKey}`)
  );
  return matching ? matching.id : getDefaultStrategyForTradeType(targetTradeType);
}

export function isFieldRelevantForStrategy(
  strategyId: DerivStrategyId,
  field: DerivRelevantField
): boolean {
  const template = getDerivStrategyTemplate(strategyId);
  return template.relevantFields.includes(field);
}

export function roundUsd(value: number): number {
  return Math.round(Math.max(0.01, value) * 100) / 100;
}

export function initDerivSessionState(config: DerivBotConfig): DerivSessionState {
  const safeInitial = roundUsd(config.initialStake || 1);
  return {
    strategyId: config.strategyId,
    tradeType: config.tradeType,
    initialStake: safeInitial,
    currentStake: safeInitial,
    stepIndex: 0,
    oscarUnitBalance: 0,
    oscarUnitStake: 1,
    consecutiveWins: 0,
    consecutiveLosses: 0,
    totalTrades: 0,
    wins: 0,
    losses: 0,
    sessionProfit: 0,
    stoppedReason: null,
  };
}

export function evaluateSessionThresholds(
  sessionProfit: number,
  config: Pick<DerivBotConfig, 'profitThreshold' | 'lossThreshold'>
): 'PROFIT_THRESHOLD' | 'LOSS_THRESHOLD' | null {
  if (config.profitThreshold > 0 && sessionProfit >= config.profitThreshold - 1e-9) {
    return 'PROFIT_THRESHOLD';
  }
  if (config.lossThreshold > 0 && sessionProfit <= -Math.abs(config.lossThreshold) + 1e-9) {
    return 'LOSS_THRESHOLD';
  }
  return null;
}

export function advanceDerivSessionState(
  prev: DerivSessionState,
  config: DerivBotConfig,
  tradeProfit: number
): DerivSessionState {
  const won = tradeProfit > 0;
  const baseStake = roundUsd(config.initialStake || prev.initialStake || 1);
  const safeSize = Number.isFinite(config.size) && config.size > 0 ? config.size : 1;
  const nextSessionProfit = Math.round((prev.sessionProfit + tradeProfit) * 100) / 100;

  let nextStake = prev.currentStake;
  let nextStepIndex = prev.stepIndex;
  let nextOscarBalance = prev.oscarUnitBalance;
  let nextOscarUnits = prev.oscarUnitStake;

  switch (config.strategyId) {
    case 'accu_martingale':
    case 'opt_martingale': {
      nextStake = won ? baseStake : roundUsd(prev.currentStake * safeSize);
      break;
    }

    case 'accu_reverse_martingale':
    case 'opt_reverse_martingale': {
      nextStake = won ? roundUsd(prev.currentStake * safeSize) : baseStake;
      break;
    }

    case 'accu_dalembert':
    case 'opt_dalembert': {
      const stepDelta = roundUsd(baseStake * safeSize);
      nextStake = won
        ? Math.max(baseStake, roundUsd(prev.currentStake - stepDelta))
        : roundUsd(prev.currentStake + stepDelta);
      break;
    }

    case 'accu_reverse_dalembert':
    case 'opt_reverse_dalembert': {
      const stepDelta = roundUsd(baseStake * safeSize);
      nextStake = won
        ? roundUsd(prev.currentStake + stepDelta)
        : Math.max(baseStake, roundUsd(prev.currentStake - stepDelta));
      break;
    }

    case 'accu_oscars_grind':
    case 'opt_oscars_grind': {
      const unitDelta = tradeProfit / baseStake;
      nextOscarBalance = Math.round((prev.oscarUnitBalance + unitDelta) * 1000) / 1000;
      if (!won) {
        // Oscar's Grind holds the same stake after a loss
        nextOscarUnits = Math.max(1, prev.oscarUnitStake);
      } else if (nextOscarBalance >= 1 - 1e-6) {
        // Cycle goal (+1 unit) achieved: reset cycle back to 1 unit
        nextOscarBalance = 0;
        nextOscarUnits = 1;
      } else {
        // Step up by 1 unit on win, capped so a win finishes the cycle right at +1 unit
        const unitsNeededToGoal = Math.max(1, Math.ceil(1 - nextOscarBalance));
        nextOscarUnits = Math.min(prev.oscarUnitStake + 1, unitsNeededToGoal);
      }
      nextStake = roundUsd(baseStake * nextOscarUnits);
      break;
    }

    case 'accu_1_3_2_6':
    case 'opt_1_3_2_6': {
      if (!won) {
        nextStepIndex = 0;
      } else {
        nextStepIndex = (prev.stepIndex + 1) % SEQUENCE_1_3_2_6.length;
      }
      nextStake = roundUsd(baseStake * SEQUENCE_1_3_2_6[nextStepIndex]);
      break;
    }

    case 'opt_fixed_stake':
    default: {
      nextStake = baseStake;
      break;
    }
  }

  // Clamp progressive stake so a single next trade never exceeds remaining loss room if lossThreshold > 0
  if (config.lossThreshold > 0) {
    const remainingLossRoom = Math.max(baseStake, config.lossThreshold + nextSessionProfit);
    if (nextStake > remainingLossRoom) {
      nextStake = roundUsd(remainingLossRoom);
    }
  }

  const stoppedReason = evaluateSessionThresholds(nextSessionProfit, config);

  return {
    strategyId: config.strategyId,
    tradeType: config.tradeType,
    initialStake: baseStake,
    currentStake: roundUsd(nextStake),
    stepIndex: nextStepIndex,
    oscarUnitBalance: nextOscarBalance,
    oscarUnitStake: nextOscarUnits,
    consecutiveWins: won ? prev.consecutiveWins + 1 : 0,
    consecutiveLosses: won ? 0 : prev.consecutiveLosses + 1,
    totalTrades: prev.totalTrades + 1,
    wins: prev.wins + (won ? 1 : 0),
    losses: prev.losses + (won ? 0 : 1),
    sessionProfit: nextSessionProfit,
    stoppedReason,
  };
}

export interface OptionContractSelection {
  contractType: 'CALL' | 'PUT' | 'DIGITEVEN' | 'DIGITODD' | 'DIGITOVER' | 'DIGITUNDER';
  barrier?: string;
}

export function resolveOptionContractSelection(params: {
  optionContractType: DerivOptionContractType;
  optionDirectionMode?: DerivOptionDirectionMode;
  optionDigitBarrier?: number;
  recentTicks?: DerivTickPoint[];
  tradeCount?: number;
  supportedOptionTypes?: string[];
}): OptionContractSelection {
  const {
    optionContractType,
    optionDirectionMode,
    optionDigitBarrier,
    recentTicks = [],
    tradeCount = 0,
    supportedOptionTypes = [],
  } = params;
  const mode = normalizeOptionDirectionMode(optionContractType, optionDirectionMode);

  if (optionContractType === 'EVEN_ODD') {
    const contractType =
      mode === 'ODD'
        ? 'DIGITODD'
        : mode === 'ALTERNATE'
        ? tradeCount % 2 === 0
          ? 'DIGITEVEN'
          : 'DIGITODD'
        : 'DIGITEVEN';
    return { contractType };
  }

  if (optionContractType === 'OVER_UNDER') {
    const contractType = mode === 'UNDER' ? 'DIGITUNDER' : 'DIGITOVER';
    const rawDigit = Number.isInteger(optionDigitBarrier) ? Number(optionDigitBarrier) : 4;
    const clampedDigit =
      contractType === 'DIGITOVER'
        ? Math.max(0, Math.min(8, rawDigit))
        : Math.max(1, Math.min(9, rawDigit));
    return {
      contractType,
      barrier: String(clampedDigit),
    };
  }

  // Rise / Fall (CALL / PUT)
  let picked: 'CALL' | 'PUT' = 'CALL';
  if (mode === 'FALL') {
    picked = 'PUT';
  } else if (mode === 'RISE') {
    picked = 'CALL';
  } else if (recentTicks.length >= 2) {
    const prevQuote = recentTicks[recentTicks.length - 2].quote;
    const lastQuote = recentTicks[recentTicks.length - 1].quote;
    picked = lastQuote >= prevQuote ? 'CALL' : 'PUT';
  }

  // Note: some symbols offer CALLE/PUTE ("Rise/Fall equal") or standard CALL/PUT.
  if (
    supportedOptionTypes.length > 0 &&
    !supportedOptionTypes.includes(picked) &&
    supportedOptionTypes.includes(`${picked}E`)
  ) {
    // Keep standard CALL/PUT if available; fallback handled in validation if neither is present
    return { contractType: picked };
  }

  return { contractType: picked };
}

export interface DerivProposalPayloadResult {
  supported: boolean;
  reason?: string;
  contractType?: string;
  payload?: Record<string, unknown>;
}

export function buildDerivProposalRequest(params: {
  config: DerivBotConfig;
  stake: number;
  currency?: string;
  recentTicks?: DerivTickPoint[];
  tradeCount?: number;
  supportedOptionTypes?: string[];
  supportedGrowthRates?: number[];
}): DerivProposalPayloadResult {
  const {
    config,
    stake,
    currency = 'USD',
    recentTicks = [],
    tradeCount = 0,
    supportedOptionTypes = [],
    supportedGrowthRates = [],
  } = params;

  const cleanAmount = roundUsd(stake);
  const symbol = config.symbol.trim();
  const cleanCurrency = (currency || 'USD').trim().toUpperCase();

  if (config.tradeType === 'ACCUMULATORS') {
    if (
      supportedGrowthRates.length > 0 &&
      !supportedGrowthRates.some((r) => Math.abs(r - config.growthRate) < 1e-4)
    ) {
      return {
        supported: false,
        reason: `Growth rate ${(config.growthRate * 100).toFixed(0)}% is not supported by ${symbol} on Deriv.`,
      };
    }

    const payload: Record<string, unknown> = {
      proposal: 1,
      amount: cleanAmount,
      basis: 'stake',
      contract_type: 'ACCU',
      currency: cleanCurrency,
      symbol,
      growth_rate: config.growthRate,
    };

    if (Number.isFinite(config.takeProfit) && config.takeProfit >= 0.5) {
      payload.limit_order = {
        take_profit: Number(config.takeProfit.toFixed(2)),
      };
    }

    return {
      supported: true,
      contractType: 'ACCU',
      payload,
    };
  }

  // OPTIONS
  const selection = resolveOptionContractSelection({
    optionContractType: config.optionContractType,
    optionDirectionMode: config.optionDirectionMode,
    optionDigitBarrier: config.optionDigitBarrier,
    recentTicks,
    tradeCount,
    supportedOptionTypes,
  });

  if (
    supportedOptionTypes.length > 0 &&
    !supportedOptionTypes.includes(selection.contractType)
  ) {
    return {
      supported: false,
      reason: `${selection.contractType} is not available for ${symbol} according to Deriv contracts_for.`,
    };
  }

  const payload: Record<string, unknown> = {
    proposal: 1,
    amount: cleanAmount,
    basis: 'stake',
    contract_type: selection.contractType,
    currency: cleanCurrency,
    symbol,
    duration: Math.max(1, Math.round(config.duration)),
    duration_unit: config.durationUnit,
  };

  if (selection.barrier !== undefined) {
    payload.barrier = selection.barrier;
  }

  return {
    supported: true,
    contractType: selection.contractType,
    payload,
  };
}

export interface DerivConfigValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof DerivBotConfig, string>>;
}

export function validateDerivBotConfig(config: DerivBotConfig): DerivConfigValidationResult {
  const errors: Partial<Record<keyof DerivBotConfig, string>> = {};
  const template = getDerivStrategyTemplate(config.strategyId);

  if (template.tradeType !== config.tradeType) {
    errors.strategyId = 'Selected strategy does not belong to the chosen trade type';
  }
  if (!config.symbol || !config.symbol.trim()) {
    errors.symbol = 'Select a Deriv Volatility Index asset';
  }
  if (!Number.isFinite(config.initialStake) || config.initialStake < 1 || config.initialStake > 50000) {
    errors.initialStake = 'Initial stake must be between $1 and $50,000 USD';
  }
  if (template.relevantFields.includes('growthRate')) {
    if (!DERIV_GROWTH_RATES.includes(config.growthRate)) {
      errors.growthRate = 'Growth rate must be 1%, 2%, 3%, 4%, or 5%';
    }
  }
  if (!Number.isFinite(config.profitThreshold) || config.profitThreshold < 1 || config.profitThreshold > 100000) {
    errors.profitThreshold = 'Profit threshold must be at least $1 USD';
  }
  if (!Number.isFinite(config.lossThreshold) || config.lossThreshold < 1 || config.lossThreshold > 100000) {
    errors.lossThreshold = 'Loss threshold must be at least $1 USD';
  }
  if (template.relevantFields.includes('size')) {
    if (!Number.isFinite(config.size) || config.size < 0.1 || config.size > 100) {
      errors.size = 'Size must be between 0.1 and 100';
    }
  }
  if (template.relevantFields.includes('takeProfit')) {
    if (!Number.isFinite(config.takeProfit) || config.takeProfit < 0.5 || config.takeProfit > 100000) {
      errors.takeProfit = 'Take Profit must be at least $0.50 USD';
    }
  }
  if (template.relevantFields.includes('duration')) {
    if (!Number.isFinite(config.duration) || !Number.isInteger(config.duration) || config.duration < 1 || config.duration > 300) {
      errors.duration = 'Duration must be a whole number between 1 and 300';
    }
    if (config.optionContractType === 'OVER_UNDER') {
      const barrier = config.optionDigitBarrier ?? 4;
      const dir = normalizeOptionDirectionMode('OVER_UNDER', config.optionDirectionMode);
      if (!Number.isInteger(barrier) || barrier < 0 || barrier > 9) {
        errors.optionDigitBarrier = 'Digit barrier must be an integer from 0 to 9';
      } else if (dir === 'OVER' && barrier > 8) {
        errors.optionDigitBarrier = 'DIGITOVER barrier must be between 0 and 8';
      } else if (dir === 'UNDER' && barrier < 1) {
        errors.optionDigitBarrier = 'DIGITUNDER barrier must be between 1 and 9';
      }
    }
  }
  if (config.accountMode === 'REAL' && !config.realConfirmed) {
    errors.accountMode = 'Explicit confirmation is required before enabling REAL Deriv trading';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}
