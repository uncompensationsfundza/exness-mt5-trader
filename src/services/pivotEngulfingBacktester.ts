import {
  DEFAULT_PIVOT_ENGULFING_CONFIG,
  DEFAULT_XAUUSD_COST_SPEC,
  PivotEngulfingConfig,
  PivotEngulfingSignal,
  SignalDirection,
  SignalSummary,
  StrategyBar,
  StrategyTimeframe,
  TradingCostSpec,
  VALID_STRATEGY_TIMEFRAMES,
  evaluatePivotEngulfingStrategy,
} from './pivotEngulfingStrategy';

export interface BacktestOptions {
  initialCapitalUsd: number;
  riskPerTradePct: number;
  maxConcurrentTrades: number;
  minLotSize: number;
  maxLotSize: number;
  lotStep: number;
  config?: Partial<PivotEngulfingConfig>;
  costSpec?: Partial<TradingCostSpec>;
  trendBars?: StrategyBar[];
}

export interface BacktestTradeRecord {
  tradeId: number;
  signalBarIndex: number;
  entryBarIndex: number;
  exitBarIndex: number;
  entryTime: number;
  exitTime: number;
  direction: SignalDirection;
  lots: number;
  signalClosePrice: number;
  rawEntryBarOpen: number;
  filledEntryPrice: number;
  filledExitPrice: number;
  stopLoss: number;
  takeProfit: number;
  exitReason: 'TAKE_PROFIT' | 'STOP_LOSS' | 'END_OF_DATA';
  signalReason: string;
  grossPnlUsd: number;
  spreadCostUsd: number;
  slippageCostUsd: number;
  commissionCostUsd: number;
  totalCostUsd: number;
  netPnlUsd: number;
  netRMultiple: number;
}

export interface BacktestMetrics {
  symbol: string;
  timeframe: string;
  barsTested: number;
  initialCapitalUsd: number;
  finalEquityUsd: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  expectancyUsd: number;
  expectancyR: number;
  grossProfitBeforeCostsUsd: number;
  totalSpreadCostUsd: number;
  totalSlippageCostUsd: number;
  totalCommissionCostUsd: number;
  totalTradingCostsUsd: number;
  netProfitUsd: number;
  netReturnPct: number;
  avgWinUsd: number;
  avgLossUsd: number;
  signalSummary: SignalSummary;
}

export interface BacktestReport {
  metrics: BacktestMetrics;
  trades: BacktestTradeRecord[];
  signals: PivotEngulfingSignal[];
  equityCurve: number[];
}

export const DEFAULT_BACKTEST_OPTIONS: BacktestOptions = {
  initialCapitalUsd: 10000,
  riskPerTradePct: 1.0,
  maxConcurrentTrades: 1,
  minLotSize: 0.01,
  maxLotSize: 5.0,
  lotStep: 0.01,
};

function roundToStep(value: number, step: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, value));
  const steps = Math.floor(clamped / step + 1e-9);
  const rounded = Math.max(min, Math.min(max, steps * step));
  return Math.round(rounded * 10000) / 10000;
}

interface ActiveBacktestPosition {
  tradeId: number;
  signalBarIndex: number;
  entryBarIndex: number;
  entryTime: number;
  direction: SignalDirection;
  lots: number;
  signalClosePrice: number;
  rawEntryBarOpen: number;
  filledEntryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskUsdPlanned: number;
  signalReason: string;
}

/**
 * Runs an isolated, zero-lookahead historical backtest on closed candles using
 * Bid-chart OHLC bars and explicit spread, slippage, and round-trip commission.
 */
export function runPivotEngulfingBacktest(
  symbol: string,
  timeframe: string,
  bars: StrategyBar[],
  optionsOverrides: Partial<BacktestOptions> = {}
): BacktestReport {
  const inferredEntryTf: StrategyTimeframe = (VALID_STRATEGY_TIMEFRAMES as readonly string[]).includes(
    timeframe.toUpperCase()
  )
    ? (timeframe.toUpperCase() as StrategyTimeframe)
    : DEFAULT_PIVOT_ENGULFING_CONFIG.entryTimeframe;

  const options: BacktestOptions = {
    ...DEFAULT_BACKTEST_OPTIONS,
    ...optionsOverrides,
    riskPerTradePct:
      optionsOverrides.riskPerTradePct ??
      optionsOverrides.config?.riskPerTradePct ??
      DEFAULT_BACKTEST_OPTIONS.riskPerTradePct,
  };
  const strategyConfig: PivotEngulfingConfig = {
    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
    entryTimeframe: inferredEntryTf,
    trendTimeframe: optionsOverrides.config?.trendTimeframe ?? inferredEntryTf,
    ...options.config,
    // In historical simulation, evaluate all closed bars up to n-2 so bar[i+1] always exists for next-bar entry
    assumeLatestCandleForming: options.config?.assumeLatestCandleForming ?? true,
  };
  const costSpec: TradingCostSpec = {
    ...DEFAULT_XAUUSD_COST_SPEC,
    ...options.costSpec,
  };

  const evalResult = evaluatePivotEngulfingStrategy(bars, strategyConfig, costSpec, {
    symbol,
    trendBars: options.trendBars,
  });
  const signalByBar = new Map<number, PivotEngulfingSignal>();
  for (const sig of evalResult.signals) {
    if (sig.executable) {
      signalByBar.set(sig.barIndex, sig);
    }
  }

  const spreadPrice = costSpec.spreadPips * costSpec.pipSize;
  const slipPrice = costSpec.slippagePipsPerSide * costSpec.pipSize;

  let cashEquity = options.initialCapitalUsd;
  let peakEquity = options.initialCapitalUsd;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;

  let nextTradeId = 1;
  const openPositions: ActiveBacktestPosition[] = [];
  const closedTrades: BacktestTradeRecord[] = [];
  const equityCurve: number[] = [];

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];

    // 1. Enter pending signal from closed bar (i - 1) at bar[i].open
    const prevSignal = signalByBar.get(i - 1);
    if (
      prevSignal &&
      prevSignal.direction &&
      prevSignal.stopLoss !== null &&
      prevSignal.takeProfit !== null &&
      bar.isClosed !== false &&
      openPositions.length < options.maxConcurrentTrades
    ) {
      const sl = prevSignal.stopLoss;
      const tp = prevSignal.takeProfit;
      const isBuy = prevSignal.direction === 'BUY';

      // MT5 Bid-chart execution: BUY fills at Ask + slip; SELL fills at Bid - slip
      const filledEntry = isBuy
        ? bar.open + spreadPrice + slipPrice
        : bar.open - slipPrice;

      const validEntryVsSlTp = isBuy
        ? filledEntry > sl && tp > filledEntry
        : filledEntry < sl && tp < filledEntry;

      if (validEntryVsSlTp) {
        const stopDistance = isBuy ? filledEntry - sl : sl - filledEntry;
        const riskBudgetUsd = (cashEquity * options.riskPerTradePct) / 100;
        const dollarRiskPerLot = stopDistance * costSpec.contractSize;
        const rawLots = dollarRiskPerLot > 0 ? riskBudgetUsd / dollarRiskPerLot : options.minLotSize;
        const lots = roundToStep(
          rawLots,
          options.lotStep,
          options.minLotSize,
          options.maxLotSize
        );
        const riskUsdPlanned = stopDistance * lots * costSpec.contractSize;

        openPositions.push({
          tradeId: nextTradeId++,
          signalBarIndex: prevSignal.barIndex,
          entryBarIndex: i,
          entryTime: bar.time,
          direction: prevSignal.direction,
          lots,
          signalClosePrice: prevSignal.referenceEntryPrice ?? bars[i - 1].close,
          rawEntryBarOpen: bar.open,
          filledEntryPrice: filledEntry,
          stopLoss: sl,
          takeProfit: tp,
          riskUsdPlanned,
          signalReason: prevSignal.reason,
        });
      }
    }

    // 2. Check open positions against current bar's High/Low (conservative SL-first tie break)
    for (let pIdx = openPositions.length - 1; pIdx >= 0; pIdx--) {
      const pos = openPositions[pIdx];
      const isBuy = pos.direction === 'BUY';

      let exitReason: 'TAKE_PROFIT' | 'STOP_LOSS' | 'END_OF_DATA' | null = null;
      let rawMidExitRef = bar.close;

      if (isBuy) {
        const hitSl = bar.low <= pos.stopLoss;
        const hitTp = bar.high >= pos.takeProfit;
        if (hitSl) {
          exitReason = 'STOP_LOSS';
          rawMidExitRef = Math.min(bar.open, pos.stopLoss);
        } else if (hitTp) {
          exitReason = 'TAKE_PROFIT';
          rawMidExitRef = Math.max(bar.open, pos.takeProfit);
        }
      } else {
        // Short closes at Ask (= Bid bar + spread)
        const askHigh = bar.high + spreadPrice;
        const askLow = bar.low + spreadPrice;
        const hitSl = askHigh >= pos.stopLoss;
        const hitTp = askLow <= pos.takeProfit;
        if (hitSl) {
          exitReason = 'STOP_LOSS';
          rawMidExitRef = Math.max(bar.open + spreadPrice, pos.stopLoss);
        } else if (hitTp) {
          exitReason = 'TAKE_PROFIT';
          rawMidExitRef = Math.min(bar.open + spreadPrice, pos.takeProfit);
        }
      }

      if (i === bars.length - 1 && exitReason === null) {
        exitReason = 'END_OF_DATA';
        rawMidExitRef = isBuy ? bar.close : bar.close + spreadPrice;
      }

      if (exitReason) {
        const filledExit = isBuy
          ? rawMidExitRef - slipPrice
          : rawMidExitRef + slipPrice;

        const units = pos.lots * costSpec.contractSize;
        // Gross move from raw Bid open to un-slipped Bid target (excluding spread, slippage, commission)
        const grossMove = isBuy
          ? rawMidExitRef - pos.rawEntryBarOpen
          : pos.rawEntryBarOpen - (rawMidExitRef - spreadPrice);
        const grossPnlUsd = grossMove * units;

        const spreadCostUsd = spreadPrice * units;
        const slippageCostUsd = 2 * slipPrice * units;
        const commissionCostUsd = costSpec.commissionPerLotRoundTrip * pos.lots;
        const totalCostUsd = spreadCostUsd + slippageCostUsd + commissionCostUsd;

        const netMove = isBuy
          ? filledExit - pos.filledEntryPrice
          : pos.filledEntryPrice - filledExit;
        const netPnlUsd = netMove * units - commissionCostUsd;
        const netRMultiple = pos.riskUsdPlanned > 0 ? netPnlUsd / pos.riskUsdPlanned : 0;

        cashEquity += netPnlUsd;

        closedTrades.push({
          tradeId: pos.tradeId,
          signalBarIndex: pos.signalBarIndex,
          entryBarIndex: pos.entryBarIndex,
          exitBarIndex: i,
          entryTime: pos.entryTime,
          exitTime: bar.time,
          direction: pos.direction,
          lots: pos.lots,
          signalClosePrice: pos.signalClosePrice,
          rawEntryBarOpen: pos.rawEntryBarOpen,
          filledEntryPrice: pos.filledEntryPrice,
          filledExitPrice: filledExit,
          stopLoss: pos.stopLoss,
          takeProfit: pos.takeProfit,
          exitReason,
          signalReason: pos.signalReason,
          grossPnlUsd,
          spreadCostUsd,
          slippageCostUsd,
          commissionCostUsd,
          totalCostUsd,
          netPnlUsd,
          netRMultiple,
        });

        openPositions.splice(pIdx, 1);
      }
    }

    // 3. Mark-to-market open positions on current bar close for drawdown accuracy
    let floatingUsd = 0;
    for (const pos of openPositions) {
      const units = pos.lots * costSpec.contractSize;
      if (pos.direction === 'BUY') {
        floatingUsd += (bar.close - pos.filledEntryPrice) * units;
      } else {
        floatingUsd += (pos.filledEntryPrice - (bar.close + spreadPrice)) * units;
      }
    }
    const mtmEquity = cashEquity + floatingUsd;
    equityCurve.push(mtmEquity);

    if (mtmEquity > peakEquity) {
      peakEquity = mtmEquity;
    }
    const ddUsd = peakEquity - mtmEquity;
    const ddPct = peakEquity > 0 ? (ddUsd / peakEquity) * 100 : 0;
    if (ddUsd > maxDrawdownUsd) {
      maxDrawdownUsd = ddUsd;
    }
    if (ddPct > maxDrawdownPct) {
      maxDrawdownPct = ddPct;
    }
  }

  let wins = 0;
  let losses = 0;
  let grossWinningNetUsd = 0;
  let grossLosingNetUsdAbs = 0;
  let grossProfitBeforeCostsUsd = 0;
  let totalSpreadCostUsd = 0;
  let totalSlippageCostUsd = 0;
  let totalCommissionCostUsd = 0;
  let totalNetPnlUsd = 0;
  let totalNetR = 0;

  for (const t of closedTrades) {
    if (t.netPnlUsd > 0) {
      wins += 1;
      grossWinningNetUsd += t.netPnlUsd;
    } else {
      losses += 1;
      grossLosingNetUsdAbs += Math.abs(t.netPnlUsd);
    }
    grossProfitBeforeCostsUsd += t.grossPnlUsd;
    totalSpreadCostUsd += t.spreadCostUsd;
    totalSlippageCostUsd += t.slippageCostUsd;
    totalCommissionCostUsd += t.commissionCostUsd;
    totalNetPnlUsd += t.netPnlUsd;
    totalNetR += t.netRMultiple;
  }

  const totalTrades = closedTrades.length;
  const winRatePct = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
  const profitFactor =
    grossLosingNetUsdAbs > 0
      ? grossWinningNetUsd / grossLosingNetUsdAbs
      : grossWinningNetUsd > 0
        ? Infinity
        : 0;
  const avgWinUsd = wins > 0 ? grossWinningNetUsd / wins : 0;
  const avgLossUsd = losses > 0 ? grossLosingNetUsdAbs / losses : 0;
  const expectancyUsd = totalTrades > 0 ? totalNetPnlUsd / totalTrades : 0;
  const expectancyR = totalTrades > 0 ? totalNetR / totalTrades : 0;
  const totalTradingCostsUsd =
    totalSpreadCostUsd + totalSlippageCostUsd + totalCommissionCostUsd;
  const netReturnPct =
    options.initialCapitalUsd > 0
      ? (totalNetPnlUsd / options.initialCapitalUsd) * 100
      : 0;

  return {
    metrics: {
      symbol,
      timeframe,
      barsTested: bars.length,
      initialCapitalUsd: options.initialCapitalUsd,
      finalEquityUsd: cashEquity,
      totalTrades,
      wins,
      losses,
      winRatePct,
      profitFactor,
      maxDrawdownUsd,
      maxDrawdownPct,
      expectancyUsd,
      expectancyR,
      grossProfitBeforeCostsUsd,
      totalSpreadCostUsd,
      totalSlippageCostUsd,
      totalCommissionCostUsd,
      totalTradingCostsUsd,
      netProfitUsd: totalNetPnlUsd,
      netReturnPct,
      avgWinUsd,
      avgLossUsd,
      signalSummary: evalResult.summary,
    },
    trades: closedTrades,
    signals: evalResult.signals,
    equityCurve,
  };
}
