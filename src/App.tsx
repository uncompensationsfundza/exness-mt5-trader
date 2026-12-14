import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Link2,
  Maximize2,
  Minimize2,
  Minus,
  OctagonAlert,
  Pause,
  Play,
  RefreshCw,
  Rocket,
  Search,
  Settings as SettingsIcon,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Square,
  TrendingUp,
  User,
  Wallet,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { AboutView } from './components/AboutView';
import { BrokerConnectionModal } from './components/BrokerConnectionModal';
import { CandlestickChart } from './components/CandlestickChart';
import { UniversalBotMark } from './components/ExnessLogo';
import { HedgeMonitorPanel } from './components/HedgeMonitorPanel';
import { LogsView } from './components/LogsView';
import { MobileAppModal } from './components/MobileAppModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OpenTradesView } from './components/OpenTradesView';
import { RecoveryMonitorPanel } from './components/RecoveryMonitorPanel';
import { SettingsView } from './components/SettingsView';
import { Sidebar } from './components/Sidebar';
import { TrendPullbackDiagnosticsPanel } from './components/TrendPullbackDiagnosticsPanel';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import {
  INITIAL_LOGS,
  INITIAL_MARKETS,
  INITIAL_OPEN_TRADES,
  INITIAL_SETTINGS,
} from './data/initialMarketData';
import { MT5BridgeClient } from './services/bridgeClient';
import {
  browseForTerminalPath,
  buildSettingsSnapshotKey,
  flushPersistedSettingsOnUnload,
  loadPersistedSettings,
  PersistedSettingsPayload,
  savePersistedSettings,
} from './services/settingsClient';
import {
  DEFAULT_PIVOT_ENGULFING_CONFIG,
  evaluatePivotEngulfingForMarket,
  StrategyEvaluationResult,
  timeframeToSeconds,
  validatePivotEngulfingConfig,
} from './services/pivotEngulfingStrategy';
import {
  DEFAULT_TREND_PULLBACK_CONFIG,
  evaluateTrendPullbackForMarket,
  formatBrokerServerTime,
  formatBrokerUtcOffsetLabel,
  TrendPullbackEvaluationResult,
  validateTrendPullbackConfig,
} from './services/trendPullbackStrategy';
import {
  isMarketEligibleForCandleFetch,
  selectSymbolsForCandleRefresh,
} from './services/multiSymbolScanner';
import {
  APPROVED_INSTRUMENT_BASES,
  buildPrioritySymbolRequests,
  classifyMarketAvailability,
  isApprovedInstrumentSymbol,
  resolveApprovedInstrumentBase,
  resolveUniverseFromLiveSymbols,
  symbolsMatchCanonical,
} from './services/instrumentUniverse';
import {
  calculateOrderStopsFromPips,
  captureKillSwitchBaselineIfMissing,
  DEFAULT_EMERGENCY_EQUITY_STOP,
  DEFAULT_EQUITY_KILL_SWITCH,
  DEFAULT_FAST_PROFIT_PROTECTION,
  EMERGENCY_EQUITY_STOP_BANNER_TEXT,
  evaluateEmergencyEquityStop,
  evaluateEquityKillSwitch,
  evaluatePositionFastProfitProtection,
  isBotManagedTrade,
  PROFIT_TARGET_BANNER_TEXT,
  resetEmergencyEquityStopState,
  resetEquityKillSwitchState,
  SL_TP_MAX_PIPS,
  SL_TP_MIN_PIPS,
  triggerEmergencyEquityStopState,
  triggerEquityKillSwitchState,
  updateEquityGoalAndRearm,
  validateEmergencyEquityStopConfig,
  validateEquityKillSwitchConfig,
  validateFastProfitProtectionConfig,
  validateSlTpSettings,
} from './services/riskProtection';
import {
  assertOppositeDirection,
  BOT_AUTO_COMMENT,
  BOT_MANUAL_COMMENT,
  buildHedgeOrderComment,
  createDefaultImmediateHedgeConfig,
  evaluateBasketExitDecision,
  evaluateImmediateHedgeCandidates,
  getOppositeSide,
  isHedgeOrderComment,
  reconcileHedgeBaskets,
  validateImmediateHedgeConfig,
} from './services/immediateHedgeManager';
import {
  loadPersistedHedgeBasketsClient,
  savePersistedHedgeBasketsClient,
} from './services/hedgeBasketsClient';
import {
  buildRecoveryOrderComment,
  createDefaultAutomaticRecoveryConfig,
  evaluateRecoveryCandidates,
  evaluateRecoveryExitDecision,
  isRecoveryOrderComment,
  reconcileRecoveryBaskets,
  validateAutomaticRecoveryConfig,
} from './services/automaticRecoveryManager';
import {
  loadPersistedRecoveryBasketsClient,
  savePersistedRecoveryBasketsClient,
} from './services/recoveryBasketsClient';
import {
  collectKnownBotTicketSets,
  loadPersistedBotTradeRecords,
  PersistedBotTradeRecord,
  savePersistedBotTradeRecords,
  upsertPersistedBotTradeRecord,
} from './services/botTradeRegistry';
import { calculateCompliantLotSize, evaluateMarketStrategy } from './services/strategyEngine';
import {
  AccountInfo,
  ActivityLogItem,
  AutomaticRecoveryConfig,
  BridgeStatus,
  Candle,
  ClosedTrade,
  DataSourceMode,
  EmergencyEquityStopConfig,
  EquityKillSwitchConfig,
  FastProfitProtectionConfig,
  HedgeBasket,
  ImmediateHedgeConfig,
  MarketSymbol,
  MT5TerminalInfo,
  NavTab,
  OpenTrade,
  OrderSide,
  PivotEngulfingConfig,
  RecoveryBasket,
  RecoveryLegRecord,
  Timeframe,
  TradingMode,
  TradingSettings,
  TradingStrategy,
  TrendPullbackConfig,
} from './types/trading';

function evaluateSelectedStrategy(
  mkt: MarketSymbol,
  activeSettings: TradingSettings,
  activePivotConfig: PivotEngulfingConfig,
  trendCandlesMap: Record<string, Candle[]>,
  accountBalance: number,
  fallbackLots: number,
  activeTrendPullback: TrendPullbackConfig = DEFAULT_TREND_PULLBACK_CONFIG,
  bridgeServerTimeSec?: number
) {
  if (activeSettings.strategy === 'Trend-Pullback Confluence') {
    const tpRes = evaluateTrendPullbackForMarket(
      mkt,
      activeTrendPullback,
      accountBalance,
      fallbackLots,
      bridgeServerTimeSec
    );
    return {
      ...tpRes,
      tpPips: activeSettings.enableTakeProfit ? tpRes.tpPips : 0,
    };
  }
  if (activeSettings.strategy !== 'Pivot Engulfing') {
    const evalRes = evaluateMarketStrategy(mkt, activeSettings);
    return {
      ...evalRes,
      slPips: activeSettings.stopLossPips,
      tpPips: activeSettings.enableTakeProfit ? activeSettings.takeProfitPips : 0,
      lots: calculateCompliantLotSize(
        accountBalance,
        activeSettings.riskPerTrade,
        activeSettings.stopLossPips,
        mkt,
        fallbackLots
      ),
    };
  }
  const pivotRes = evaluatePivotEngulfingForMarket(
    mkt,
    activePivotConfig,
    trendCandlesMap[mkt.symbol],
    accountBalance,
    fallbackLots
  );
  return {
    ...pivotRes,
    tpPips: activeSettings.enableTakeProfit ? pivotRes.tpPips : 0,
  };
}

function computePivotCandleLimits(config: PivotEngulfingConfig): {
  entryLimit: number;
  trendLimit: number;
} {
  const trendWarmup =
    Math.max(
      config.fastEmaPeriod,
      config.slowEmaPeriod,
      config.smaTrendPeriod + config.smaSlopeLookback
    ) + 10;
  const entryWarmup = Math.max(config.atrPeriod + 1, config.volumeSmaPeriod) + 10;
  const entrySec = timeframeToSeconds(config.entryTimeframe);
  const trendSec = timeframeToSeconds(config.trendTimeframe);
  const ratio = trendSec > entrySec ? Math.ceil(trendSec / entrySec) : 1;
  const entryLimit = Math.min(
    600,
    Math.max(260, entryWarmup + 120, trendWarmup * Math.min(ratio, 4) + 20)
  );
  const trendLimit = Math.min(400, Math.max(160, trendWarmup + 60));
  return { entryLimit, trendLimit };
}

function computeTrendPullbackCandleLimit(config: TrendPullbackConfig): number {
  const indicatorWarmup = Math.max(
    config.emaPeriod + 2,
    config.macdSlowPeriod + config.macdSignalPeriod + 2,
    config.rsiPeriod + 3,
    config.atrPeriod + 2
  );
  return Math.min(500, Math.max(300, indicatorWarmup + 100));
}

function formatTimestamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}:${pad(d.getSeconds())}`;
}

function formatClock(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const absHours = Math.abs(offsetMin) / 60;
  const tzLabel = Number.isInteger(absHours) ? String(absHours) : absHours.toFixed(1);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} (Local GMT${sign}${tzLabel})`;
}

function calcSimTradeProfit(trade: OpenTrade, market: MarketSymbol): number {
  const currentPrice = trade.type === 'BUY' ? market.bid : market.ask;
  const priceDiff = trade.type === 'BUY' ? currentPrice - trade.entryPrice : trade.entryPrice - currentPrice;
  if (market.category === 'Metals') {
    return Number((priceDiff * trade.lots * 10).toFixed(2));
  }
  if (market.category === 'Forex') {
    return Number(((priceDiff / market.pipSize) * trade.lots * 10).toFixed(2));
  }
  return Number((priceDiff * trade.lots * Math.max(1, market.contractSize || 1)).toFixed(2));
}

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>('SIMULATION');
  const [bridgeStatus, setBridgeStatus] = useState<BridgeStatus | null>(null);
  const [bridgeModalOpen, setBridgeModalOpen] = useState(false);
  const [mobileModalOpen, setMobileModalOpen] = useState(false);
  const { isInstallable: isPwaInstallable } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [bridgeConnecting, setBridgeConnecting] = useState(false);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [mt5TerminalPath, setMt5TerminalPath] = useState<string>('');
  const [detectedTerminals, setDetectedTerminals] = useState<MT5TerminalInfo[]>([]);
  const [loadingTerminals, setLoadingTerminals] = useState<boolean>(false);

  const [scannerEnabled, setScannerEnabled] = useState(true);
  const [autoTrade, setAutoTrade] = useState(false);
  const [emergencyStopped, setEmergencyStopped] = useState(false);

  // DEMO is always default; switching to REAL requires explicit user confirmation
  const [accountMode, setAccountMode] = useState<'DEMO' | 'REAL'>('DEMO');
  const [realConfirmed, setRealConfirmed] = useState(false);
  const [showRealConfirmModal, setShowRealConfirmModal] = useState(false);

  // Simulated fallback state (explicitly labeled as SIMULATION when no bridge is connected)
  const [simBalance, setSimBalance] = useState<number>(34.59);
  const [liveAccount, setLiveAccount] = useState<AccountInfo | null>(null);

  const [markets, setMarkets] = useState<MarketSymbol[]>(INITIAL_MARKETS);
  const [totalAvailableSymbols, setTotalAvailableSymbols] = useState<number>(INITIAL_MARKETS.length);
  const [selectedSymbol, setSelectedSymbol] = useState<string>('XAUUSDm');
  const [openTrades, setOpenTrades] = useState<OpenTrade[]>(INITIAL_OPEN_TRADES);
  const [closedTrades, setClosedTrades] = useState<ClosedTrade[]>([]);
  const [logs, setLogs] = useState<ActivityLogItem[]>(INITIAL_LOGS);
  const [settings, setSettings] = useState<TradingSettings>(INITIAL_SETTINGS);
  const [pivotEngulfing, setPivotEngulfing] = useState<PivotEngulfingConfig>(() => ({
    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
    tradingSymbols: [...DEFAULT_PIVOT_ENGULFING_CONFIG.tradingSymbols],
  }));
  const [trendPullback, setTrendPullback] = useState<TrendPullbackConfig>(() => ({
    ...DEFAULT_TREND_PULLBACK_CONFIG,
    tradingSymbols: [...DEFAULT_TREND_PULLBACK_CONFIG.tradingSymbols],
  }));
  const [equityKillSwitch, setEquityKillSwitch] = useState<EquityKillSwitchConfig>(() => ({
    ...DEFAULT_EQUITY_KILL_SWITCH,
  }));
  const [emergencyEquityStop, setEmergencyEquityStop] = useState<EmergencyEquityStopConfig>(() => ({
    ...DEFAULT_EMERGENCY_EQUITY_STOP,
  }));
  const [inlineNextTarget, setInlineNextTarget] = useState<string>(
    String(DEFAULT_EQUITY_KILL_SWITCH.targetAmount)
  );
  const [fastProfitProtection, setFastProfitProtection] = useState<FastProfitProtectionConfig>(() => ({
    ...DEFAULT_FAST_PROFIT_PROTECTION,
  }));
  const [immediateHedge, setImmediateHedge] = useState<ImmediateHedgeConfig>(() =>
    createDefaultImmediateHedgeConfig()
  );
  const [hedgeBaskets, setHedgeBaskets] = useState<HedgeBasket[]>([]);
  const [hedgeAccountBlockedReason, setHedgeAccountBlockedReason] = useState<string | null>(null);
  const [automaticRecovery, setAutomaticRecovery] = useState<AutomaticRecoveryConfig>(() =>
    createDefaultAutomaticRecoveryConfig()
  );
  const [recoveryBaskets, setRecoveryBaskets] = useState<RecoveryBasket[]>([]);
  const [recoveryAccountBlockedReason, setRecoveryAccountBlockedReason] = useState<string | null>(
    null
  );
  const [showKillSwitchResetModal, setShowKillSwitchResetModal] = useState(false);
  const [pivotTrendCandles, setPivotTrendCandles] = useState<Record<string, Candle[]>>({});
  const [manualLots, setManualLots] = useState<number>(0.10);
  const [isScanning, setIsScanning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clockText, setClockText] = useState<string>('--:--:--');
  const [uptimeText, setUptimeText] = useState<string>('0h 00m');
  const [nextCheckSec, setNextCheckSec] = useState<number>(2);
  const [bridgeServerTimeSec, setBridgeServerTimeSec] = useState<number | undefined>(undefined);
  const [bridgeUtcOffsetSec, setBridgeUtcOffsetSec] = useState<number | undefined>(undefined);

  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [saveSettingsError, setSaveSettingsError] = useState<string | null>(null);

  const bridgeClientRef = useRef<MT5BridgeClient>(new MT5BridgeClient());
  const sessionStartedAtRef = useRef<number>(Date.now());
  const nextSimTradeIdRef = useRef<number>(3);
  const autoTickCounterRef = useRef<number>(0);
  const isPollingBridgeRef = useRef<boolean>(false);
  const isFastHedgeTickingRef = useRef<boolean>(false);
  const inFlightOrderKeysRef = useRef<Set<string>>(new Set());
  const inFlightProtectionTicketsRef = useRef<Set<number>>(new Set());
  const inFlightHedgeOriginalsRef = useRef<Set<number>>(new Set());
  const inFlightBasketCloseRef = useRef<Set<string>>(new Set());
  const inFlightRecoveryOriginalsRef = useRef<Set<number>>(new Set());
  const inFlightRecoveryCloseRef = useRef<Set<string>>(new Set());
  const positionFirstSeenMsRef = useRef<Map<number, number>>(new Map());
  const hedgeLogCooldownRef = useRef<Map<string, number>>(new Map());
  const recoveryLogCooldownRef = useRef<Map<string, number>>(new Map());
  const protectionCooldownRef = useRef<Map<string, number>>(new Map());
  const executeEquityGoalTargetActionRef = useRef<
    ((cfg: EquityKillSwitchConfig, equityAtTrigger: number) => Promise<void>) | null
  >(null);

  const hasHydratedSettingsRef = useRef<boolean>(false);
  const hasHydratedBasketsRef = useRef<boolean>(false);
  const hasHydratedRecoveryBasketsRef = useRef<boolean>(false);
  const lastSavedSnapshotRef = useRef<string>('');
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestPayloadRef = useRef<PersistedSettingsPayload | null>(null);
  const pendingUnsavedRef = useRef<boolean>(false);
  const selectedSymbolRef = useRef<string>(selectedSymbol);
  const mt5TerminalPathRef = useRef<string>(mt5TerminalPath);
  const settingsRef = useRef<TradingSettings>(settings);
  const pivotEngulfingRef = useRef<PivotEngulfingConfig>(pivotEngulfing);
  const trendPullbackRef = useRef<TrendPullbackConfig>(trendPullback);
  const equityKillSwitchRef = useRef<EquityKillSwitchConfig>(equityKillSwitch);
  const emergencyEquityStopRef = useRef<EmergencyEquityStopConfig>(emergencyEquityStop);
  const fastProfitProtectionRef = useRef<FastProfitProtectionConfig>(fastProfitProtection);
  const immediateHedgeRef = useRef<ImmediateHedgeConfig>(immediateHedge);
  const hedgeBasketsRef = useRef<HedgeBasket[]>(hedgeBaskets);
  const automaticRecoveryRef = useRef<AutomaticRecoveryConfig>(automaticRecovery);
  const recoveryBasketsRef = useRef<RecoveryBasket[]>(recoveryBaskets);
  const persistedBotTradesRef = useRef<PersistedBotTradeRecord[]>(loadPersistedBotTradeRecords());
  const pivotTrendCandlesRef = useRef<Record<string, Candle[]>>(pivotTrendCandles);
  const marketsRef = useRef<MarketSymbol[]>(markets);
  const openTradesRef = useRef<OpenTrade[]>(openTrades);
  const closedTradesRef = useRef<ClosedTrade[]>(closedTrades);
  const autoTradeRef = useRef<boolean>(autoTrade);
  const emergencyStoppedRef = useRef<boolean>(emergencyStopped);
  const scannerEnabledRef = useRef<boolean>(scannerEnabled);
  const manualLotsRef = useRef<number>(manualLots);
  const liveAccountRef = useRef<AccountInfo | null>(liveAccount);
  const dataSourceModeRef = useRef<DataSourceMode>(dataSourceMode);
  const accountModeRef = useRef<'DEMO' | 'REAL'>(accountMode);
  const realConfirmedRef = useRef<boolean>(realConfirmed);
  const bridgeConnectedRef = useRef<boolean>(Boolean(bridgeStatus?.mt5Connected));
  const simBalanceRef = useRef<number>(simBalance);
  const lastLoadedTimeframeRef = useRef<Timeframe>(settings.timeframe);
  const scannerCandleIdxRef = useRef<number>(0);
  const lastCandleErrorKeyRef = useRef<string>('');
  const lastUnavailableKeyRef = useRef<string>('');
  const positionMarketsRef = useRef<MarketSymbol[]>(INITIAL_MARKETS);
  const marketClosedHoldRef = useRef<
    Map<string, { lastTickTime: number; untilMs: number }>
  >(new Map());
  const brokerClockAnchorRef = useRef<{
    serverTimeSec: number;
    syncedAtMs: number;
    offsetSec?: number;
  } | null>(null);

  selectedSymbolRef.current = selectedSymbol;
  mt5TerminalPathRef.current = mt5TerminalPath;
  settingsRef.current = settings;
  pivotEngulfingRef.current = pivotEngulfing;
  trendPullbackRef.current = trendPullback;
  equityKillSwitchRef.current = equityKillSwitch;
  emergencyEquityStopRef.current = emergencyEquityStop;
  fastProfitProtectionRef.current = fastProfitProtection;
  immediateHedgeRef.current = immediateHedge;
  hedgeBasketsRef.current = hedgeBaskets;
  automaticRecoveryRef.current = automaticRecovery;
  recoveryBasketsRef.current = recoveryBaskets;
  pivotTrendCandlesRef.current = pivotTrendCandles;
  marketsRef.current = markets;
  openTradesRef.current = openTrades;
  closedTradesRef.current = closedTrades;
  autoTradeRef.current = autoTrade;
  emergencyStoppedRef.current = emergencyStopped;
  scannerEnabledRef.current = scannerEnabled;
  manualLotsRef.current = manualLots;
  liveAccountRef.current = liveAccount;
  dataSourceModeRef.current = dataSourceMode;
  accountModeRef.current = accountMode;
  realConfirmedRef.current = realConfirmed;
  bridgeConnectedRef.current = Boolean(bridgeStatus?.mt5Connected);
  simBalanceRef.current = simBalance;

  const recordBotTrade = useCallback((record: PersistedBotTradeRecord) => {
    const next = upsertPersistedBotTradeRecord(persistedBotTradesRef.current, record);
    persistedBotTradesRef.current = savePersistedBotTradeRecords(next);
  }, []);

  const getKnownBotTicketSets = useCallback(() => {
    return collectKnownBotTicketSets({
      persistedRecords: persistedBotTradesRef.current,
      hedgeBaskets: hedgeBasketsRef.current,
      recoveryBaskets: recoveryBasketsRef.current,
    });
  }, []);

  const appendLog = useCallback(
    (
      message: string,
      level: ActivityLogItem['level'] = 'info',
      iconType: ActivityLogItem['iconType'] = 'info'
    ) => {
      const now = new Date();
      setLogs((prev) => [
        {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatTimestamp(now),
          level,
          iconType,
          message,
        },
        ...prev.slice(0, 149),
      ]);
    },
    []
  );

  // Live Broker Server Time clock, session uptime, and next scan countdown
  useEffect(() => {
    const updateClock = () => {
      const anchor = brokerClockAnchorRef.current;
      if (dataSourceModeRef.current === 'LIVE_MT5' && bridgeConnectedRef.current && anchor) {
        const elapsedSec = Math.max(0, Math.floor((Date.now() - anchor.syncedAtMs) / 1000));
        const estimatedServerSec = anchor.serverTimeSec + elapsedSec;
        setClockText(
          `${formatBrokerServerTime(estimatedServerSec, true)} (Broker ${formatBrokerUtcOffsetLabel(
            anchor.offsetSec
          )})`
        );
      } else {
        setClockText(formatClock(new Date()));
      }

      const sessionSec = Math.max(0, Math.floor((Date.now() - sessionStartedAtRef.current) / 1000));
      const hrs = Math.floor(sessionSec / 3600);
      const mins = Math.floor((sessionSec % 3600) / 60);
      setUptimeText(`${hrs}h ${String(mins).padStart(2, '0')}m`);
      setNextCheckSec((prev) => (prev <= 1 ? 15 : prev - 1));
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  const activeMarket = useMemo(
    () => markets.find((m) => m.symbol === selectedSymbol) ?? markets[0],
    [markets, selectedSymbol]
  );

  // Prompt Fast Profit Protection evaluation on live MT5 positions (BUY & SELL, strategy-independent)
  const runLiveFastProfitProtection = useCallback(
    async (positions: OpenTrade[], liveMarkets: MarketSymbol[]) => {
      if (dataSourceModeRef.current !== 'LIVE_MT5' || !bridgeConnectedRef.current) return;
      if (emergencyStoppedRef.current) return;
      if (accountModeRef.current === 'REAL' && !realConfirmedRef.current) return;

      const cfg = fastProfitProtectionRef.current;
      if (!cfg.enableQuickTakeProfit && !cfg.enableTrailingProfit && !cfg.enableBreakEven) {
        return;
      }
      if (!validateFastProfitProtectionConfig(cfg).valid || positions.length === 0) {
        return;
      }

      const now = Date.now();
      for (const [k, expiresAt] of protectionCooldownRef.current.entries()) {
        if (expiresAt <= now) protectionCooldownRef.current.delete(k);
      }

      const hedgedLegTickets = new Set<number>();
      for (const b of hedgeBasketsRef.current) {
        if (b.status !== 'BASKET_CLOSED' && b.hedges.some((h) => h.isOpen)) {
          hedgedLegTickets.add(b.originalTicket);
          for (const h of b.hedges) {
            if (h.isOpen) hedgedLegTickets.add(h.ticket);
          }
        }
      }

      const recoveryLegTickets = new Set<number>();
      for (const rb of recoveryBasketsRef.current) {
        if (rb.status !== 'RECOVERY_CLOSED' && rb.legs.some((l) => l.isOpen)) {
          recoveryLegTickets.add(rb.originalTicket);
          for (const leg of rb.legs) {
            if (leg.isOpen) recoveryLegTickets.add(leg.ticket);
          }
        }
      }

      for (const trade of positions) {
        if (inFlightProtectionTicketsRef.current.has(trade.id)) continue;
        // Let Basket Management govern active hedged & recovery baskets rather than closing legs independently
        if (
          hedgedLegTickets.has(trade.id) ||
          isHedgeOrderComment(trade.comment) ||
          recoveryLegTickets.has(trade.id) ||
          isRecoveryOrderComment(trade.comment)
        ) {
          continue;
        }
        const market =
          liveMarkets.find((m) => m.symbol === trade.symbol) ||
          liveMarkets.find((m) => m.symbol.toLowerCase() === trade.symbol.toLowerCase());
        if (!market || market.bid <= 0 || market.ask <= 0) continue;

        const decision = evaluatePositionFastProfitProtection({
          trade,
          market,
          config: cfg,
        });

        if (decision.action === 'NOOP') continue;

        if (decision.action === 'BLOCKED_STOPS_LEVEL') {
          const logKey = `stops:${trade.id}:${trade.sl}:${trade.symbol}`;
          if ((protectionCooldownRef.current.get(logKey) ?? 0) <= now) {
            protectionCooldownRef.current.set(logKey, now + 15000);
            appendLog(decision.reason, 'warning', 'stop');
          }
          continue;
        }

        if (decision.action === 'CLOSE_QUICK_TP') {
          const cdKey = `close:${trade.id}`;
          if ((protectionCooldownRef.current.get(cdKey) ?? 0) > now) continue;
          inFlightProtectionTicketsRef.current.add(trade.id);
          try {
            const res = await bridgeClientRef.current.closePosition(trade.id, {
              expectedMode: accountModeRef.current,
              confirmReal: realConfirmedRef.current,
              comment: 'MT5Trader-QuickTP',
            });
            appendLog(
              `Quick Take Profit Closed ${trade.type} #${trade.id} (${trade.symbol}) @ ${res.close_price} — ${decision.reason}`,
              'success',
              'check'
            );
            setOpenTrades((prev) => prev.filter((p) => p.id !== trade.id));
          } catch (err) {
            protectionCooldownRef.current.set(cdKey, Date.now() + 5000);
            const msg = err instanceof Error ? err.message : 'Quick Take Profit close failed';
            appendLog(`Quick Take Profit Rejected (#${trade.id} ${trade.symbol}): ${msg}`, 'error', 'stop');
          } finally {
            inFlightProtectionTicketsRef.current.delete(trade.id);
          }
          continue;
        }

        if (decision.action === 'MODIFY_SL') {
          const cdKey = `sl:${trade.id}:${decision.nextSl}`;
          if ((protectionCooldownRef.current.get(cdKey) ?? 0) > now) continue;
          inFlightProtectionTicketsRef.current.add(trade.id);
          try {
            await bridgeClientRef.current.modifyPosition(
              trade.id,
              decision.nextSl,
              decision.keepTp,
              {
                expectedMode: accountModeRef.current,
                confirmReal: realConfirmedRef.current,
                neverWorsen: true,
              }
            );
            setOpenTrades((prev) =>
              prev.map((p) => (p.id === trade.id ? { ...p, sl: decision.nextSl } : p))
            );
            appendLog(decision.reason, 'info', 'check');
          } catch (err) {
            protectionCooldownRef.current.set(cdKey, Date.now() + 6000);
            const msg = err instanceof Error ? err.message : 'Stop Loss modify rejected';
            appendLog(`Profit Protection Modify Rejected (#${trade.id} ${trade.symbol}): ${msg}`, 'warning', 'stop');
          } finally {
            inFlightProtectionTicketsRef.current.delete(trade.id);
          }
        }
      }
    },
    [appendLog]
  );

  const runImmediateHedgeCycle = useCallback(
    async (params: {
      positions: OpenTrade[];
      history: ClosedTrade[];
      liveMarkets: MarketSymbol[];
      account: { freeMargin: number; tradeAllowed: boolean; marginMode?: AccountInfo['marginMode'] } | null;
      mode: DataSourceMode;
      serverTimeSec?: number;
    }) => {
      const cfg = immediateHedgeRef.current;
      const cfgCheck = validateImmediateHedgeConfig(cfg);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      // Ensure active session positions keep a first-seen timestamp
      const activeIds = new Set(params.positions.map((p) => p.id));
      for (const existingId of positionFirstSeenMsRef.current.keys()) {
        if (!activeIds.has(existingId)) {
          positionFirstSeenMsRef.current.delete(existingId);
        }
      }
      const enrichedPositions = params.positions.map((p) => {
        let seenMs = p.openTimestampMs ?? positionFirstSeenMsRef.current.get(p.id);
        if (!seenMs) {
          seenMs = nowMs;
          positionFirstSeenMsRef.current.set(p.id, seenMs);
        }
        return { ...p, openTimestampMs: seenMs };
      });

      const hasActiveBaskets = hedgeBasketsRef.current.some((b) => b.status !== 'BASKET_CLOSED');
      if (!cfg.enabled && !hasActiveBaskets) {
        setHedgeAccountBlockedReason(null);
        return;
      }

      const knownTickets = getKnownBotTicketSets();
      let nextBaskets = reconcileHedgeBaskets({
        existingBaskets: hedgeBasketsRef.current,
        openTrades: enrichedPositions,
        closedTrades: params.history,
        markets: params.liveMarkets,
        config: cfg,
        dataSourceMode: params.mode,
        persistedBotRecords: persistedBotTradesRef.current,
        nowIso,
      });

      const logThrottled = (
        key: string,
        message: string,
        level: ActivityLogItem['level'],
        icon: ActivityLogItem['iconType'],
        cooldownMs = 15000
      ) => {
        const exp = hedgeLogCooldownRef.current.get(key) ?? 0;
        if (exp <= Date.now()) {
          hedgeLogCooldownRef.current.set(key, Date.now() + cooldownMs);
          appendLog(message, level, icon);
        }
      };

      const closeTicketSafe = async (
        ticket: number,
        closeCategory: ClosedTrade['closeReason'],
        commentTag: string
      ) => {
        if (params.mode === 'LIVE_MT5') {
          try {
            await bridgeClientRef.current.closePosition(ticket, {
              expectedMode: accountModeRef.current,
              confirmReal: realConfirmedRef.current,
              comment: commentTag,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : '';
            if (!/not found|404/i.test(msg)) {
              throw err;
            }
          }
          return;
        }

        setOpenTrades((prev) => {
          const target = prev.find((t) => t.id === ticket);
          if (!target) return prev;
          const mkt =
            params.liveMarkets.find((m) => m.symbol === target.symbol) ||
            marketsRef.current.find((m) => m.symbol === target.symbol);
          const closePrice = mkt ? (target.type === 'BUY' ? mkt.bid : mkt.ask) : target.entryPrice;
          setSimBalance((b) => Number((b + target.profit).toFixed(2)));
          setClosedTrades((hist) => [
            {
              ...target,
              closePrice,
              closedAt: formatTimestamp(new Date()),
              closeReason: closeCategory,
            },
            ...hist,
          ]);
          return prev.filter((t) => t.id !== ticket);
        });
      };

      // 1. Evaluate basket exits (profit target, max basket loss, orphan hedge handling)
      if (!emergencyStoppedRef.current && !(accountModeRef.current === 'REAL' && !realConfirmedRef.current)) {
        for (let i = 0; i < nextBaskets.length; i++) {
          const b = nextBaskets[i];
          if (b.status === 'BASKET_CLOSED') continue;
          if (inFlightBasketCloseRef.current.has(b.basketId)) continue;

          const exitDecision = evaluateBasketExitDecision(b, cfg);
          if (!exitDecision.shouldExit || exitDecision.orderedTicketsToClose.length === 0) continue;

          inFlightBasketCloseRef.current.add(b.basketId);
          try {
            for (const ticket of exitDecision.orderedTicketsToClose) {
              await closeTicketSafe(ticket, exitDecision.closeCategory, exitDecision.closeCategory);
            }
            nextBaskets[i] = {
              ...b,
              originalOpen: false,
              hedges: b.hedges.map((h) => ({ ...h, isOpen: false })),
              status: 'BASKET_CLOSED',
              statusDetail: exitDecision.reason,
              closeReason: exitDecision.reason,
              closedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            appendLog(
              `Basket Closed (${b.symbol} #${b.originalTicket}): ${exitDecision.reason}`,
              exitDecision.closeCategory === 'Hedge Basket Protection' ? 'warning' : 'success',
              'check'
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Basket exit close failed';
            logThrottled(
              `basket-exit-err:${b.basketId}`,
              `Basket Exit Error (${b.symbol} #${b.originalTicket}): ${msg}`,
              'error',
              'stop',
              5000
            );
          } finally {
            inFlightBasketCloseRef.current.delete(b.basketId);
          }
        }
      }

      // 2. Evaluate new Immediate Hedge triggers on eligible bot-managed open positions
      if (cfg.enabled && cfgCheck.valid && !(accountModeRef.current === 'REAL' && !realConfirmedRef.current)) {
        const activeRecoveryOriginals = new Set<number>(
          recoveryBasketsRef.current
            .filter((rb) => rb.status !== 'RECOVERY_CLOSED' && rb.legs.length > 0)
            .map((rb) => rb.originalTicket)
        );
        const evalRes = evaluateImmediateHedgeCandidates({
          config: cfg,
          dataSourceMode: params.mode,
          marginMode: params.account?.marginMode ?? bridgeStatus?.marginMode,
          tradeAllowed: params.account?.tradeAllowed ?? true,
          freeMargin: params.account?.freeMargin ?? null,
          openTrades: enrichedPositions,
          markets: params.liveMarkets,
          baskets: nextBaskets,
          nowMs,
          brokerServerTimeSec: params.serverTimeSec,
          inFlightOriginals: inFlightHedgeOriginalsRef.current,
          activeRecoveryOriginals,
          persistedAutoTickets: knownTickets.autoOriginalTickets,
          emergencyStopped: emergencyStoppedRef.current,
        });

        setHedgeAccountBlockedReason(evalRes.accountBlockedReason);
        if (evalRes.accountBlockedReason) {
          logThrottled(
            `hedge-acct-block:${evalRes.accountBlockedReason}`,
            evalRes.accountBlockedReason,
            'warning',
            'stop',
            30000
          );
        }

        const basketIdxByOrig = new Map<number, number>();
        nextBaskets.forEach((b, idx) => basketIdxByOrig.set(b.originalTicket, idx));
        const upsertBasket = (updatedBasket: HedgeBasket) => {
          const idx = basketIdxByOrig.get(updatedBasket.originalTicket);
          if (idx !== undefined) {
            nextBaskets[idx] = updatedBasket;
          } else {
            basketIdxByOrig.set(updatedBasket.originalTicket, nextBaskets.length);
            nextBaskets.push(updatedBasket);
          }
        };

        for (const decision of evalRes.decisions) {
          if (decision.action !== 'READY_TO_HEDGE') {
            if (decision.action === 'BLOCKED') {
              logThrottled(
                `hedge-blocked:${decision.originalTrade.id}:${decision.reason}`,
                `Hedge Blocked (#${decision.originalTrade.id} ${decision.originalTrade.symbol}): ${decision.reason}`,
                'warning',
                'stop',
                15000
              );
            }
            upsertBasket(decision.basket);
            continue;
          }

          const orig = decision.originalTrade;
          if (inFlightHedgeOriginalsRef.current.has(orig.id)) continue;

          inFlightHedgeOriginalsRef.current.add(orig.id);
          const submittedBasket: HedgeBasket = {
            ...decision.basket,
            status: 'HEDGE_SUBMITTED',
            statusDetail: `Submitting ${decision.oppositeSide} hedge (${decision.hedgeLots.toFixed(2)} lots)`,
            rejectionReason: null,
            updatedAt: new Date().toISOString(),
          };
          upsertBasket(submittedBasket);
          hedgeBasketsRef.current = nextBaskets;
          setHedgeBaskets([...nextBaskets]);

          appendLog(
            `Adverse movement detected on ${orig.type} #${orig.id} (${orig.symbol}, ${decision.adversePips.toFixed(
              1
            )} pips) — Hedge order submitted (${decision.oppositeSide} ${decision.hedgeLots.toFixed(2)} lots)`,
            'warning',
            'order'
          );

          try {
            if (params.mode === 'LIVE_MT5') {
              const client = bridgeClientRef.current;
              const [freshSnap, freshAcct, freshSymResp] = await Promise.all([
                client.getPositionsSnapshot(knownTickets),
                client.getAccount(),
                client.getSymbols(20, '', [orig.symbol]),
              ]);
              const freshOrig = freshSnap.positions.find((p) => p.id === orig.id);
              if (!freshOrig) {
                const closedEarly: HedgeBasket = {
                  ...submittedBasket,
                  originalOpen: false,
                  status: 'BASKET_CLOSED',
                  statusDetail: 'Original position closed before hedge execution',
                  closeReason: 'Original position closed before hedge execution',
                  closedAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                };
                upsertBasket(closedEarly);
                appendLog(
                  `Hedge Aborted (#${orig.id} ${orig.symbol}): Original position closed before hedge order submission`,
                  'info',
                  'info'
                );
                continue;
              }

              const freshMarket =
                freshSymResp.symbols.find((m) => m.symbol === orig.symbol) ||
                params.liveMarkets.find((m) => m.symbol === orig.symbol);

              if (!freshMarket) {
                throw new Error(`Live quotes unavailable for ${orig.symbol}`);
              }
              if (!symbolsMatchCanonical(freshOrig.symbol, freshMarket.symbol)) {
                throw new Error(
                  `Hedge symbol mismatch: original #${freshOrig.id} is ${freshOrig.symbol}, market is ${freshMarket.symbol}`
                );
              }
              const requiredOppositeSide = getOppositeSide(freshOrig.type);

              // Re-confirm adverse trigger, spread, permissions, and margin right before order_send
              const recheck = evaluateImmediateHedgeCandidates({
                config: cfg,
                dataSourceMode: 'LIVE_MT5',
                marginMode: freshAcct.marginMode,
                tradeAllowed: freshAcct.tradeAllowed,
                freeMargin: freshAcct.freeMargin,
                openTrades: freshSnap.positions.map((p) => ({
                  ...p,
                  openTimestampMs:
                    p.openTimestampMs ?? positionFirstSeenMsRef.current.get(p.id) ?? nowMs,
                })),
                markets: [freshMarket],
                baskets: nextBaskets.map((b) =>
                  b.originalTicket === orig.id ? { ...b, status: 'ADVERSE_DETECTED' } : b
                ),
                nowMs: Date.now(),
                brokerServerTimeSec: freshSnap.serverTime ?? params.serverTimeSec,
                inFlightOriginals: new Set(),
                persistedAutoTickets: knownTickets.autoOriginalTickets,
                emergencyStopped: emergencyStoppedRef.current,
              });
              const recheckDecision = recheck.decisions.find(
                (d) => d.originalTrade.id === orig.id
              );
              if (!recheckDecision || recheckDecision.action !== 'READY_TO_HEDGE') {
                const abortReason = recheckDecision?.reason || 'Pre-execution recheck aborted';
                upsertBasket({
                  ...submittedBasket,
                  status: recheckDecision?.status ?? 'MONITORING_ORIGINAL',
                  statusDetail: abortReason,
                  rejectionReason:
                    recheckDecision?.status === 'HEDGE_REJECTED' ? abortReason : null,
                  updatedAt: new Date().toISOString(),
                });
                continue;
              }
              assertOppositeDirection(
                freshOrig.type,
                recheckDecision.oppositeSide,
                `Immediate Hedge (#${freshOrig.id})`
              );

              const hedgeComment = buildHedgeOrderComment(orig.id);
              const res = await client.placeOrder({
                symbol: freshMarket.symbol,
                side: requiredOppositeSide,
                lots: recheckDecision.hedgeLots,
                slPips: 0,
                tpPips: 0,
                expectedMode: accountModeRef.current,
                confirmReal: realConfirmedRef.current,
                source: 'AUTO',
                comment: hedgeComment,
                originalTicket: freshOrig.id,
                oppositeOfSide: freshOrig.type,
                clientOrderId: `hedge:${orig.id}:${submittedBasket.retryCount}:${Date.now()}`,
              });
              assertOppositeDirection(
                freshOrig.type,
                res.side,
                `Executed MT5 Hedge (#${freshOrig.id} -> #${res.position_ticket})`
              );

              const filledLots = res.lots;
              const requestedLots = res.requested_lots ?? recheckDecision.hedgeLots;
              const isPartial = Boolean(res.partial_fill);
              positionFirstSeenMsRef.current.set(res.position_ticket, Date.now());
              recordBotTrade({
                ticket: res.position_ticket,
                symbol: res.symbol,
                side: res.side,
                role: 'HEDGE',
                originalTicket: freshOrig.id,
                basketId: submittedBasket.basketId,
                comment: res.position_comment || hedgeComment,
                openedAt: new Date().toISOString(),
              });

              const newLeg = {
                ticket: res.position_ticket,
                symbol: res.symbol,
                side: res.side,
                requestedLots,
                filledLots,
                entryPrice: res.entry_price,
                currentPrice: res.entry_price,
                floatingProfit: 0,
                openedAt: formatTimestamp(new Date()),
                openTimeSec: res.open_time,
                partialFill: isPartial,
                comment: res.position_comment || hedgeComment,
                isOpen: true,
              };

              const updatedHedges = [...submittedBasket.hedges, newLeg];
              const openHedgeLots = updatedHedges
                .filter((h) => h.isOpen)
                .reduce((s, h) => s + h.filledLots, 0);

              upsertBasket({
                ...submittedBasket,
                originalSide: freshOrig.type,
                hedges: updatedHedges,
                status: 'HEDGE_CONFIRMED',
                statusDetail: isPartial
                  ? `Hedge confirmed (partial fill ${filledLots}/${requestedLots} lots)`
                  : `Hedge #${res.position_ticket} confirmed (${filledLots.toFixed(2)} lots)`,
                rejectionReason: null,
                currentHedgeRatio:
                  orig.lots > 0 ? Number((openHedgeLots / orig.lots).toFixed(2)) : 0,
                updatedAt: new Date().toISOString(),
              });

              appendLog(
                `Hedge confirmed: ${res.side} #${res.position_ticket} (${filledLots.toFixed(2)} lots${
                  isPartial ? ` partial of ${requestedLots.toFixed(2)}` : ''
                }) @ ${res.entry_price.toFixed(freshMarket.decimals)} linked to #${orig.id}`,
                'success',
                'check'
              );
            } else {
              // SIMULATION execution
              const simOrig = openTradesRef.current.find((t) => t.id === orig.id);
              if (!simOrig) {
                upsertBasket({
                  ...submittedBasket,
                  originalOpen: false,
                  status: 'BASKET_CLOSED',
                  statusDetail: 'Original position closed before hedge execution',
                  closeReason: 'Original position closed before hedge execution',
                  closedAt: new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                });
                continue;
              }
              const simMarket =
                params.liveMarkets.find((m) => m.symbol === orig.symbol) ||
                marketsRef.current.find((m) => m.symbol === orig.symbol);
              if (!simMarket) throw new Error(`Missing market ${orig.symbol}`);
              const simOppositeSide = getOppositeSide(simOrig.type);
              assertOppositeDirection(
                simOrig.type,
                simOppositeSide,
                `[SIM] Immediate Hedge (#${simOrig.id})`
              );

              const entryPx = simOppositeSide === 'BUY' ? simMarket.ask : simMarket.bid;
              const hedgeTicketId = nextSimTradeIdRef.current++;
              const hedgeComment = buildHedgeOrderComment(orig.id);
              const initProfit = Number(
                (-(simMarket.spreadPips * decision.hedgeLots * 0.5)).toFixed(2)
              );
              const simHedgeTrade: OpenTrade = {
                id: hedgeTicketId,
                symbol: simMarket.symbol,
                type: simOppositeSide,
                lots: decision.hedgeLots,
                entryPrice: Number(entryPx.toFixed(simMarket.decimals)),
                currentPrice: Number(entryPx.toFixed(simMarket.decimals)),
                sl: 0,
                tp: 0,
                profit: initProfit,
                netProfit: initProfit,
                openedAt: formatTimestamp(new Date()),
                openTimestampMs: Date.now(),
                comment: hedgeComment,
                source: 'AUTO',
              };
              positionFirstSeenMsRef.current.set(hedgeTicketId, Date.now());
              recordBotTrade({
                ticket: hedgeTicketId,
                symbol: simMarket.symbol,
                side: simOppositeSide,
                role: 'HEDGE',
                originalTicket: simOrig.id,
                basketId: submittedBasket.basketId,
                comment: hedgeComment,
                openedAt: new Date().toISOString(),
              });
              setOpenTrades((prev) => [simHedgeTrade, ...prev]);

              const updatedHedges = [
                ...submittedBasket.hedges,
                {
                  ticket: hedgeTicketId,
                  symbol: simMarket.symbol,
                  side: simOppositeSide,
                  requestedLots: decision.hedgeLots,
                  filledLots: decision.hedgeLots,
                  entryPrice: simHedgeTrade.entryPrice,
                  currentPrice: simHedgeTrade.entryPrice,
                  floatingProfit: initProfit,
                  openedAt: simHedgeTrade.openedAt,
                  partialFill: false,
                  comment: hedgeComment,
                  isOpen: true,
                },
              ];
              const openHedgeLots = updatedHedges
                .filter((h) => h.isOpen)
                .reduce((s, h) => s + h.filledLots, 0);

              upsertBasket({
                ...submittedBasket,
                originalSide: simOrig.type,
                hedges: updatedHedges,
                status: 'HEDGE_CONFIRMED',
                statusDetail: `[SIM] Hedge #${hedgeTicketId} confirmed (${decision.hedgeLots.toFixed(2)} lots)`,
                rejectionReason: null,
                currentHedgeRatio:
                  orig.lots > 0 ? Number((openHedgeLots / orig.lots).toFixed(2)) : 0,
                combinedNetPnL: Number((submittedBasket.originalFloatingProfit + initProfit).toFixed(2)),
                updatedAt: new Date().toISOString(),
              });
              appendLog(
                `[SIM] Hedge confirmed: ${simOppositeSide} #${hedgeTicketId} (${decision.hedgeLots.toFixed(
                  2
                )} lots) @ ${simHedgeTrade.entryPrice.toFixed(simMarket.decimals)} linked to #${orig.id}`,
                'success',
                'check'
              );
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Hedge order rejected by broker';
            const nextRetry = submittedBasket.retryCount + 1;
            upsertBasket({
              ...submittedBasket,
              retryCount: nextRetry,
              status: 'HEDGE_REJECTED',
              statusDetail: msg,
              rejectionReason: msg,
              updatedAt: new Date().toISOString(),
            });
            appendLog(`Hedge Rejected (#${orig.id} ${orig.symbol}): ${msg}`, 'error', 'stop');
          } finally {
            inFlightHedgeOriginalsRef.current.delete(orig.id);
          }
        }
      } else {
        setHedgeAccountBlockedReason(null);
      }

      hedgeBasketsRef.current = nextBaskets;
      setHedgeBaskets(nextBaskets);
    },
    [appendLog, bridgeStatus?.marginMode]
  );

  const handleCloseHedgeBasket = useCallback(
    async (basketId: string) => {
      const target = hedgeBasketsRef.current.find((b) => b.basketId === basketId);
      if (!target || inFlightBasketCloseRef.current.has(basketId)) return;

      const ticketsToClose = [
        ...(target.originalOpen ? [target.originalTicket] : []),
        ...target.hedges.filter((h) => h.isOpen).map((h) => h.ticket),
      ];
      if (ticketsToClose.length === 0) return;

      inFlightBasketCloseRef.current.add(basketId);
      try {
        if (dataSourceModeRef.current === 'LIVE_MT5') {
          for (const ticket of ticketsToClose) {
            try {
              await bridgeClientRef.current.closePosition(ticket, {
                expectedMode: accountModeRef.current,
                confirmReal: realConfirmedRef.current,
                comment: 'ManualBasketClose',
              });
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              if (!/not found|404/i.test(msg)) throw err;
            }
          }
        } else {
          const closeSet = new Set(ticketsToClose);
          setOpenTrades((prev) => {
            const closing = prev.filter((t) => closeSet.has(t.id));
            let realized = 0;
            const nowStr = formatTimestamp(new Date());
            const closedList: ClosedTrade[] = closing.map((t) => {
              realized += t.profit;
              const m = marketsRef.current.find((mk) => mk.symbol === t.symbol);
              return {
                ...t,
                closePrice: m ? (t.type === 'BUY' ? m.bid : m.ask) : t.entryPrice,
                closedAt: nowStr,
                closeReason: 'Manual Basket Close',
              };
            });
            if (closedList.length > 0) {
              setSimBalance((b) => Number((b + realized).toFixed(2)));
              setClosedTrades((hist) => [...closedList, ...hist]);
            }
            return prev.filter((t) => !closeSet.has(t.id));
          });
        }

        const updated = hedgeBasketsRef.current.map((b) =>
          b.basketId === basketId
            ? {
                ...b,
                originalOpen: false,
                hedges: b.hedges.map((h) => ({ ...h, isOpen: false })),
                status: 'BASKET_CLOSED' as const,
                statusDetail: 'Manually closed by user',
                closeReason: 'Manual Basket Close',
                closedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }
            : b
        );
        hedgeBasketsRef.current = updated;
        setHedgeBaskets(updated);
        appendLog(
          `Closed Hedge Basket (${target.symbol} #${target.originalTicket})`,
          'info',
          'order'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to close hedge basket';
        appendLog(`Close Basket Failed (${target.symbol}): ${msg}`, 'error', 'stop');
      } finally {
        inFlightBasketCloseRef.current.delete(basketId);
      }
    },
    [appendLog]
  );

  const runAutomaticRecoveryCycle = useCallback(
    async (params: {
      positions: OpenTrade[];
      history: ClosedTrade[];
      liveMarkets: MarketSymbol[];
      account: { freeMargin: number; tradeAllowed: boolean; marginMode?: AccountInfo['marginMode'] } | null;
      mode: DataSourceMode;
    }) => {
      const cfg = automaticRecoveryRef.current;
      const cfgCheck = validateAutomaticRecoveryConfig(cfg);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const hasActiveBaskets = recoveryBasketsRef.current.some(
        (b) => b.status !== 'RECOVERY_CLOSED'
      );
      if (!cfg.enabled && !hasActiveBaskets) {
        setRecoveryAccountBlockedReason(null);
        return;
      }

      const knownTickets = getKnownBotTicketSets();
      const nextBaskets = reconcileRecoveryBaskets({
        existingBaskets: recoveryBasketsRef.current,
        openTrades: params.positions,
        closedTrades: params.history,
        markets: params.liveMarkets,
        dataSourceMode: params.mode,
        config: cfg,
        persistedBotRecords: persistedBotTradesRef.current,
        nowIso,
      });

      const logThrottled = (
        key: string,
        message: string,
        level: ActivityLogItem['level'],
        icon: ActivityLogItem['iconType'],
        cooldownMs = 15000
      ) => {
        const exp = recoveryLogCooldownRef.current.get(key) ?? 0;
        if (exp <= Date.now()) {
          recoveryLogCooldownRef.current.set(key, Date.now() + cooldownMs);
          appendLog(message, level, icon);
        }
      };

      const closeTicketSafe = async (
        ticket: number,
        closeCategory: ClosedTrade['closeReason'],
        commentTag: string
      ) => {
        if (params.mode === 'LIVE_MT5') {
          try {
            await bridgeClientRef.current.closePosition(ticket, {
              expectedMode: accountModeRef.current,
              confirmReal: realConfirmedRef.current,
              comment: commentTag,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : '';
            if (!/not found|404/i.test(msg)) {
              throw err;
            }
          }
          return;
        }

        setOpenTrades((prev) => {
          const target = prev.find((t) => t.id === ticket);
          if (!target) return prev;
          const mkt =
            params.liveMarkets.find((m) => m.symbol === target.symbol) ||
            marketsRef.current.find((m) => m.symbol === target.symbol);
          const closePrice = mkt ? (target.type === 'BUY' ? mkt.bid : mkt.ask) : target.entryPrice;
          setSimBalance((b) => Number((b + target.profit).toFixed(2)));
          setClosedTrades((hist) => [
            {
              ...target,
              closePrice,
              closedAt: formatTimestamp(new Date()),
              closeReason: closeCategory,
            },
            ...hist,
          ]);
          return prev.filter((t) => t.id !== ticket);
        });
      };

      // 1. Evaluate basket exits (Combined Net Profit Target, Max Basket Loss Limit, Orphan Close)
      if (
        !emergencyStoppedRef.current &&
        !(accountModeRef.current === 'REAL' && !realConfirmedRef.current)
      ) {
        for (let i = 0; i < nextBaskets.length; i++) {
          const b = nextBaskets[i];
          if (b.status === 'RECOVERY_CLOSED') continue;
          if (inFlightRecoveryCloseRef.current.has(b.basketId)) continue;

          const exitDecision = evaluateRecoveryExitDecision(b, cfg);
          if (!exitDecision.shouldExit || exitDecision.orderedTicketsToClose.length === 0) continue;

          inFlightRecoveryCloseRef.current.add(b.basketId);
          try {
            for (const ticket of exitDecision.orderedTicketsToClose) {
              await closeTicketSafe(ticket, exitDecision.closeCategory, exitDecision.closeCategory);
            }
            nextBaskets[i] = {
              ...b,
              originalOpen: false,
              legs: b.legs.map((l) => ({ ...l, isOpen: false })),
              status: 'RECOVERY_CLOSED',
              statusDetail: exitDecision.reason,
              closeReason: exitDecision.reason,
              closedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            appendLog(
              `Recovery Basket Closed (${b.symbol} #${b.originalTicket}): ${exitDecision.reason}`,
              exitDecision.closeCategory === 'Recovery Basket Target' ? 'success' : 'warning',
              'check'
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Recovery basket close failed';
            logThrottled(
              `recovery-exit-err:${b.basketId}`,
              `Recovery Basket Exit Error (${b.symbol} #${b.originalTicket}): ${msg}`,
              'error',
              'stop',
              5000
            );
          } finally {
            inFlightRecoveryCloseRef.current.delete(b.basketId);
          }
        }
      }

      // 2. Evaluate new Automatic Recovery batches on eligible losing original positions
      if (
        cfg.enabled &&
        cfgCheck.valid &&
        !(accountModeRef.current === 'REAL' && !realConfirmedRef.current)
      ) {
        const evalRes = evaluateRecoveryCandidates({
          config: cfg,
          dataSourceMode: params.mode,
          marginMode: params.account?.marginMode ?? bridgeStatus?.marginMode,
          tradeAllowed: params.account?.tradeAllowed ?? true,
          freeMargin: params.account?.freeMargin ?? null,
          openTrades: params.positions,
          markets: params.liveMarkets,
          baskets: nextBaskets,
          hedgeBaskets: hedgeBasketsRef.current,
          nowMs,
          inFlightOriginals: inFlightRecoveryOriginalsRef.current,
          persistedAutoTickets: knownTickets.autoOriginalTickets,
          emergencyStopped: emergencyStoppedRef.current,
        });

        setRecoveryAccountBlockedReason(evalRes.accountBlockedReason);
        if (evalRes.accountBlockedReason) {
          logThrottled(
            `recovery-acct-block:${evalRes.accountBlockedReason}`,
            evalRes.accountBlockedReason,
            'warning',
            'stop',
            30000
          );
        }

        const basketIdxByOrig = new Map<number, number>();
        nextBaskets.forEach((b, idx) => basketIdxByOrig.set(b.originalTicket, idx));
        const upsertBasket = (updatedBasket: RecoveryBasket) => {
          const idx = basketIdxByOrig.get(updatedBasket.originalTicket);
          if (idx !== undefined) {
            nextBaskets[idx] = updatedBasket;
          } else {
            basketIdxByOrig.set(updatedBasket.originalTicket, nextBaskets.length);
            nextBaskets.push(updatedBasket);
          }
        };

        for (const decision of evalRes.decisions) {
          if (decision.action !== 'READY_FOR_BATCH') {
            if (decision.action === 'BLOCKED') {
              logThrottled(
                `recovery-blocked:${decision.originalTrade.id}:${decision.reason}`,
                `Automatic Recovery Blocked (#${decision.originalTrade.id} ${decision.originalTrade.symbol}): ${decision.reason}`,
                'warning',
                'stop',
                15000
              );
            }
            upsertBasket(decision.basket);
            continue;
          }

          const orig = decision.originalTrade;
          if (inFlightRecoveryOriginalsRef.current.has(orig.id)) continue;

          inFlightRecoveryOriginalsRef.current.add(orig.id);
          const batchComment = buildRecoveryOrderComment(orig.id, decision.nextBatchNumber);
          const submittedBasket: RecoveryBasket = {
            ...decision.basket,
            status: 'RECOVERY_SUBMITTED',
            statusDetail: `Opening Recovery Batch ${decision.nextBatchNumber}/${cfg.maxBatches} (${decision.tradesToOpen}x ${decision.oppositeSide} @ ${decision.lotsPerTrade.toFixed(2)} lots)`,
            rejectionReason: null,
            updatedAt: new Date().toISOString(),
          };
          upsertBasket(submittedBasket);
          recoveryBasketsRef.current = nextBaskets;
          setRecoveryBaskets([...nextBaskets]);

          appendLog(
            `Automatic Recovery triggered on ${orig.type} #${orig.id} (${orig.symbol}) — opening Batch ${decision.nextBatchNumber}/${cfg.maxBatches}: ${decision.tradesToOpen}x ${decision.oppositeSide} @ ${decision.lotsPerTrade.toFixed(2)} lots (Martingale OFF)`,
            'warning',
            'order'
          );

          const openedBatchLegs: RecoveryLegRecord[] = [];
          try {
            if (params.mode === 'LIVE_MT5') {
              const client = bridgeClientRef.current;
              const [freshSnap, freshAcct, freshSymResp] = await Promise.all([
                client.getPositionsSnapshot(knownTickets),
                client.getAccount(),
                client.getSymbols(20, '', [orig.symbol]),
              ]);
              const freshOrig = freshSnap.positions.find((p) => p.id === orig.id);
              if (!freshOrig) {
                upsertBasket({
                  ...submittedBasket,
                  originalOpen: false,
                  status: submittedBasket.legs.some((l) => l.isOpen)
                    ? 'RECOVERY_ACTIVE'
                    : 'RECOVERY_CLOSED',
                  statusDetail: 'Original position closed before recovery batch execution',
                  closeReason: submittedBasket.legs.some((l) => l.isOpen)
                    ? undefined
                    : 'Original position closed before recovery batch execution',
                  closedAt: submittedBasket.legs.some((l) => l.isOpen)
                    ? undefined
                    : new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                });
                continue;
              }

              const freshMarket =
                freshSymResp.symbols.find((m) => m.symbol === orig.symbol) ||
                params.liveMarkets.find((m) => m.symbol === orig.symbol);
              if (!freshMarket) {
                throw new Error(`Live quotes unavailable for ${orig.symbol}`);
              }
              if (!symbolsMatchCanonical(freshOrig.symbol, freshMarket.symbol)) {
                throw new Error(
                  `Recovery symbol mismatch: original #${freshOrig.id} is ${freshOrig.symbol}, market is ${freshMarket.symbol}`
                );
              }
              const requiredOppositeSide = getOppositeSide(freshOrig.type);

              const recheck = evaluateRecoveryCandidates({
                config: cfg,
                dataSourceMode: 'LIVE_MT5',
                marginMode: freshAcct.marginMode,
                tradeAllowed: freshAcct.tradeAllowed,
                freeMargin: freshAcct.freeMargin,
                openTrades: freshSnap.positions,
                markets: [freshMarket],
                baskets: nextBaskets.map((b) =>
                  b.originalTicket === orig.id ? { ...b, status: 'LOSS_TRIGGER_REACHED' } : b
                ),
                hedgeBaskets: hedgeBasketsRef.current,
                nowMs: Date.now(),
                inFlightOriginals: new Set(),
                persistedAutoTickets: knownTickets.autoOriginalTickets,
                emergencyStopped: emergencyStoppedRef.current,
              });
              const recheckDecision = recheck.decisions.find((d) => d.originalTrade.id === orig.id);
              if (!recheckDecision || recheckDecision.action !== 'READY_FOR_BATCH') {
                const abortReason = recheckDecision?.reason || 'Pre-execution recheck aborted';
                upsertBasket({
                  ...submittedBasket,
                  status: recheckDecision?.status ?? 'MONITORING_ORIGINAL',
                  statusDetail: abortReason,
                  rejectionReason:
                    recheckDecision?.status === 'RECOVERY_REJECTED' ? abortReason : null,
                  updatedAt: new Date().toISOString(),
                });
                continue;
              }
              assertOppositeDirection(
                freshOrig.type,
                recheckDecision.oppositeSide,
                `Automatic Recovery (#${freshOrig.id})`
              );

              for (let legIdx = 0; legIdx < recheckDecision.tradesToOpen; legIdx++) {
                const res = await client.placeOrder({
                  symbol: freshMarket.symbol,
                  side: requiredOppositeSide,
                  lots: recheckDecision.lotsPerTrade,
                  slPips: 0,
                  tpPips: 0,
                  expectedMode: accountModeRef.current,
                  confirmReal: realConfirmedRef.current,
                  source: 'AUTO',
                  comment: batchComment,
                  originalTicket: freshOrig.id,
                  oppositeOfSide: freshOrig.type,
                  clientOrderId: `recovery:${orig.id}:b${recheckDecision.nextBatchNumber}:i${legIdx}:${Date.now()}`,
                });
                assertOppositeDirection(
                  freshOrig.type,
                  res.side,
                  `Executed MT5 Recovery Leg (#${freshOrig.id} -> #${res.position_ticket})`
                );

                const filledLots = res.lots;
                const requestedLots = res.requested_lots ?? recheckDecision.lotsPerTrade;
                const isPartial = Boolean(res.partial_fill);
                positionFirstSeenMsRef.current.set(res.position_ticket, Date.now());
                recordBotTrade({
                  ticket: res.position_ticket,
                  symbol: res.symbol,
                  side: res.side,
                  role: 'RECOVERY',
                  originalTicket: freshOrig.id,
                  basketId: submittedBasket.basketId,
                  comment: res.position_comment || batchComment,
                  openedAt: new Date().toISOString(),
                });

                openedBatchLegs.push({
                  ticket: res.position_ticket,
                  batchNumber: recheckDecision.nextBatchNumber,
                  legIndex: legIdx + 1,
                  symbol: res.symbol,
                  side: res.side,
                  requestedLots,
                  filledLots,
                  entryPrice: res.entry_price,
                  currentPrice: res.entry_price,
                  floatingProfit: 0,
                  openedAt: formatTimestamp(new Date()),
                  openTimeSec: res.open_time,
                  partialFill: isPartial,
                  comment: res.position_comment || batchComment,
                  isOpen: true,
                });
              }

              const allLegs = [...submittedBasket.legs, ...openedBatchLegs];
              upsertBasket({
                ...submittedBasket,
                originalSide: freshOrig.type,
                batchesOpened: recheckDecision.nextBatchNumber,
                legs: allLegs,
                status: 'RECOVERY_ACTIVE',
                statusDetail: `Batch ${recheckDecision.nextBatchNumber}/${cfg.maxBatches} opened (${openedBatchLegs.length}x ${recheckDecision.oppositeSide})`,
                rejectionReason: null,
                lastBatchAtMs: Date.now(),
                lastBatchEntryCombinedPnL: submittedBasket.combinedNetPnL,
                lastBatchAdversePips: recheckDecision.adversePips,
                updatedAt: new Date().toISOString(),
              });

              appendLog(
                `Recovery Batch ${recheckDecision.nextBatchNumber}/${cfg.maxBatches} confirmed: ${openedBatchLegs.length}x ${recheckDecision.oppositeSide} ${freshMarket.symbol} @ ${recheckDecision.lotsPerTrade.toFixed(
                  2
                )} lots linked to #${orig.id}`,
                'success',
                'check'
              );
            } else {
              // SIMULATION execution
              const simOrig = openTradesRef.current.find((t) => t.id === orig.id);
              if (!simOrig) {
                upsertBasket({
                  ...submittedBasket,
                  originalOpen: false,
                  status: submittedBasket.legs.some((l) => l.isOpen)
                    ? 'RECOVERY_ACTIVE'
                    : 'RECOVERY_CLOSED',
                  statusDetail: 'Original position closed before recovery batch execution',
                  closeReason: submittedBasket.legs.some((l) => l.isOpen)
                    ? undefined
                    : 'Original position closed before recovery batch execution',
                  closedAt: submittedBasket.legs.some((l) => l.isOpen)
                    ? undefined
                    : new Date().toISOString(),
                  updatedAt: new Date().toISOString(),
                });
                continue;
              }
              const simMarket =
                params.liveMarkets.find((m) => m.symbol === orig.symbol) ||
                marketsRef.current.find((m) => m.symbol === orig.symbol);
              if (!simMarket) throw new Error(`Missing market ${orig.symbol}`);
              const simOppositeSide = getOppositeSide(simOrig.type);
              assertOppositeDirection(
                simOrig.type,
                simOppositeSide,
                `[SIM] Automatic Recovery (#${simOrig.id})`
              );

              const entryPx = simOppositeSide === 'BUY' ? simMarket.ask : simMarket.bid;
              const simOpenedTrades: OpenTrade[] = [];
              let batchInitProfit = 0;

              for (let legIdx = 0; legIdx < decision.tradesToOpen; legIdx++) {
                const legTicketId = nextSimTradeIdRef.current++;
                const initProfit = Number(
                  (-(simMarket.spreadPips * decision.lotsPerTrade * 0.5)).toFixed(2)
                );
                batchInitProfit += initProfit;
                const simLegTrade: OpenTrade = {
                  id: legTicketId,
                  symbol: simMarket.symbol,
                  type: simOppositeSide,
                  lots: decision.lotsPerTrade,
                  entryPrice: Number(entryPx.toFixed(simMarket.decimals)),
                  currentPrice: Number(entryPx.toFixed(simMarket.decimals)),
                  sl: 0,
                  tp: 0,
                  profit: initProfit,
                  netProfit: initProfit,
                  openedAt: formatTimestamp(new Date()),
                  openTimestampMs: Date.now(),
                  comment: batchComment,
                  source: 'AUTO',
                };
                positionFirstSeenMsRef.current.set(legTicketId, Date.now());
                recordBotTrade({
                  ticket: legTicketId,
                  symbol: simMarket.symbol,
                  side: simOppositeSide,
                  role: 'RECOVERY',
                  originalTicket: simOrig.id,
                  basketId: submittedBasket.basketId,
                  comment: batchComment,
                  openedAt: new Date().toISOString(),
                });
                simOpenedTrades.push(simLegTrade);
                openedBatchLegs.push({
                  ticket: legTicketId,
                  batchNumber: decision.nextBatchNumber,
                  legIndex: legIdx + 1,
                  symbol: simMarket.symbol,
                  side: simOppositeSide,
                  requestedLots: decision.lotsPerTrade,
                  filledLots: decision.lotsPerTrade,
                  entryPrice: simLegTrade.entryPrice,
                  currentPrice: simLegTrade.entryPrice,
                  floatingProfit: initProfit,
                  openedAt: simLegTrade.openedAt,
                  partialFill: false,
                  comment: batchComment,
                  isOpen: true,
                });
              }

              setOpenTrades((prev) => [...simOpenedTrades, ...prev]);
              const allLegs = [...submittedBasket.legs, ...openedBatchLegs];
              const nextCombined = Number(
                (
                  submittedBasket.originalFloatingProfit +
                  allLegs.reduce((s, l) => s + l.floatingProfit, 0)
                ).toFixed(2)
              );

              upsertBasket({
                ...submittedBasket,
                originalSide: simOrig.type,
                batchesOpened: decision.nextBatchNumber,
                legs: allLegs,
                status: 'RECOVERY_ACTIVE',
                statusDetail: `[SIM] Batch ${decision.nextBatchNumber}/${cfg.maxBatches} opened (${openedBatchLegs.length}x ${simOppositeSide})`,
                rejectionReason: null,
                combinedNetPnL: nextCombined,
                lastBatchAtMs: Date.now(),
                lastBatchEntryCombinedPnL: Number(
                  (submittedBasket.combinedNetPnL + batchInitProfit).toFixed(2)
                ),
                lastBatchAdversePips: decision.adversePips,
                updatedAt: new Date().toISOString(),
              });

              appendLog(
                `[SIM] Recovery Batch ${decision.nextBatchNumber}/${cfg.maxBatches} opened: ${openedBatchLegs.length}x ${simOppositeSide} ${simMarket.symbol} @ ${decision.lotsPerTrade.toFixed(
                  2
                )} lots linked to #${orig.id}`,
                'success',
                'check'
              );
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Recovery batch rejected by broker';
            const allLegs = [...submittedBasket.legs, ...openedBatchLegs];
            const anyPlaced = openedBatchLegs.length > 0;
            upsertBasket({
              ...submittedBasket,
              batchesOpened: anyPlaced ? decision.nextBatchNumber : submittedBasket.batchesOpened,
              legs: allLegs,
              status: anyPlaced ? 'RECOVERY_ACTIVE' : 'RECOVERY_REJECTED',
              statusDetail: anyPlaced
                ? `Partial batch (${openedBatchLegs.length}/${decision.tradesToOpen} legs): ${msg}`
                : msg,
              rejectionReason: msg,
              lastBatchAtMs: anyPlaced ? Date.now() : submittedBasket.lastBatchAtMs,
              lastBatchEntryCombinedPnL: anyPlaced
                ? submittedBasket.combinedNetPnL
                : submittedBasket.lastBatchEntryCombinedPnL,
              lastBatchAdversePips: anyPlaced
                ? decision.adversePips
                : submittedBasket.lastBatchAdversePips,
              updatedAt: new Date().toISOString(),
            });
            appendLog(
              `Automatic Recovery Error (#${orig.id} ${orig.symbol}): ${msg}`,
              'error',
              'stop'
            );
          } finally {
            inFlightRecoveryOriginalsRef.current.delete(orig.id);
          }
        }
      } else {
        setRecoveryAccountBlockedReason(null);
      }

      recoveryBasketsRef.current = nextBaskets;
      setRecoveryBaskets(nextBaskets);
    },
    [appendLog, bridgeStatus?.marginMode]
  );

  const handleCloseRecoveryBasket = useCallback(
    async (basketId: string) => {
      const target = recoveryBasketsRef.current.find((b) => b.basketId === basketId);
      if (!target || inFlightRecoveryCloseRef.current.has(basketId)) return;

      const ticketsToClose = [
        ...(target.originalOpen ? [target.originalTicket] : []),
        ...target.legs.filter((l) => l.isOpen).map((l) => l.ticket),
      ];
      if (ticketsToClose.length === 0) return;

      inFlightRecoveryCloseRef.current.add(basketId);
      try {
        if (dataSourceModeRef.current === 'LIVE_MT5') {
          for (const ticket of ticketsToClose) {
            try {
              await bridgeClientRef.current.closePosition(ticket, {
                expectedMode: accountModeRef.current,
                confirmReal: realConfirmedRef.current,
                comment: 'Manual Recovery Close',
              });
            } catch (err) {
              const msg = err instanceof Error ? err.message : '';
              if (!/not found|404/i.test(msg)) throw err;
            }
          }
        } else {
          const closeSet = new Set(ticketsToClose);
          setOpenTrades((prev) => {
            const closing = prev.filter((t) => closeSet.has(t.id));
            let realized = 0;
            const nowStr = formatTimestamp(new Date());
            const closedList: ClosedTrade[] = closing.map((t) => {
              realized += t.profit;
              const m = marketsRef.current.find((mk) => mk.symbol === t.symbol);
              return {
                ...t,
                closePrice: m ? (t.type === 'BUY' ? m.bid : m.ask) : t.entryPrice,
                closedAt: nowStr,
                closeReason: 'Manual Recovery Close',
              };
            });
            if (closedList.length > 0) {
              setSimBalance((b) => Number((b + realized).toFixed(2)));
              setClosedTrades((hist) => [...closedList, ...hist]);
            }
            return prev.filter((t) => !closeSet.has(t.id));
          });
        }

        const updated = recoveryBasketsRef.current.map((b) =>
          b.basketId === basketId
            ? {
                ...b,
                originalOpen: false,
                legs: b.legs.map((l) => ({ ...l, isOpen: false })),
                status: 'RECOVERY_CLOSED' as const,
                statusDetail: 'Manually closed by user',
                closeReason: 'Manual Recovery Close',
                closedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }
            : b
        );
        recoveryBasketsRef.current = updated;
        setRecoveryBaskets(updated);
        appendLog(
          `Closed Recovery Basket (${target.symbol} #${target.originalTicket})`,
          'info',
          'order'
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to close recovery basket';
        appendLog(`Close Recovery Basket Failed (${target.symbol}): ${msg}`, 'error', 'stop');
      } finally {
        inFlightRecoveryCloseRef.current.delete(basketId);
      }
    },
    [appendLog]
  );

  // Sync full live snapshot from local MT5 Bridge
  const syncFromLiveBridge = useCallback(
    async (overrides?: {
      selectedSymbol?: string;
      settings?: TradingSettings;
      pivotEngulfing?: PivotEngulfingConfig;
      trendPullback?: TrendPullbackConfig;
      disabledSymbols?: string[];
    }) => {
      if (isPollingBridgeRef.current) return;
      isPollingBridgeRef.current = true;
      const client = bridgeClientRef.current;
      const activeSelectedSymbol = overrides?.selectedSymbol ?? selectedSymbolRef.current;
      const activeSettings = overrides?.settings ?? settingsRef.current;
      const activePivot = overrides?.pivotEngulfing ?? pivotEngulfingRef.current;
      const activeTrendPullback = overrides?.trendPullback ?? trendPullbackRef.current;
      const isPivotStrategy = activeSettings.strategy === 'Pivot Engulfing';
      const isTrendPullbackStrategy = activeSettings.strategy === 'Trend-Pullback Confluence';
      const fetchTimeframe: Timeframe = isPivotStrategy
        ? activePivot.entryTimeframe
        : isTrendPullbackStrategy
        ? activeTrendPullback.entryTimeframe
        : activeSettings.timeframe;
      const { entryLimit, trendLimit } = isPivotStrategy
        ? computePivotCandleLimits(activePivot)
        : isTrendPullbackStrategy
        ? { entryLimit: computeTrendPullbackCandleLimit(activeTrendPullback), trendLimit: 80 }
        : { entryLimit: 80, trendLimit: 80 };
      const activeCandleLimit = entryLimit;
      const initialDisabledSet = new Set(overrides?.disabledSymbols ?? []);

      try {
        const status = await client.getStatus();
        setBridgeStatus(status);

        if (!status.mt5Connected) {
          setAutoTrade(false);
          setBridgeError(status.lastError || 'MetaTrader 5 terminal is disconnected');
          return;
        }

        const openPosSymbols = openTradesRef.current.map((t) => t.symbol).filter(Boolean);
        const prioritySymbols = Array.from(
          new Set([...buildPrioritySymbolRequests(activeSelectedSymbol), ...openPosSymbols])
        );

        const [acct, symResp, posSnap, history] = await Promise.all([
          client.getAccount(),
          client.getSymbols(120, '', prioritySymbols),
          client.getPositionsSnapshot(getKnownBotTicketSets()),
          client.getHistory(7),
        ]);
        const positions = posSnap.positions;

        // Ensure open positions (even on removed instruments) keep live quotes/specs for protection
        let liveProtectionMarkets = [...symResp.symbols];
        const missingPositionSymbols = Array.from(
          new Set(
            positions
              .map((p) => p.symbol)
              .filter(
                (posSym) =>
                  !liveProtectionMarkets.some(
                    (m) => m.symbol.toLowerCase() === posSym.toLowerCase()
                  )
              )
          )
        );
        if (missingPositionSymbols.length > 0) {
          try {
            const extraSymResp = await client.getSymbols(
              Math.max(20, missingPositionSymbols.length),
              '',
              missingPositionSymbols
            );
            for (const s of extraSymResp.symbols) {
              if (!liveProtectionMarkets.some((m) => m.symbol === s.symbol)) {
                liveProtectionMarkets.push(s);
              }
            }
          } catch {
            // Keep protection working with already available market specs
          }
        }
        positionMarketsRef.current = liveProtectionMarkets;

        const prevDisabledSet = new Set([
          ...marketsRef.current.filter((m) => m.enabled === false).map((m) => m.symbol),
          ...initialDisabledSet,
        ]);
        const universe = resolveUniverseFromLiveSymbols(symResp.symbols, {
          preferredSymbol: activeSelectedSymbol,
          disabledSymbols: prevDisabledSet,
        });

        setLiveAccount(acct);
        setOpenTrades(positions);
        setClosedTrades(history);
        setTotalAvailableSymbols(universe.markets.filter((m) => m.tradable !== false).length);
        setBridgeError(null);

        // Clear any closed-market hold immediately once the broker resumes live tradable ticks
        const nowHoldMs = Date.now();
        for (const m of universe.markets) {
          const canon = resolveApprovedInstrumentBase(m.symbol) ?? m.symbol;
          const hold = marketClosedHoldRef.current.get(canon);
          if (!hold) continue;
          const tickAdvanced = Boolean(m.tickTime && m.tickTime > hold.lastTickTime);
          if ((m.tradable !== false && tickAdvanced) || nowHoldMs >= hold.untilMs) {
            marketClosedHoldRef.current.delete(canon);
          }
        }

        const problemEntries = universe.markets
          .map((m) => ({ symbol: m.symbol, diag: classifyMarketAvailability(m) }))
          .filter(
            (item) =>
              item.diag.status === 'MISSING' ||
              item.diag.status === 'SELECT_FAILED' ||
              item.diag.status === 'TRADING_DISABLED'
          );
        const unavailableKey = problemEntries
          .map((item) => `${item.symbol}:${item.diag.status}`)
          .join(',');
        if (unavailableKey !== lastUnavailableKeyRef.current) {
          lastUnavailableKeyRef.current = unavailableKey;
          if (problemEntries.length > 0) {
            appendLog(
              `Unavailable MT5 symbols: ${problemEntries
                .map((item) => `${item.symbol} (${item.diag.detail})`)
                .join('; ')}`,
              'warning',
              'info'
            );
          }
        }

        const matchedSym =
          universe.markets.find((s) => s.symbol === activeSelectedSymbol) ||
          universe.markets.find((s) => symbolsMatchCanonical(s.symbol, activeSelectedSymbol)) ||
          universe.markets.find((s) => s.tradable !== false) ||
          universe.markets[0];
        const targetSymbol = matchedSym.symbol;

        if (targetSymbol !== activeSelectedSymbol) {
          selectedSymbolRef.current = targetSymbol;
          setSelectedSymbol(targetSymbol);
        }

        const tickTimes = symResp.symbols
          .map((s) => s.tickTime ?? 0)
          .filter((t) => t > 1_000_000_000);
        const brokerNowSec =
          symResp.serverTime && symResp.serverTime > 1_000_000_000
            ? symResp.serverTime
            : status.serverTime && status.serverTime > 1_000_000_000
            ? status.serverTime
            : tickTimes.length > 0
            ? Math.max(...tickTimes)
            : 0;
        const resolvedOffsetSec = symResp.serverUtcOffsetSec ?? status.serverUtcOffsetSec;
        if (brokerNowSec > 1_000_000_000) {
          brokerClockAnchorRef.current = {
            serverTimeSec: brokerNowSec,
            syncedAtMs: Date.now(),
            offsetSec: resolvedOffsetSec,
          };
          setBridgeServerTimeSec(brokerNowSec);
          setBridgeUtcOffsetSec(resolvedOffsetSec);
        }

        const timeframeChanged = lastLoadedTimeframeRef.current !== fetchTimeframe;
        const refreshPlan = selectSymbolsForCandleRefresh({
          universeMarkets: universe.markets,
          prevMarkets: marketsRef.current,
          targetSymbol,
          timeframe: fetchTimeframe,
          timeframeChanged,
          requiredBars: activeCandleLimit,
          brokerNowSec,
          roundRobinIdx: scannerCandleIdxRef.current,
        });
        scannerCandleIdxRef.current = refreshPlan.nextRoundRobinIdx;

        const fetchedCandlesMap = new Map<string, MarketSymbol['candles']>();
        let updatedTrendCandles = pivotTrendCandlesRef.current;
        const newlyFetchedTrendMap: Record<string, Candle[]> = {};

        await Promise.allSettled(
          refreshPlan.symbolsToFetch.map(async (symName) => {
            try {
              const bars = await client.getCandles(symName, fetchTimeframe, activeCandleLimit);
              if (bars.length > 0) {
                fetchedCandlesMap.set(symName, bars);
                if (symName === targetSymbol) {
                  lastCandleErrorKeyRef.current = '';
                }
              }
            } catch (err) {
              if (symName === targetSymbol) {
                const errKey = `${targetSymbol}:${fetchTimeframe}`;
                if (lastCandleErrorKeyRef.current !== errKey) {
                  lastCandleErrorKeyRef.current = errKey;
                  const msg = err instanceof Error ? err.message : 'No historical candles returned';
                  appendLog(
                    `Chart data warning (${targetSymbol} ${fetchTimeframe}): ${msg}`,
                    'warning',
                    'chart'
                  );
                }
              }
            }

            if (isPivotStrategy && activePivot.trendTimeframe !== activePivot.entryTimeframe) {
              try {
                const trendBars = await client.getCandles(
                  symName,
                  activePivot.trendTimeframe,
                  trendLimit
                );
                if (trendBars.length > 0) {
                  newlyFetchedTrendMap[symName] = trendBars;
                }
              } catch {
                // Fall back smoothly to causal resampling of entry candles
              }
            }
          })
        );

        if (Object.keys(newlyFetchedTrendMap).length > 0) {
          updatedTrendCandles = { ...updatedTrendCandles, ...newlyFetchedTrendMap };
          setPivotTrendCandles((prev) => ({ ...prev, ...newlyFetchedTrendMap }));
        }

        if (fetchedCandlesMap.size > 0) {
          lastLoadedTimeframeRef.current = fetchTimeframe;
        }

        setMarkets((prevMarkets) => {
          return universe.markets.map((sym) => {
            const prevSym = prevMarkets.find((p) => p.symbol === sym.symbol);
            const freshlyFetched = fetchedCandlesMap.get(sym.symbol);
            let candles: MarketSymbol['candles'];
            if (freshlyFetched && freshlyFetched.length > 0) {
              candles = freshlyFetched;
            } else if (
              !timeframeChanged &&
              prevSym?.candles?.length &&
              isMarketEligibleForCandleFetch(sym)
            ) {
              candles = [...prevSym.candles];
              if (sym.bid > 0) {
                const lastBar = candles[candles.length - 1];
                if (!lastBar.time || !sym.tickTime || sym.tickTime >= lastBar.time) {
                  candles[candles.length - 1] = {
                    ...lastBar,
                    close: sym.bid,
                    high: Number(Math.max(lastBar.high, sym.bid).toFixed(sym.decimals)),
                    low: Number(
                      (lastBar.low > 0 ? Math.min(lastBar.low, sym.bid) : sym.bid).toFixed(
                        sym.decimals
                      )
                    ),
                  };
                }
              }
            } else {
              candles = [];
            }

            let dayChange = sym.dayChange;
            let dayChangePct = sym.dayChangePct;
            if (dayChange === 0 && candles.length > 1 && sym.bid > 0) {
              const firstOpen = candles[0].open;
              if (firstOpen > 0) {
                dayChange = Number((sym.bid - firstOpen).toFixed(sym.decimals));
                dayChangePct = Number((((sym.bid - firstOpen) / firstOpen) * 100).toFixed(2));
              }
            }

            const enriched: MarketSymbol = {
              ...sym,
              dayChange,
              dayChangePct,
              candles,
            };
            const evalRes = evaluateSelectedStrategy(
              enriched,
              activeSettings,
              activePivot,
              updatedTrendCandles,
              acct.balance,
              manualLotsRef.current,
              activeTrendPullback,
              brokerNowSec > 0 ? brokerNowSec : undefined
            );
            return {
              ...enriched,
              confluenceScore: evalRes.score,
              bias: evalRes.bias,
            };
          });
        });

        await runLiveFastProfitProtection(positions, liveProtectionMarkets);
        await runImmediateHedgeCycle({
          positions,
          history,
          liveMarkets: liveProtectionMarkets,
          account: acct,
          mode: 'LIVE_MT5',
          serverTimeSec: posSnap.serverTime ?? (brokerNowSec > 0 ? brokerNowSec : undefined),
        });
        await runAutomaticRecoveryCycle({
          positions,
          history,
          liveMarkets: liveProtectionMarkets,
          account: acct,
          mode: 'LIVE_MT5',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lost connection to local MT5 bridge';
        setBridgeError(msg);
        if (autoTradeRef.current) {
          setAutoTrade(false);
          appendLog(`Bridge disconnect halted Auto Trade: ${msg}`, 'error', 'stop');
        }
      } finally {
        isPollingBridgeRef.current = false;
      }
    },
    [appendLog, runLiveFastProfitProtection, runImmediateHedgeCycle, runAutomaticRecoveryCycle]
  );

  // Hydrate persisted settings before probing local MT5 bridge on startup
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let hydratedOverrides:
        | {
            selectedSymbol: string;
            settings: TradingSettings;
            pivotEngulfing: PivotEngulfingConfig;
            trendPullback: TrendPullbackConfig;
            disabledSymbols: string[];
          }
        | undefined;

      let hydratedTerminalPath = '';

      try {
        const loaded = await loadPersistedSettings();
        if (cancelled) return;

        if (loaded?.exists && loaded.data) {
          const restored = loaded.data;
          const disabledSet = new Set(restored.disabledSymbols);
          const restoredTerminalPath =
            typeof restored.mt5TerminalPath === 'string' ? restored.mt5TerminalPath.trim() : '';
          hydratedTerminalPath = restoredTerminalPath;
          const restoredPivot = restored.pivotEngulfing
            ? validatePivotEngulfingConfig(restored.pivotEngulfing).normalized
            : {
                ...DEFAULT_PIVOT_ENGULFING_CONFIG,
                tradingSymbols: [...DEFAULT_PIVOT_ENGULFING_CONFIG.tradingSymbols],
              };
          const restoredTrendPullback = restored.trendPullback
            ? validateTrendPullbackConfig(restored.trendPullback).normalized
            : {
                ...DEFAULT_TREND_PULLBACK_CONFIG,
                tradingSymbols: [...DEFAULT_TREND_PULLBACK_CONFIG.tradingSymbols],
              };
          const restoredKillSwitch = restored.equityKillSwitch
            ? validateEquityKillSwitchConfig(restored.equityKillSwitch).normalized
            : { ...DEFAULT_EQUITY_KILL_SWITCH };
          const restoredEmergencyStop = restored.emergencyEquityStop
            ? validateEmergencyEquityStopConfig(restored.emergencyEquityStop).normalized
            : { ...DEFAULT_EMERGENCY_EQUITY_STOP };
          const restoredFastProfit = restored.fastProfitProtection
            ? validateFastProfitProtectionConfig(restored.fastProfitProtection).normalized
            : { ...DEFAULT_FAST_PROFIT_PROTECTION };
          const restoredImmediateHedge = restored.immediateHedge
            ? validateImmediateHedgeConfig(restored.immediateHedge).normalized
            : createDefaultImmediateHedgeConfig();
          const restoredAutomaticRecovery = restored.automaticRecovery
            ? validateAutomaticRecoveryConfig(restored.automaticRecovery).normalized
            : createDefaultAutomaticRecoveryConfig();

          selectedSymbolRef.current = restored.selectedSymbol;
          mt5TerminalPathRef.current = restoredTerminalPath;
          settingsRef.current = restored.settings;
          pivotEngulfingRef.current = restoredPivot;
          trendPullbackRef.current = restoredTrendPullback;
          equityKillSwitchRef.current = restoredKillSwitch;
          emergencyEquityStopRef.current = restoredEmergencyStop;
          fastProfitProtectionRef.current = restoredFastProfit;
          immediateHedgeRef.current = restoredImmediateHedge;
          automaticRecoveryRef.current = restoredAutomaticRecovery;
          hydratedOverrides = {
            selectedSymbol: restored.selectedSymbol,
            settings: restored.settings,
            pivotEngulfing: restoredPivot,
            trendPullback: restoredTrendPullback,
            disabledSymbols: restored.disabledSymbols,
          };

          const restoredSnapshotKey = buildSettingsSnapshotKey({
            mt5TerminalPath: restoredTerminalPath,
            settings: restored.settings,
            manualLots: restored.manualLots,
            selectedSymbol: restored.selectedSymbol,
            scannerEnabled: restored.scannerEnabled,
            disabledSymbols: restored.disabledSymbols,
            preferredAccountMode: restored.preferredAccountMode,
            pivotEngulfing: restoredPivot,
            trendPullback: restoredTrendPullback,
            equityKillSwitch: restoredKillSwitch,
            emergencyEquityStop: restoredEmergencyStop,
            fastProfitProtection: restoredFastProfit,
            immediateHedge: restoredImmediateHedge,
            automaticRecovery: restoredAutomaticRecovery,
          });
          lastSavedSnapshotRef.current = restoredSnapshotKey;
          latestPayloadRef.current = {
            ...restored,
            mt5TerminalPath: restoredTerminalPath,
            pivotEngulfing: restoredPivot,
            trendPullback: restoredTrendPullback,
            equityKillSwitch: restoredKillSwitch,
            emergencyEquityStop: restoredEmergencyStop,
            fastProfitProtection: restoredFastProfit,
            immediateHedge: restoredImmediateHedge,
            automaticRecovery: restoredAutomaticRecovery,
          };
          pendingUnsavedRef.current = false;

          setMt5TerminalPath(restoredTerminalPath);
          setSettings(restored.settings);
          setPivotEngulfing(restoredPivot);
          setTrendPullback(restoredTrendPullback);
          setEquityKillSwitch(restoredKillSwitch);
          setEmergencyEquityStop(restoredEmergencyStop);
          setInlineNextTarget(String(restoredKillSwitch.targetAmount));
          setFastProfitProtection(restoredFastProfit);
          setImmediateHedge(restoredImmediateHedge);
          setAutomaticRecovery(restoredAutomaticRecovery);
          setManualLots(restored.manualLots);
          setSelectedSymbol(restored.selectedSymbol);
          setScannerEnabled(restored.scannerEnabled);
          setAccountMode(restored.preferredAccountMode);
          // Safety invariant: always start with Auto Trade OFF and require explicit REAL confirmation
          setAutoTrade(false);
          setRealConfirmed(false);
          setMarkets((prev) =>
            prev.map((m) => {
              const updatedMkt = { ...m, enabled: !disabledSet.has(m.symbol) };
              const evalRes = evaluateSelectedStrategy(
                updatedMkt,
                restored.settings,
                restoredPivot,
                {},
                simBalance,
                restored.manualLots,
                restoredTrendPullback
              );
              return { ...updatedMkt, confluenceScore: evalRes.score, bias: evalRes.bias };
            })
          );
          setLastSavedAt(restored.updatedAt || null);
          setHasUnsavedChanges(false);

          if (restoredKillSwitch.triggered) {
            appendLog(
              `${PROFIT_TARGET_BANNER_TEXT} (Adjust Equity Goal, set a new target, or turn off to resume Auto Trade)`,
              'warning',
              'stop'
            );
          }
          if (restoredEmergencyStop.triggered) {
            appendLog(
              `${EMERGENCY_EQUITY_STOP_BANNER_TEXT} (Reset Emergency Equity Floor when ready)`,
              'error',
              'stop'
            );
          }

          if (loaded.migrated) {
            appendLog(
              'Migrated Trend-Pullback Confluence to Allow All Market Hours (preserved all user settings)',
              'info',
              'check'
            );
          }

          if (loaded.restoredFromBackup) {
            appendLog('Recovered saved settings from backup profile', 'warning', 'info');
          } else {
            const activeTf =
              restored.settings.strategy === 'Pivot Engulfing'
                ? restoredPivot.entryTimeframe
                : restored.settings.strategy === 'Trend-Pullback Confluence'
                ? restoredTrendPullback.entryTimeframe
                : restored.settings.timeframe;
            appendLog(
              `Restored saved settings (${restored.selectedSymbol} · ${activeTf} · ${restored.settings.strategy} · ${restored.manualLots.toFixed(2)} lots)`,
              'info',
              'check'
            );
          }
        } else {
          lastSavedSnapshotRef.current = buildSettingsSnapshotKey({
            unrestrictedMarketHoursMigrated: true,
            mt5TerminalPath: '',
            settings: INITIAL_SETTINGS,
            manualLots: 0.1,
            selectedSymbol: 'XAUUSDm',
            scannerEnabled: true,
            disabledSymbols: [],
            preferredAccountMode: 'DEMO',
            pivotEngulfing: DEFAULT_PIVOT_ENGULFING_CONFIG,
            trendPullback: DEFAULT_TREND_PULLBACK_CONFIG,
            equityKillSwitch: DEFAULT_EQUITY_KILL_SWITCH,
            emergencyEquityStop: DEFAULT_EMERGENCY_EQUITY_STOP,
            fastProfitProtection: DEFAULT_FAST_PROFIT_PROTECTION,
            immediateHedge: createDefaultImmediateHedgeConfig(),
            automaticRecovery: createDefaultAutomaticRecoveryConfig(),
          });
        }

        // Load persisted hedge & recovery baskets cleanly across restarts
        const [restoredBaskets, restoredRecoveryBaskets] = await Promise.all([
          loadPersistedHedgeBasketsClient().catch(() => []),
          loadPersistedRecoveryBasketsClient().catch(() => []),
        ]);
        if (!cancelled && Array.isArray(restoredBaskets) && restoredBaskets.length > 0) {
          hedgeBasketsRef.current = restoredBaskets;
          setHedgeBaskets(restoredBaskets);
        }
        hasHydratedBasketsRef.current = true;
        if (!cancelled && Array.isArray(restoredRecoveryBaskets) && restoredRecoveryBaskets.length > 0) {
          recoveryBasketsRef.current = restoredRecoveryBaskets;
          setRecoveryBaskets(restoredRecoveryBaskets);
        }
        hasHydratedRecoveryBasketsRef.current = true;
      } catch {
        // Keep safe defaults if local storage read fails
      } finally {
        if (!cancelled) {
          hasHydratedSettingsRef.current = true;
        }
      }

      if (cancelled) return;

      try {
        const terminalsResp = await bridgeClientRef.current.getTerminals().catch(() => null);
        if (!cancelled && terminalsResp) {
          setDetectedTerminals(terminalsResp.detected);
        }
        if (
          !cancelled &&
          hydratedTerminalPath &&
          terminalsResp &&
          terminalsResp.activePath.toLowerCase() !== hydratedTerminalPath.toLowerCase()
        ) {
          await bridgeClientRef.current.selectTerminal(hydratedTerminalPath).catch(() => null);
        }

        const health = await bridgeClientRef.current.checkHealth();
        if (cancelled || !health.ok) return;
        if (health.mt5_connected) {
          setDataSourceMode('LIVE_MT5');
          appendLog('Connected to local Windows MT5 Bridge', 'success', 'check');
          await syncFromLiveBridge(hydratedOverrides);
        } else {
          try {
            const status = await bridgeClientRef.current.getStatus();
            if (!cancelled) {
              setBridgeStatus(status);
              const detail =
                status.lastError ||
                'MetaTrader 5 terminal is not running or not signed in to a broker account.';
              setBridgeError(detail);
              appendLog(
                `Local MT5 Bridge active on 127.0.0.1:18765 — ${detail} Running in Simulated Preview until MT5 is signed in.`,
                'warning',
                'stop'
              );
            }
          } catch {
            // Keep preview clean if authenticated status probe fails
          }
        }
      } catch {
        // Stay cleanly in Preview Simulation mode when no local Windows bridge is running
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshDetectedTerminals = useCallback(async () => {
    setLoadingTerminals(true);
    try {
      const resp = await bridgeClientRef.current.getTerminals();
      setDetectedTerminals(resp.detected);
      setBridgeStatus((prev) =>
        prev ? { ...prev, mt5Installed: resp.mt5Installed } : prev
      );
    } catch {
      // Bridge offline — keep previous detected list
    } finally {
      setLoadingTerminals(false);
    }
  }, []);

  const handleSelectTerminalPath = useCallback(
    async (targetPath: string) => {
      const cleaned = targetPath.trim();
      setMt5TerminalPath(cleaned);
      mt5TerminalPathRef.current = cleaned;
      setBridgeError(null);

      try {
        const res = await bridgeClientRef.current.selectTerminal(cleaned);
        setBridgeStatus(res.status);
        if (res.connected) {
          setDataSourceMode('LIVE_MT5');
          setAutoTrade(false);
          setRealConfirmed(false);
          await syncFromLiveBridge();
          await refreshDetectedTerminals();
          appendLog(
            `Connected MT5 Bridge to ${res.status.company || 'Broker'} (${res.status.server || 'Live'})`,
            'success',
            'check'
          );
        } else {
          setBridgeError(
            res.status.lastError ||
              'Terminal selected. Ensure MetaTrader 5 is open, signed into your broker account, and Algo Trading is enabled.'
          );
          appendLog(
            res.status.lastError || `Selected MT5 terminal path (${cleaned || 'Auto-Detect'})`,
            'warning',
            'info'
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Saved terminal path locally (start the Windows MT5 Bridge to connect).';
        setBridgeError(msg);
        appendLog(msg, 'warning', 'info');
      }
    },
    [appendLog, refreshDetectedTerminals, syncFromLiveBridge]
  );

  const handleBrowseTerminalPath = useCallback(async (): Promise<string | null> => {
    const res = await browseForTerminalPath();
    if (!res.canceled && res.path) {
      await handleSelectTerminalPath(res.path);
      return res.path;
    }
    if (res.unsupported) {
      return null;
    }
    return '';
  }, [handleSelectTerminalPath]);

  const handleConnectBridge = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setBridgeConnecting(true);
    setBridgeError(null);

    try {
      await refreshDetectedTerminals();
      const status = await bridgeClientRef.current.getStatus();
      setBridgeStatus(status);
      if (!status.mt5Connected) {
        setBridgeError(status.lastError || 'Bridge reachable, but MT5 terminal is not logged in.');
        appendLog(status.lastError || 'MT5 terminal not connected', 'warning', 'stop');
      } else {
        setDataSourceMode('LIVE_MT5');
        setAutoTrade(false);
        setRealConfirmed(false);
        await syncFromLiveBridge();
        setBridgeModalOpen(false);
        appendLog(
          `Live MT5 Bridge Active (${status.company ? `${status.company} · ` : ''}${status.server})`,
          'success',
          'check'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach local MT5 bridge';
      setBridgeError(msg);
      appendLog(`Bridge connection failed: ${msg}`, 'error', 'stop');
    } finally {
      setBridgeConnecting(false);
    }
  };

  const handleSwitchToSimulation = () => {
    setAutoTrade(false);
    setDataSourceMode('SIMULATION');
    setLiveAccount(null);
    setBridgeStatus(null);
    setBridgeError(null);
    setMarkets(INITIAL_MARKETS);
    positionMarketsRef.current = INITIAL_MARKETS;
    setTotalAvailableSymbols(INITIAL_MARKETS.length);
    setOpenTrades(INITIAL_OPEN_TRADES);
    setSelectedSymbol('XAUUSDm');
    appendLog('Switched to Preview Simulation Mode (fabricated demo data)', 'info', 'info');
  };

  // Order execution (supports both LIVE_MT5 verified execution & SIMULATION fallback)
  const executeOrder = useCallback(
    async (
      symbolName: string,
      side: OrderSide,
      lots: number,
      source: 'MANUAL' | 'AUTO',
      overrides?: { slPips?: number; tpPips?: number }
    ) => {
      if (source === 'AUTO') {
        if (emergencyStoppedRef.current) {
          return;
        }
        const liveEq =
          dataSourceModeRef.current === 'LIVE_MT5'
            ? bridgeConnectedRef.current && liveAccountRef.current
              ? liveAccountRef.current.equity
              : null
            : Number(
                (
                  simBalanceRef.current +
                  openTradesRef.current.reduce((sum, t) => sum + t.profit, 0)
                ).toFixed(2)
              );
        const emergencyCheck = evaluateEmergencyEquityStop(emergencyEquityStopRef.current, {
          dataSourceMode: dataSourceModeRef.current,
          mt5Connected: bridgeConnectedRef.current,
          equity: liveEq,
        });
        if (!emergencyCheck.canExecuteAutoTrade) {
          if (
            emergencyCheck.reachedNow &&
            !emergencyEquityStopRef.current.triggered &&
            liveEq !== null
          ) {
            const nextStop = triggerEmergencyEquityStopState(
              emergencyEquityStopRef.current,
              liveEq
            );
            emergencyEquityStopRef.current = nextStop;
            setEmergencyEquityStop(nextStop);
            setAutoTrade(false);
            appendLog(nextStop.triggeredReason || EMERGENCY_EQUITY_STOP_BANNER_TEXT, 'error', 'stop');
          } else if (autoTradeRef.current) {
            setAutoTrade(false);
            appendLog(
              `Auto order blocked: ${emergencyCheck.statusMessage || EMERGENCY_EQUITY_STOP_BANNER_TEXT}`,
              'error',
              'stop'
            );
          }
          return;
        }
        const killCheck = evaluateEquityKillSwitch(equityKillSwitchRef.current, {
          dataSourceMode: dataSourceModeRef.current,
          mt5Connected: bridgeConnectedRef.current,
          equity: liveEq,
        });
        if (!killCheck.canExecuteAutoTrade) {
          if (killCheck.reachedNow && !equityKillSwitchRef.current.triggered && liveEq !== null) {
            if (executeEquityGoalTargetActionRef.current) {
              await executeEquityGoalTargetActionRef.current(equityKillSwitchRef.current, liveEq);
            } else {
              const nextKill = triggerEquityKillSwitchState(equityKillSwitchRef.current, liveEq);
              equityKillSwitchRef.current = nextKill;
              setEquityKillSwitch(nextKill);
              setAutoTrade(false);
              appendLog(nextKill.triggeredReason || PROFIT_TARGET_BANNER_TEXT, 'error', 'stop');
            }
          } else if (autoTradeRef.current) {
            setAutoTrade(false);
            appendLog(
              `Auto order blocked: ${killCheck.statusMessage || PROFIT_TARGET_BANNER_TEXT}`,
              'warning',
              'stop'
            );
          }
          return;
        }
      }

      if (openTrades.length >= settings.maxOpenTrades) {
        appendLog(
          `Order Skipped: Max open trades (${settings.maxOpenTrades}) reached`,
          'warning',
          'stop'
        );
        return;
      }

      if (!isApprovedInstrumentSymbol(symbolName)) {
        appendLog(
          `Order Rejected (${symbolName}): Restricted to EURUSD, USDJPY, GBPUSD, AUDUSD, USDCAD, XAUUSD, BTCUSD, ETHUSD only`,
          'error',
          'stop'
        );
        return;
      }

      const market = markets.find((m) => m.symbol === symbolName);
      if (!market) return;

      if (market.tradable === false) {
        appendLog(
          `Order Rejected (${market.symbol}): ${market.untradableReason || 'Untradable'}`,
          'error',
          'stop'
        );
        return;
      }

      const activeMarginMode =
        dataSourceMode === 'LIVE_MT5'
          ? liveAccountRef.current?.marginMode ?? bridgeStatus?.marginMode
          : 'HEDGING';
      if (activeMarginMode === 'NETTING') {
        const existingOnSymbol = openTradesRef.current.find((t) =>
          symbolsMatchCanonical(t.symbol, symbolName)
        );
        if (existingOnSymbol) {
          if (source === 'AUTO') {
            appendLog(
              `Netting Account Check (${symbolName}): Position #${existingOnSymbol.id} already open — skipping overlapping auto entry`,
              'info',
              'info'
            );
            return;
          }
          if (existingOnSymbol.type !== side) {
            appendLog(
              `Netting Account Notice: Manual ${side} ${symbolName} will net/reduce existing ${existingOnSymbol.type} #${existingOnSymbol.id}`,
              'warning',
              'info'
            );
          }
        }
      }

      if (accountMode === 'REAL' && !realConfirmed) {
        setShowRealConfirmModal(true);
        appendLog('REAL mode order paused pending explicit user confirmation', 'warning', 'stop');
        return;
      }

      const dedupeKey = `${symbolName}:${side}:${source}`;
      if (inFlightOrderKeysRef.current.has(dedupeKey)) {
        return;
      }

      const usingDefaultSlTp = !overrides;
      const effectiveSlPips = overrides?.slPips ?? settings.stopLossPips;
      const effectiveTpPips = !settings.enableTakeProfit
        ? 0
        : overrides?.tpPips ?? settings.takeProfitPips;

      if (usingDefaultSlTp) {
        const slTpCheck = validateSlTpSettings(
          settings.enableTakeProfit,
          settings.takeProfitPips,
          settings.stopLossPips
        );
        if (!slTpCheck.valid) {
          const firstErr =
            slTpCheck.errors.stopLossPips ||
            slTpCheck.errors.takeProfitPips ||
            'Invalid Stop Loss / Take Profit settings';
          appendLog(`Order Rejected (${symbolName} ${side}): ${firstErr}`, 'error', 'stop');
          return;
        }
      }

      if (dataSourceMode === 'LIVE_MT5') {
        if (!bridgeStatus?.mt5Connected) {
          appendLog('Order Blocked: MT5 Bridge disconnected', 'error', 'stop');
          return;
        }
        inFlightOrderKeysRef.current.add(dedupeKey);
        try {
          const clientOrderId = `${dedupeKey}:${Date.now()}`;
          const res = await bridgeClientRef.current.placeOrder({
            symbol: symbolName,
            side,
            lots,
            slPips: effectiveSlPips,
            tpPips: effectiveTpPips,
            expectedMode: accountMode,
            confirmReal: realConfirmed,
            source,
            comment: source === 'MANUAL' ? BOT_MANUAL_COMMENT : BOT_AUTO_COMMENT,
            clientOrderId,
          });
          positionFirstSeenMsRef.current.set(res.position_ticket, Date.now());
          recordBotTrade({
            ticket: res.position_ticket,
            symbol: res.symbol,
            side: res.side,
            role: source === 'MANUAL' ? 'MANUAL' : 'AUTO',
            comment: res.position_comment || (source === 'MANUAL' ? BOT_MANUAL_COMMENT : BOT_AUTO_COMMENT),
            openedAt: new Date().toISOString(),
          });
          appendLog(
            `Verified ${res.side} #${res.position_ticket}: ${res.symbol} (${res.lots.toFixed(
              2
            )} lots) @ ${res.entry_price.toFixed(market.decimals)}`,
            'success',
            'check'
          );
          await syncFromLiveBridge();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Broker order rejected';
          if (/market closed|10018|trading disabled|close-only|10017/i.test(msg)) {
            const canon = resolveApprovedInstrumentBase(symbolName) ?? symbolName;
            marketClosedHoldRef.current.set(canon, {
              lastTickTime: market.tickTime ?? 0,
              untilMs: Date.now() + 180_000,
            });
          }
          appendLog(`Order Rejected (${symbolName} ${side}): ${msg}`, 'error', 'stop');
        } finally {
          inFlightOrderKeysRef.current.delete(dedupeKey);
        }
        return;
      }

      // Preview Simulation Mode execution using verified pip conversion (no silent SL/TP modification)
      const simPoint =
        market.point && market.point > 0
          ? market.point
          : market.category === 'Forex'
          ? market.pipSize / 10
          : Math.pow(10, -market.decimals);
      const stopCalc = calculateOrderStopsFromPips({
        side,
        bid: market.bid,
        ask: market.ask,
        stopLossPips: effectiveSlPips,
        takeProfitPips: effectiveTpPips,
        enableTakeProfit: effectiveTpPips > 0,
        symbolSpec: {
          symbol: market.symbol,
          decimals: market.decimals,
          point: simPoint,
          pipSize: market.pipSize,
        },
      });
      const entryPrice = stopCalc.ok
        ? stopCalc.entryPrice
        : side === 'BUY'
        ? market.ask
        : market.bid;
      const sl = stopCalc.ok
        ? stopCalc.sl
        : Number(
            (side === 'BUY'
              ? entryPrice - effectiveSlPips * market.pipSize
              : entryPrice + effectiveSlPips * market.pipSize
            ).toFixed(market.decimals)
          );
      const tp =
        effectiveTpPips <= 0
          ? 0
          : stopCalc.ok
          ? stopCalc.tp
          : Number(
              (side === 'BUY'
                ? entryPrice + effectiveTpPips * market.pipSize
                : entryPrice - effectiveTpPips * market.pipSize
              ).toFixed(market.decimals)
            );

      const simOpenMs = Date.now();
      const newTrade: OpenTrade = {
        id: nextSimTradeIdRef.current++,
        symbol: market.symbol,
        type: side,
        lots,
        entryPrice: Number(entryPrice.toFixed(market.decimals)),
        sl,
        tp,
        profit: Number((-(market.spreadPips * lots * 0.5)).toFixed(2)),
        openedAt: formatTimestamp(new Date()),
        openTimestampMs: simOpenMs,
        comment: source === 'MANUAL' ? BOT_MANUAL_COMMENT : BOT_AUTO_COMMENT,
        source,
      };
      positionFirstSeenMsRef.current.set(newTrade.id, simOpenMs);
      recordBotTrade({
        ticket: newTrade.id,
        symbol: market.symbol,
        side,
        role: source === 'MANUAL' ? 'MANUAL' : 'AUTO',
        comment: newTrade.comment,
        openedAt: new Date().toISOString(),
      });

      setOpenTrades((prev) => [newTrade, ...prev]);
      appendLog(
        `[SIM] ${source === 'MANUAL' ? 'Manual ' : ''}${side} Executed: ${
          market.symbol
        } (${lots.toFixed(2)} lots) @ ${entryPrice.toFixed(market.decimals)}${
          tp === 0 ? ' (No TP)' : ''
        }`,
        'success',
        'check'
      );
    },
    [
      openTrades.length,
      settings.maxOpenTrades,
      settings.enableTakeProfit,
      settings.stopLossPips,
      settings.takeProfitPips,
      markets,
      accountMode,
      realConfirmed,
      dataSourceMode,
      bridgeStatus?.mt5Connected,
      appendLog,
      syncFromLiveBridge,
    ]
  );

  const handleManualTrade = (side: OrderSide) => {
    emergencyStoppedRef.current = false;
    setEmergencyStopped(false);
    void executeOrder(activeMarket.symbol, side, manualLots, 'MANUAL');
  };

  const handleCloseTrade = useCallback(
    async (tradeId: number, reason: ClosedTrade['closeReason'] = 'Manual Close') => {
      if (dataSourceMode === 'LIVE_MT5') {
        try {
          const res = await bridgeClientRef.current.closePosition(tradeId);
          appendLog(
            `Closed MT5 Position #${res.ticket} @ ${res.close_price}`,
            'success',
            'order'
          );
          await syncFromLiveBridge();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Failed to close MT5 position';
          appendLog(`Close Failed (#${tradeId}): ${msg}`, 'error', 'stop');
        }
        return;
      }

      setOpenTrades((prev) => {
        const target = prev.find((t) => t.id === tradeId);
        if (!target) return prev;
        const mkt = markets.find((m) => m.symbol === target.symbol);
        const closePrice = mkt ? (target.type === 'BUY' ? mkt.bid : mkt.ask) : target.entryPrice;

        setSimBalance((b) => Number((b + target.profit).toFixed(2)));
        setClosedTrades((hist) => [
          {
            ...target,
            closePrice,
            closedAt: formatTimestamp(new Date()),
            closeReason: reason,
          },
          ...hist,
        ]);

        const simCurrency = liveAccountRef.current?.currency || 'USD';
        appendLog(
          `[SIM] Closed #${target.id} ${target.symbol} ${target.type} (${
            target.profit >= 0 ? '+' : ''
          }${target.profit.toFixed(2)} ${simCurrency})`,
          target.profit >= 0 ? 'success' : 'warning',
          'order'
        );

        return prev.filter((t) => t.id !== tradeId);
      });
    },
    [dataSourceMode, markets, appendLog, syncFromLiveBridge]
  );

  const handleCloseAllTrades = useCallback(async () => {
    if (openTrades.length === 0) return;
    if (dataSourceMode === 'LIVE_MT5') {
      for (const t of openTrades) {
        await handleCloseTrade(t.id, 'Manual Close');
      }
      return;
    }

    let totalRealized = 0;
    const nowStr = formatTimestamp(new Date());
    const closedBatch: ClosedTrade[] = openTrades.map((t) => {
      totalRealized += t.profit;
      const mkt = markets.find((m) => m.symbol === t.symbol);
      const closePrice = mkt ? (t.type === 'BUY' ? mkt.bid : mkt.ask) : t.entryPrice;
      return { ...t, closePrice, closedAt: nowStr, closeReason: 'Manual Close' };
    });

    setSimBalance((b) => Number((b + totalRealized).toFixed(2)));
    setClosedTrades((hist) => [...closedBatch, ...hist]);
    setOpenTrades([]);
    const simCurrency = liveAccountRef.current?.currency || 'USD';
    appendLog(
      `[SIM] Closed all ${closedBatch.length} positions (${totalRealized >= 0 ? '+' : ''}${totalRealized.toFixed(
        2
      )} ${simCurrency})`,
      'info',
      'stop'
    );
  }, [openTrades, dataSourceMode, markets, handleCloseTrade, appendLog]);

  const totalFloatingPnL = useMemo(
    () => openTrades.reduce((sum, t) => sum + t.profit, 0),
    [openTrades]
  );

  const monitoredEquity = useMemo<number | null>(() => {
    if (dataSourceMode === 'LIVE_MT5') {
      if (!bridgeStatus?.mt5Connected || !liveAccount || !Number.isFinite(liveAccount.equity)) {
        return null;
      }
      return Number(liveAccount.equity.toFixed(2));
    }
    return Number((simBalance + totalFloatingPnL).toFixed(2));
  }, [dataSourceMode, bridgeStatus?.mt5Connected, liveAccount, simBalance, totalFloatingPnL]);

  const slTpValidation = useMemo(
    () =>
      validateSlTpSettings(
        settings.enableTakeProfit,
        settings.takeProfitPips,
        settings.stopLossPips
      ),
    [settings.enableTakeProfit, settings.takeProfitPips, settings.stopLossPips]
  );

  const killSwitchValidation = useMemo(
    () => validateEquityKillSwitchConfig(equityKillSwitch),
    [equityKillSwitch]
  );

  const killSwitchEvaluation = useMemo(
    () =>
      evaluateEquityKillSwitch(equityKillSwitch, {
        dataSourceMode,
        mt5Connected: Boolean(bridgeStatus?.mt5Connected),
        equity: monitoredEquity,
      }),
    [equityKillSwitch, dataSourceMode, bridgeStatus?.mt5Connected, monitoredEquity]
  );

  const emergencyEquityStopValidation = useMemo(
    () => validateEmergencyEquityStopConfig(emergencyEquityStop),
    [emergencyEquityStop]
  );

  const emergencyEquityStopEvaluation = useMemo(
    () =>
      evaluateEmergencyEquityStop(emergencyEquityStop, {
        dataSourceMode,
        mt5Connected: Boolean(bridgeStatus?.mt5Connected),
        equity: monitoredEquity,
      }),
    [emergencyEquityStop, dataSourceMode, bridgeStatus?.mt5Connected, monitoredEquity]
  );

  const handleAutoTradeOn = () => {
    if (emergencyEquityStopEvaluation.triggered || emergencyEquityStopEvaluation.reachedNow) {
      appendLog(
        `Cannot start Auto Trade: ${EMERGENCY_EQUITY_STOP_BANNER_TEXT} (reset Emergency Equity Floor in Settings or banner first)`,
        'error',
        'stop'
      );
      return;
    }
    if (killSwitchEvaluation.triggered || killSwitchEvaluation.reachedNow) {
      appendLog(
        `Cannot start Auto Trade: ${PROFIT_TARGET_BANNER_TEXT} — enter a new Equity Goal target, reset, or turn off Equity Goal to resume Auto Trade`,
        'warning',
        'stop'
      );
      return;
    }
    if (killSwitchEvaluation.failSafeBlocked) {
      appendLog(
        `Cannot start Auto Trade: ${killSwitchEvaluation.statusMessage || 'Equity protection check failed'}`,
        'warning',
        'stop'
      );
      return;
    }
    if (dataSourceMode === 'LIVE_MT5' && !bridgeStatus?.mt5Connected) {
      appendLog('Cannot start Auto Trade: MT5 Bridge disconnected', 'error', 'stop');
      return;
    }
    if (accountMode === 'REAL' && !realConfirmed) {
      setShowRealConfirmModal(true);
      return;
    }
    emergencyStoppedRef.current = false;
    setEmergencyStopped(false);
    if (!autoTrade) {
      setAutoTrade(true);
      const tfLabel =
        settings.strategy === 'Pivot Engulfing'
          ? pivotEngulfing.entryTimeframe
          : settings.strategy === 'Trend-Pullback Confluence'
          ? trendPullback.entryTimeframe
          : settings.timeframe;
      appendLog(`Auto Trade Armed (${settings.strategy} · ${tfLabel})`, 'success', 'rocket');
    }
  };

  const handleAutoTradeOff = () => {
    if (autoTrade) {
      setAutoTrade(false);
      appendLog('Auto Trade Paused by User', 'warning', 'stop');
    }
  };

  // Requirement §5: Emergency STOP halts automated entries & scanner submissions WITHOUT silently liquidating positions
  const handleEmergencyStop = () => {
    autoTradeRef.current = false;
    emergencyStoppedRef.current = true;
    setAutoTrade(false);
    setEmergencyStopped(true);
    appendLog(
      'EMERGENCY STOP ACTIVATED — Automated entries & scanner submissions halted (open positions preserved)',
      'error',
      'stop'
    );
  };

  const handleRefreshScanner = async () => {
    setIsScanning(true);
    if (dataSourceMode === 'LIVE_MT5') {
      appendLog('Refreshing live MarketWatch symbols...', 'info', 'chart');
      await syncFromLiveBridge();
      setIsScanning(false);
      return;
    }

    appendLog(`[SIM] Scanning Markets... ${totalAvailableSymbols} symbols evaluated`, 'info', 'chart');
    const bal = liveAccount?.balance ?? simBalance;
    const serverTs = brokerClockAnchorRef.current?.serverTimeSec;
    setMarkets((prev) =>
      prev.map((m) => {
        const evalRes = evaluateSelectedStrategy(
          m,
          settings,
          pivotEngulfing,
          pivotTrendCandles,
          bal,
          manualLots,
          trendPullback,
          serverTs
        );
        return { ...m, confluenceScore: evalRes.score, bias: evalRes.bias };
      })
    );
    setTimeout(() => setIsScanning(false), 450);
  };

  const toggleMarketEnabled = (symbol: string) => {
    setMarkets((prev) =>
      prev.map((m) => (m.symbol === symbol ? { ...m, enabled: m.enabled === false } : m))
    );
  };

  const updateSetting = <K extends keyof TradingSettings>(key: K, value: TradingSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const updatePivotSetting = <K extends keyof PivotEngulfingConfig>(
    key: K,
    value: PivotEngulfingConfig[K]
  ) => {
    setPivotEngulfing((prev) => ({ ...prev, [key]: value }));
  };

  const updateTrendPullbackSetting = <K extends keyof TrendPullbackConfig>(
    key: K,
    value: TrendPullbackConfig[K]
  ) => {
    setTrendPullback((prev) => ({ ...prev, [key]: value }));
  };

  const updateKillSwitchSetting = <K extends keyof EquityKillSwitchConfig>(
    key: K,
    value: EquityKillSwitchConfig[K]
  ) => {
    setEquityKillSwitch((prev) => {
      const next = updateEquityGoalAndRearm(prev, { [key]: value }, monitoredEquity);
      equityKillSwitchRef.current = next;
      return next;
    });
  };

  const handleUpdateEmergencyEquityStop = <K extends keyof EmergencyEquityStopConfig>(
    key: K,
    value: EmergencyEquityStopConfig[K]
  ) => {
    setEmergencyEquityStop((prev) => {
      const next: EmergencyEquityStopConfig = { ...prev, [key]: value };
      emergencyEquityStopRef.current = next;
      return next;
    });
  };

  const updateFastProfitSetting = <K extends keyof FastProfitProtectionConfig>(
    key: K,
    value: FastProfitProtectionConfig[K]
  ) => {
    setFastProfitProtection((prev) => ({ ...prev, [key]: value }));
  };

  const updateImmediateHedgeSetting = <K extends keyof ImmediateHedgeConfig>(
    key: K,
    value: ImmediateHedgeConfig[K]
  ) => {
    setImmediateHedge((prev) => ({ ...prev, [key]: value }));
  };

  const updateAutomaticRecoverySetting = <K extends keyof AutomaticRecoveryConfig>(
    key: K,
    value: AutomaticRecoveryConfig[K]
  ) => {
    setAutomaticRecovery((prev) => ({ ...prev, [key]: value, martingaleEnabled: false }));
  };

  const pivotValidation = useMemo(
    () => validatePivotEngulfingConfig(pivotEngulfing),
    [pivotEngulfing]
  );

  const trendPullbackValidation = useMemo(
    () => validateTrendPullbackConfig(trendPullback),
    [trendPullback]
  );

  const fastProfitValidation = useMemo(
    () => validateFastProfitProtectionConfig(fastProfitProtection),
    [fastProfitProtection]
  );

  const immediateHedgeValidation = useMemo(
    () => validateImmediateHedgeConfig(immediateHedge),
    [immediateHedge]
  );

  const automaticRecoveryValidation = useMemo(
    () => validateAutomaticRecoveryConfig(automaticRecovery),
    [automaticRecovery]
  );

  // Immediately re-evaluate scanner scores & biases on settings change (never places any trade)
  useEffect(() => {
    const bal = liveAccountRef.current?.balance ?? simBalance;
    const serverTs = brokerClockAnchorRef.current?.serverTimeSec;
    setMarkets((prev) =>
      prev.map((m) => {
        const evalRes = evaluateSelectedStrategy(
          m,
          settings,
          pivotEngulfing,
          pivotTrendCandles,
          bal,
          manualLots,
          trendPullback,
          serverTs
        );
        return { ...m, confluenceScore: evalRes.score, bias: evalRes.bias };
      })
    );
  }, [settings, pivotEngulfing, trendPullback, pivotTrendCandles, simBalance, manualLots]);

  const requestSwitchAccountMode = (nextMode: 'DEMO' | 'REAL') => {
    if (nextMode === 'DEMO') {
      setAccountMode('DEMO');
      setRealConfirmed(false);
      appendLog('Account operating mode set to DEMO', 'info', 'info');
      return;
    }
    setShowRealConfirmModal(true);
  };

  const disabledSymbols = useMemo(
    () =>
      markets
        .filter((m) => m.enabled === false)
        .map((m) => m.symbol)
        .sort(),
    [markets]
  );

  const currentSettingsPayload = useMemo<PersistedSettingsPayload>(
    () => ({
      unrestrictedMarketHoursMigrated: true,
      mt5TerminalPath: mt5TerminalPath.trim(),
      settings,
      manualLots: Number(manualLots.toFixed(2)),
      selectedSymbol,
      scannerEnabled,
      disabledSymbols,
      preferredAccountMode: accountMode,
      pivotEngulfing,
      trendPullback,
      equityKillSwitch,
      emergencyEquityStop,
      fastProfitProtection,
      immediateHedge,
      automaticRecovery,
    }),
    [
      mt5TerminalPath,
      settings,
      manualLots,
      selectedSymbol,
      scannerEnabled,
      disabledSymbols,
      accountMode,
      pivotEngulfing,
      trendPullback,
      equityKillSwitch,
      emergencyEquityStop,
      fastProfitProtection,
      immediateHedge,
      automaticRecovery,
    ]
  );

  const currentSnapshotKey = useMemo(
    () => buildSettingsSnapshotKey(currentSettingsPayload),
    [currentSettingsPayload]
  );

  const performSaveSettings = useCallback(
    async (payload: PersistedSettingsPayload, source: 'manual' | 'auto') => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }

      const slTpCheck = validateSlTpSettings(
        payload.settings.enableTakeProfit,
        payload.settings.takeProfitPips,
        payload.settings.stopLossPips
      );
      if (!slTpCheck.valid) {
        const firstErr =
          slTpCheck.errors.stopLossPips ||
          slTpCheck.errors.takeProfitPips ||
          'Fix invalid Take Profit / Stop Loss pips (1-100) before saving';
        setSaveSettingsError(firstErr);
        if (source === 'manual') {
          appendLog(`Settings save blocked: ${firstErr}`, 'warning', 'stop');
        }
        return;
      }

      if (payload.equityKillSwitch) {
        const killCheck = validateEquityKillSwitchConfig(payload.equityKillSwitch);
        if (!killCheck.valid) {
          const firstErr =
            Object.values(killCheck.errors)[0] ||
            'Fix invalid Equity Goal target before saving';
          setSaveSettingsError(firstErr);
          if (source === 'manual') {
            appendLog(`Settings save blocked: ${firstErr}`, 'warning', 'stop');
          }
          return;
        }
      }

      if (payload.emergencyEquityStop) {
        const stopCheck = validateEmergencyEquityStopConfig(payload.emergencyEquityStop);
        if (!stopCheck.valid) {
          const firstErr =
            Object.values(stopCheck.errors)[0] ||
            'Fix invalid Emergency Equity Floor before saving';
          setSaveSettingsError(firstErr);
          if (source === 'manual') {
            appendLog(`Settings save blocked: ${firstErr}`, 'warning', 'stop');
          }
          return;
        }
      }

      if (payload.fastProfitProtection) {
        const fastCheck = validateFastProfitProtectionConfig(payload.fastProfitProtection);
        if (!fastCheck.valid) {
          const firstErr =
            Object.values(fastCheck.errors)[0] ||
            'Fix invalid Fast Profit Protection pips (1-100) before saving';
          setSaveSettingsError(firstErr);
          if (source === 'manual') {
            appendLog(`Settings save blocked: ${firstErr}`, 'warning', 'stop');
          }
          return;
        }
      }

      if (payload.immediateHedge) {
        const hedgeCheck = validateImmediateHedgeConfig(payload.immediateHedge);
        if (!hedgeCheck.valid) {
          const firstErr =
            Object.values(hedgeCheck.errors)[0] ||
            'Fix invalid Immediate Hedge Management parameters before saving';
          setSaveSettingsError(firstErr);
          if (source === 'manual') {
            appendLog(`Settings save blocked: ${firstErr}`, 'warning', 'stop');
          }
          return;
        }
      }

      if (payload.automaticRecovery) {
        const recCheck = validateAutomaticRecoveryConfig(payload.automaticRecovery);
        if (!recCheck.valid) {
          const firstErr =
            Object.values(recCheck.errors)[0] ||
            'Fix invalid Automatic Recovery Trade System parameters before saving';
          setSaveSettingsError(firstErr);
          if (source === 'manual') {
            appendLog(`Settings save blocked: ${firstErr}`, 'warning', 'stop');
          }
          return;
        }
      }

      if (payload.pivotEngulfing) {
        const check = validatePivotEngulfingConfig(payload.pivotEngulfing);
        if (!check.valid) {
          const firstErr =
            Object.values(check.errors)[0] || 'Fix invalid Pivot Engulfing parameters before saving';
          setSaveSettingsError(firstErr);
          if (source === 'manual') {
            appendLog(`Settings save blocked: ${firstErr}`, 'warning', 'stop');
          }
          return;
        }
      }

      if (payload.trendPullback) {
        const checkTp = validateTrendPullbackConfig(payload.trendPullback);
        if (!checkTp.valid) {
          const firstErr =
            Object.values(checkTp.errors)[0] ||
            'Fix invalid Trend-Pullback Confluence parameters before saving';
          setSaveSettingsError(firstErr);
          if (source === 'manual') {
            appendLog(`Settings save blocked: ${firstErr}`, 'warning', 'stop');
          }
          return;
        }
      }

      setIsSavingSettings(true);
      setSaveSettingsError(null);
      try {
        const res = await savePersistedSettings(payload);
        const persistedKey = buildSettingsSnapshotKey(res.data ?? payload);
        lastSavedSnapshotRef.current = persistedKey;
        setLastSavedAt(res.savedAt);

        const latestKey = latestPayloadRef.current
          ? buildSettingsSnapshotKey(latestPayloadRef.current)
          : persistedKey;
        const stillDirty = latestKey !== persistedKey;
        pendingUnsavedRef.current = stillDirty;
        setHasUnsavedChanges(stillDirty);

        if (source === 'manual') {
          appendLog('Settings saved cleanly (remembered across restarts)', 'success', 'check');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to persist settings';
        setSaveSettingsError(msg);
        if (source === 'manual') {
          appendLog(`Settings save failed: ${msg}`, 'error', 'stop');
        }
      } finally {
        setIsSavingSettings(false);
      }
    },
    [appendLog]
  );

  const handleSaveSettings = useCallback(() => {
    void performSaveSettings(currentSettingsPayload, 'manual');
  }, [performSaveSettings, currentSettingsPayload]);

  const handleConfirmResetKillSwitch = useCallback(() => {
    const nextKill = resetEquityKillSwitchState(equityKillSwitchRef.current, monitoredEquity);
    equityKillSwitchRef.current = nextKill;
    setEquityKillSwitch(nextKill);
    setAutoTrade(false);
    setShowKillSwitchResetModal(false);
    appendLog(
      'Equity Goal target reset & baseline updated (you can edit target or enable Auto Trade anytime)',
      'info',
      'check'
    );
    const nextPayload: PersistedSettingsPayload = {
      ...currentSettingsPayload,
      equityKillSwitch: nextKill,
    };
    void performSaveSettings(nextPayload, 'auto');
  }, [monitoredEquity, currentSettingsPayload, performSaveSettings, appendLog]);

  const handleUpdateKillSwitchAndRearm = useCallback(
    (
      patch: Partial<Pick<EquityKillSwitchConfig, 'enabled' | 'targetType' | 'targetAmount' | 'targetAction'>> & {
        rearm?: boolean;
        resetBaseline?: boolean;
      },
      resumeAutoTrade = false
    ) => {
      const nextKill = updateEquityGoalAndRearm(
        equityKillSwitchRef.current,
        patch,
        monitoredEquity
      );
      equityKillSwitchRef.current = nextKill;
      setEquityKillSwitch(nextKill);
      setInlineNextTarget(String(nextKill.targetAmount));

      const nextPayload: PersistedSettingsPayload = {
        ...currentSettingsPayload,
        equityKillSwitch: nextKill,
      };
      void performSaveSettings(nextPayload, 'auto');

      if (resumeAutoTrade) {
        if (emergencyEquityStopRef.current.triggered || emergencyEquityStopEvaluation.reachedNow) {
          appendLog(
            'Equity Goal updated, but Emergency Equity Floor stop is active — reset floor stop before resuming Auto Trade',
            'warning',
            'stop'
          );
          return;
        }
        const recheck = evaluateEquityKillSwitch(nextKill, {
          dataSourceMode: dataSourceModeRef.current,
          mt5Connected: bridgeConnectedRef.current,
          equity: monitoredEquity,
        });
        if (!recheck.canExecuteAutoTrade) {
          appendLog(
            `Equity Goal updated, but Auto Trade stays paused: ${recheck.statusMessage || 'Current equity already meets this target'}`,
            'warning',
            'stop'
          );
          return;
        }
        if (dataSourceModeRef.current === 'LIVE_MT5' && !bridgeConnectedRef.current) {
          appendLog('Equity Goal updated; connect MT5 terminal before resuming Auto Trade', 'warning', 'info');
          return;
        }
        if (accountModeRef.current === 'REAL' && !realConfirmedRef.current) {
          setShowRealConfirmModal(true);
          return;
        }
        emergencyStoppedRef.current = false;
        setEmergencyStopped(false);
        setAutoTrade(true);
        appendLog(
          `Equity Goal updated (${nextKill.enabled ? `${nextKill.targetType === 'PROFIT_TARGET' ? '+' : ''}${nextKill.targetAmount}` : 'Disabled'}) — Auto Trade resumed`,
          'success',
          'rocket'
        );
      } else {
        appendLog(
          `Equity Goal updated (${nextKill.enabled ? `${nextKill.targetType === 'PROFIT_TARGET' ? '+' : ''}${nextKill.targetAmount}` : 'Disabled'})`,
          'info',
          'check'
        );
      }
    },
    [
      monitoredEquity,
      currentSettingsPayload,
      performSaveSettings,
      appendLog,
      emergencyEquityStopEvaluation.reachedNow,
    ]
  );

  const handleResetEmergencyEquityStop = useCallback(() => {
    const nextStop = resetEmergencyEquityStopState(emergencyEquityStopRef.current);
    emergencyEquityStopRef.current = nextStop;
    setEmergencyEquityStop(nextStop);
    setAutoTrade(false);
    appendLog(
      'Emergency Equity Floor Stop reset (Auto Trade stays OFF until you turn it ON)',
      'info',
      'check'
    );
    void performSaveSettings(
      {
        ...currentSettingsPayload,
        emergencyEquityStop: nextStop,
      },
      'auto'
    );
  }, [currentSettingsPayload, performSaveSettings, appendLog]);

  const executeEquityGoalTargetAction = useCallback(
    async (killCfg: EquityKillSwitchConfig, equityAtTrigger: number) => {
      const nextKill = triggerEquityKillSwitchState(killCfg, equityAtTrigger);
      equityKillSwitchRef.current = nextKill;
      setEquityKillSwitch(nextKill);
      setAutoTrade(false);
      appendLog(nextKill.triggeredReason || PROFIT_TARGET_BANNER_TEXT, 'success', 'check');

      const actionMode = killCfg.targetAction ?? 'PAUSE_NEW_ENTRIES';
      if (actionMode === 'CLOSE_BOT_POSITIONS') {
        const botPositions = openTradesRef.current.filter((t) => isBotManagedTrade(t));
        if (botPositions.length > 0) {
          if (dataSourceModeRef.current === 'LIVE_MT5' && bridgeConnectedRef.current) {
            let closedCount = 0;
            for (const pos of botPositions) {
              try {
                await bridgeClientRef.current.closePosition(pos.id, {
                  expectedMode: accountModeRef.current,
                  confirmReal: realConfirmedRef.current,
                  comment: 'EquityGoalTarget',
                });
                closedCount += 1;
              } catch (err) {
                const msg = err instanceof Error ? err.message : 'Close failed';
                appendLog(
                  `Equity Goal: Failed closing bot position #${pos.id} (${pos.symbol}): ${msg}`,
                  'warning',
                  'stop'
                );
              }
            }
            appendLog(
              `Equity Goal Action: Closed ${closedCount}/${botPositions.length} bot-managed MT5 position(s)`,
              'success',
              'order'
            );
            await syncFromLiveBridge();
          } else {
            for (const pos of botPositions) {
              await handleCloseTrade(pos.id, 'Equity Goal Target');
            }
          }
        }
      }

      void performSaveSettings(
        {
          ...currentSettingsPayload,
          equityKillSwitch: nextKill,
        },
        'auto'
      );
    },
    [appendLog, currentSettingsPayload, handleCloseTrade, performSaveSettings, syncFromLiveBridge]
  );

  executeEquityGoalTargetActionRef.current = executeEquityGoalTargetAction;

  useEffect(() => {
    setInlineNextTarget(String(equityKillSwitch.targetAmount));
  }, [equityKillSwitch.targetAmount, equityKillSwitch.triggered]);

  // Monitor actual account equity, capture missing activation baseline, & disarm Auto-Trade on target or emergency floor hit
  useEffect(() => {
    if (!hasHydratedSettingsRef.current) return;

    if (
      emergencyEquityStopEvaluation.reachedNow &&
      !emergencyEquityStop.triggered &&
      monitoredEquity !== null
    ) {
      const nextStop = triggerEmergencyEquityStopState(emergencyEquityStop, monitoredEquity);
      emergencyEquityStopRef.current = nextStop;
      setEmergencyEquityStop(nextStop);
      setAutoTrade(false);
      appendLog(nextStop.triggeredReason || EMERGENCY_EQUITY_STOP_BANNER_TEXT, 'error', 'stop');
      void performSaveSettings(
        {
          ...currentSettingsPayload,
          emergencyEquityStop: nextStop,
        },
        'auto'
      );
      return;
    }

    if (
      equityKillSwitch.enabled &&
      !equityKillSwitch.triggered &&
      equityKillSwitch.baselineEquity === null &&
      monitoredEquity !== null &&
      Number.isFinite(monitoredEquity)
    ) {
      const nextWithBaseline = captureKillSwitchBaselineIfMissing(equityKillSwitch, monitoredEquity);
      if (nextWithBaseline.baselineEquity !== null) {
        equityKillSwitchRef.current = nextWithBaseline;
        setEquityKillSwitch(nextWithBaseline);
        appendLog(
          `Equity Goal activation baseline recorded (${nextWithBaseline.baselineEquity.toFixed(2)})`,
          'info',
          'check'
        );
        void performSaveSettings(
          {
            ...currentSettingsPayload,
            equityKillSwitch: nextWithBaseline,
          },
          'auto'
        );
        return;
      }
    }

    if (killSwitchEvaluation.failSafeBlocked && autoTrade) {
      setAutoTrade(false);
      appendLog(
        killSwitchEvaluation.statusMessage ||
          'Auto-Trade paused: MT5 account equity unavailable for Equity Goal protection',
        'warning',
        'stop'
      );
      return;
    }
    if (killSwitchEvaluation.reachedNow && !equityKillSwitch.triggered && monitoredEquity !== null) {
      void executeEquityGoalTargetAction(equityKillSwitch, monitoredEquity);
    }
  }, [
    emergencyEquityStopEvaluation.reachedNow,
    emergencyEquityStop,
    killSwitchEvaluation.reachedNow,
    killSwitchEvaluation.failSafeBlocked,
    killSwitchEvaluation.statusMessage,
    equityKillSwitch,
    monitoredEquity,
    autoTrade,
    currentSettingsPayload,
    performSaveSettings,
    executeEquityGoalTargetAction,
    appendLog,
  ]);

  // Track changes cleanly & trigger debounced automatic settings memory without executing any trades
  useEffect(() => {
    latestPayloadRef.current = currentSettingsPayload;
    if (!hasHydratedSettingsRef.current) {
      return;
    }

    const dirty = currentSnapshotKey !== lastSavedSnapshotRef.current;
    pendingUnsavedRef.current = dirty;
    setHasUnsavedChanges(dirty);

    if (!dirty) {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      return;
    }

    if (
      !pivotValidation.valid ||
      !trendPullbackValidation.valid ||
      !slTpValidation.valid ||
      !killSwitchValidation.valid ||
      !emergencyEquityStopValidation.valid ||
      !fastProfitValidation.valid ||
      !immediateHedgeValidation.valid ||
      !automaticRecoveryValidation.valid
    ) {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      return;
    }

    setSaveSettingsError(null);
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = setTimeout(() => {
      void performSaveSettings(currentSettingsPayload, 'auto');
    }, 800);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    currentSettingsPayload,
    currentSnapshotKey,
    pivotValidation.valid,
    trendPullbackValidation.valid,
    slTpValidation.valid,
    killSwitchValidation.valid,
    emergencyEquityStopValidation.valid,
    fastProfitValidation.valid,
    immediateHedgeValidation.valid,
    automaticRecoveryValidation.valid,
    performSaveSettings,
  ]);

  // Persist hedge basket state automatically across restarts
  useEffect(() => {
    if (!hasHydratedBasketsRef.current) return;
    void savePersistedHedgeBasketsClient(hedgeBaskets);
  }, [hedgeBaskets]);

  // Persist automatic recovery basket state cleanly across restarts
  useEffect(() => {
    if (!hasHydratedRecoveryBasketsRef.current) return;
    void savePersistedRecoveryBasketsClient(recoveryBaskets);
  }, [recoveryBaskets]);

  // Immediately evaluate Fast Profit Protection on existing live MT5 open positions when settings change
  useEffect(() => {
    if (dataSourceMode !== 'LIVE_MT5' || !bridgeStatus?.mt5Connected) return;
    if (!fastProfitValidation.valid) return;
    if (openTradesRef.current.length === 0) return;
    const protectionMarkets = [...positionMarketsRef.current];
    for (const m of marketsRef.current) {
      if (!protectionMarkets.some((pm) => pm.symbol.toLowerCase() === m.symbol.toLowerCase())) {
        protectionMarkets.push(m);
      }
    }
    void runLiveFastProfitProtection(openTradesRef.current, protectionMarkets);
  }, [
    fastProfitProtection,
    fastProfitValidation.valid,
    dataSourceMode,
    bridgeStatus?.mt5Connected,
    runLiveFastProfitProtection,
  ]);

  // Flush any pending unsaved changes cleanly if window/browser is closed before debounce completes
  useEffect(() => {
    const handleUnload = () => {
      if (
        hasHydratedSettingsRef.current &&
        pendingUnsavedRef.current &&
        latestPayloadRef.current &&
        validateSlTpSettings(
          latestPayloadRef.current.settings.enableTakeProfit,
          latestPayloadRef.current.settings.takeProfitPips,
          latestPayloadRef.current.settings.stopLossPips
        ).valid &&
        validateEquityKillSwitchConfig(
          latestPayloadRef.current.equityKillSwitch ?? DEFAULT_EQUITY_KILL_SWITCH
        ).valid &&
        validateEmergencyEquityStopConfig(
          latestPayloadRef.current.emergencyEquityStop ?? DEFAULT_EMERGENCY_EQUITY_STOP
        ).valid &&
        validateFastProfitProtectionConfig(
          latestPayloadRef.current.fastProfitProtection ?? DEFAULT_FAST_PROFIT_PROTECTION
        ).valid &&
        validatePivotEngulfingConfig(
          latestPayloadRef.current.pivotEngulfing ?? DEFAULT_PIVOT_ENGULFING_CONFIG
        ).valid &&
        validateTrendPullbackConfig(
          latestPayloadRef.current.trendPullback ?? DEFAULT_TREND_PULLBACK_CONFIG
        ).valid &&
        validateImmediateHedgeConfig(
          latestPayloadRef.current.immediateHedge ?? createDefaultImmediateHedgeConfig()
        ).valid &&
        validateAutomaticRecoveryConfig(
          latestPayloadRef.current.automaticRecovery ?? createDefaultAutomaticRecoveryConfig()
        ).valid
      ) {
        flushPersistedSettingsOnUnload(latestPayloadRef.current);
      }
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, []);

  const effectiveChartTimeframe: Timeframe =
    settings.strategy === 'Pivot Engulfing'
      ? pivotEngulfing.entryTimeframe
      : settings.strategy === 'Trend-Pullback Confluence'
      ? trendPullback.entryTimeframe
      : settings.timeframe;

  // Immediate chart candle reload whenever user switches currency pair or timeframe in LIVE_MT5
  useEffect(() => {
    if (dataSourceMode !== 'LIVE_MT5' || !bridgeStatus?.mt5Connected) {
      return;
    }

    let cancelled = false;
    const reqSymbol = selectedSymbol;
    const reqTimeframe = effectiveChartTimeframe;
    const isPivotMode = settings.strategy === 'Pivot Engulfing';
    const isTrendPullbackMode = settings.strategy === 'Trend-Pullback Confluence';
    const trendTf = pivotEngulfing.trendTimeframe;
    const { entryLimit, trendLimit } = isPivotMode
      ? computePivotCandleLimits(pivotEngulfing)
      : isTrendPullbackMode
      ? { entryLimit: computeTrendPullbackCandleLimit(trendPullback), trendLimit: 80 }
      : { entryLimit: 80, trendLimit: 80 };
    const candleLimit = entryLimit;
    const targetMarket = marketsRef.current.find((m) => m.symbol === reqSymbol);
    if (targetMarket && !isMarketEligibleForCandleFetch(targetMarket)) {
      return;
    }

    (async () => {
      try {
        const freshCandles = await bridgeClientRef.current.getCandles(reqSymbol, reqTimeframe, candleLimit);
        if (cancelled || freshCandles.length === 0) return;

        let nextTrendMap = pivotTrendCandlesRef.current;
        if (isPivotMode && trendTf !== reqTimeframe) {
          try {
            const fetchedTrend = await bridgeClientRef.current.getCandles(
              reqSymbol,
              trendTf,
              trendLimit
            );
            if (!cancelled && fetchedTrend.length > 0) {
              nextTrendMap = { ...nextTrendMap, [reqSymbol]: fetchedTrend };
              setPivotTrendCandles((prev) => ({ ...prev, [reqSymbol]: fetchedTrend }));
            }
          } catch {
            // Fall back smoothly to causal resampling of entry bars
          }
        }

        lastLoadedTimeframeRef.current = reqTimeframe;
        lastCandleErrorKeyRef.current = '';
        const serverTs = brokerClockAnchorRef.current?.serverTimeSec;

        setMarkets((prevMarkets) =>
          prevMarkets.map((mkt) => {
            if (mkt.symbol !== reqSymbol) return mkt;
            const firstOpen = freshCandles[0]?.open || 0;
            const latestClose = freshCandles[freshCandles.length - 1]?.close || mkt.bid;
            const computedChange =
              mkt.dayChange !== 0
                ? mkt.dayChange
                : firstOpen > 0
                ? Number((latestClose - firstOpen).toFixed(mkt.decimals))
                : 0;
            const computedPct =
              mkt.dayChangePct !== 0
                ? mkt.dayChangePct
                : firstOpen > 0
                ? Number((((latestClose - firstOpen) / firstOpen) * 100).toFixed(2))
                : 0;
            const enriched: MarketSymbol = {
              ...mkt,
              candles: freshCandles,
              dayChange: computedChange,
              dayChangePct: computedPct,
            };
            const evalRes = evaluateSelectedStrategy(
              enriched,
              settingsRef.current,
              pivotEngulfingRef.current,
              nextTrendMap,
              liveAccountRef.current?.balance ?? simBalance,
              manualLotsRef.current,
              trendPullbackRef.current,
              serverTs
            );
            return {
              ...enriched,
              confluenceScore: evalRes.score,
              bias: evalRes.bias,
            };
          })
        );
      } catch (err) {
        if (cancelled) return;
        const errKey = `${reqSymbol}:${reqTimeframe}`;
        if (lastCandleErrorKeyRef.current !== errKey) {
          lastCandleErrorKeyRef.current = errKey;
          const msg = err instanceof Error ? err.message : 'Unable to load candles';
          appendLog(`Failed loading ${reqSymbol} (${reqTimeframe}) candles: ${msg}`, 'warning', 'chart');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    dataSourceMode,
    bridgeStatus?.mt5Connected,
    selectedSymbol,
    effectiveChartTimeframe,
    settings.strategy,
    pivotEngulfing.trendTimeframe,
    trendPullback.emaPeriod,
    simBalance,
    appendLog,
  ]);

  // Live MT5 Polling Loop (sequential and isolated from markets/openTrades state churn)
  useEffect(() => {
    if (dataSourceMode !== 'LIVE_MT5') {
      return;
    }

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const pollLoop = async () => {
      if (cancelled) return;
      await syncFromLiveBridge();
      if (cancelled) return;

      if (
        autoTradeRef.current &&
        !emergencyStoppedRef.current &&
        scannerEnabledRef.current
      ) {
        const pollKillCheck = evaluateEquityKillSwitch(equityKillSwitchRef.current, {
          dataSourceMode: dataSourceModeRef.current,
          mt5Connected: bridgeConnectedRef.current,
          equity: liveAccountRef.current?.equity ?? null,
        });
        if (!pollKillCheck.canExecuteAutoTrade) {
          setAutoTrade(false);
        } else {
          autoTickCounterRef.current += 1;
          const activeSettings = settingsRef.current;
          const activePivot = pivotEngulfingRef.current;
          const activeTrendPullback = trendPullbackRef.current;
          const currentOpenTrades = openTradesRef.current;
          if (
            autoTickCounterRef.current % 3 === 0 &&
            currentOpenTrades.length < activeSettings.maxOpenTrades
          ) {
            const serverTs = brokerClockAnchorRef.current?.serverTimeSec;
            const nowPollMs = Date.now();
            for (const m of marketsRef.current) {
              if (m.enabled === false || m.tradable === false) {
                continue;
              }
              const canonSym = resolveApprovedInstrumentBase(m.symbol) ?? m.symbol;
              const closedHold = marketClosedHoldRef.current.get(canonSym);
              if (closedHold && nowPollMs < closedHold.untilMs) {
                continue;
              }
              const evalRes = evaluateSelectedStrategy(
                m,
                activeSettings,
                activePivot,
                pivotTrendCandlesRef.current,
                liveAccountRef.current?.balance ?? simBalance,
                manualLotsRef.current,
                activeTrendPullback,
                serverTs
              );
              const alreadyOpen = currentOpenTrades.some((t) =>
                symbolsMatchCanonical(t.symbol, m.symbol)
              );
              if (evalRes.signal && !alreadyOpen) {
                appendLog(
                  `Signal Detected: ${evalRes.signal} ${m.symbol} (${evalRes.reason})`,
                  'info',
                  'search'
                );
                await executeOrder(m.symbol, evalRes.signal, evalRes.lots, 'AUTO', {
                  slPips: evalRes.slPips,
                  tpPips: evalRes.tpPips,
                });
                break;
              }
            }
          }
        }
      }

      if (!cancelled) {
        timer = setTimeout(() => void pollLoop(), 1500);
      }
    };

    timer = setTimeout(() => void pollLoop(), 1500);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [dataSourceMode, simBalance, syncFromLiveBridge, executeOrder, appendLog]);

  // Fast Sub-Second Live MT5 Position, Hedge & Recovery Monitoring Loop (~500ms while positions or baskets exist)
  const hasActiveHedgeBaskets = useMemo(
    () => hedgeBaskets.some((b) => b.status !== 'BASKET_CLOSED'),
    [hedgeBaskets]
  );
  const hasActiveRecoveryBaskets = useMemo(
    () => recoveryBaskets.some((b) => b.status !== 'RECOVERY_CLOSED'),
    [recoveryBaskets]
  );

  useEffect(() => {
    if (
      dataSourceMode !== 'LIVE_MT5' ||
      !bridgeStatus?.mt5Connected ||
      (!immediateHedge.enabled &&
        !hasActiveHedgeBaskets &&
        !automaticRecovery.enabled &&
        !hasActiveRecoveryBaskets) ||
      (openTrades.length === 0 && !hasActiveHedgeBaskets && !hasActiveRecoveryBaskets)
    ) {
      return;
    }

    let cancelled = false;
    let fastTimer: ReturnType<typeof setTimeout> | null = null;

    const fastTick = async () => {
      if (cancelled) return;
      if (!isPollingBridgeRef.current && !isFastHedgeTickingRef.current) {
        isFastHedgeTickingRef.current = true;
        try {
          const client = bridgeClientRef.current;
          const openSyms = Array.from(
            new Set(openTradesRef.current.map((t) => t.symbol).filter(Boolean))
          );
          const [posSnap, acct, symResp] = await Promise.all([
            client.getPositionsSnapshot(getKnownBotTicketSets()),
            client.getAccount(),
            openSyms.length > 0
              ? client.getSymbols(Math.max(30, openSyms.length), '', openSyms)
              : Promise.resolve({ symbols: [] as MarketSymbol[] }),
          ]);
          if (cancelled) return;

          const mergedMarkets = [...positionMarketsRef.current];
          for (const s of symResp.symbols) {
            const idx = mergedMarkets.findIndex((m) => m.symbol === s.symbol);
            if (idx >= 0) {
              mergedMarkets[idx] = { ...mergedMarkets[idx], ...s, candles: mergedMarkets[idx].candles };
            } else {
              mergedMarkets.push(s);
            }
          }
          positionMarketsRef.current = mergedMarkets;

          setLiveAccount(acct);
          setOpenTrades(posSnap.positions);
          if (posSnap.serverTime && posSnap.serverTime > 1_000_000_000) {
            setBridgeServerTimeSec(posSnap.serverTime);
          }

          await runImmediateHedgeCycle({
            positions: posSnap.positions,
            history: closedTradesRef.current,
            liveMarkets: mergedMarkets,
            account: acct,
            mode: 'LIVE_MT5',
            serverTimeSec: posSnap.serverTime ?? brokerClockAnchorRef.current?.serverTimeSec,
          });
          await runAutomaticRecoveryCycle({
            positions: posSnap.positions,
            history: closedTradesRef.current,
            liveMarkets: mergedMarkets,
            account: acct,
            mode: 'LIVE_MT5',
          });
        } catch {
          // Regular 1.5s poll handles bridge disconnect telemetry cleanly
        } finally {
          isFastHedgeTickingRef.current = false;
        }
      }

      if (!cancelled) {
        fastTimer = setTimeout(() => void fastTick(), 500);
      }
    };

    fastTimer = setTimeout(() => void fastTick(), 500);
    return () => {
      cancelled = true;
      if (fastTimer) clearTimeout(fastTimer);
    };
  }, [
    dataSourceMode,
    bridgeStatus?.mt5Connected,
    immediateHedge.enabled,
    hasActiveHedgeBaskets,
    automaticRecovery.enabled,
    hasActiveRecoveryBaskets,
    openTrades.length,
    runImmediateHedgeCycle,
    runAutomaticRecoveryCycle,
  ]);

  // Preview Simulation Loop (runs only when LIVE_MT5 bridge is not active)
  useEffect(() => {
    if (dataSourceMode === 'LIVE_MT5') {
      return;
    }

    const simInterval = setInterval(() => {
      const updated = marketsRef.current.map((mkt) => {
        const jitter = (Math.random() - 0.485) * mkt.pipSize * 2.1;
        const nextBid = Number(Math.max(mkt.pipSize, mkt.bid + jitter).toFixed(mkt.decimals));
        const nextAsk = Number((nextBid + mkt.spreadPips * mkt.pipSize).toFixed(mkt.decimals));
        const nextDayChange = Number((mkt.dayChange + jitter).toFixed(mkt.decimals));
        const baseOpen = mkt.candles[0]?.open || nextBid;
        const nextPct = Number((((nextBid - baseOpen) / baseOpen) * 100).toFixed(2));

        const candles = [...mkt.candles];
        const last = candles[candles.length - 1];
        if (last) {
          candles[candles.length - 1] = {
            ...last,
            close: nextBid,
            high: Number(Math.max(last.high, nextBid).toFixed(mkt.decimals)),
            low: Number(Math.min(last.low, nextBid).toFixed(mkt.decimals)),
          };
        }
        const enriched = {
          ...mkt,
          bid: nextBid,
          ask: nextAsk,
          dayChange: nextDayChange,
          dayChangePct: nextPct,
          candles,
        };
        const evalRes = evaluateSelectedStrategy(
          enriched,
          settingsRef.current,
          pivotEngulfingRef.current,
          pivotTrendCandlesRef.current,
          simBalanceRef.current,
          manualLotsRef.current,
          trendPullbackRef.current
        );
        return {
          ...enriched,
          confluenceScore: evalRes.score,
          bias: evalRes.bias,
        };
      });
      setMarkets(updated);

      const canManageSim =
        !emergencyStoppedRef.current &&
        !(accountModeRef.current === 'REAL' && !realConfirmedRef.current) &&
        fastProfitValidation.valid &&
        (fastProfitProtectionRef.current.enableQuickTakeProfit ||
          fastProfitProtectionRef.current.enableTrailingProfit ||
          fastProfitProtectionRef.current.enableBreakEven);

      const hedgedLegTickets = new Set<number>();
      for (const b of hedgeBasketsRef.current) {
        if (b.status !== 'BASKET_CLOSED' && b.hedges.some((h) => h.isOpen)) {
          hedgedLegTickets.add(b.originalTicket);
          for (const h of b.hedges) {
            if (h.isOpen) hedgedLegTickets.add(h.ticket);
          }
        }
      }

      const recoveryLegTickets = new Set<number>();
      for (const rb of recoveryBasketsRef.current) {
        if (rb.status !== 'RECOVERY_CLOSED' && rb.legs.some((l) => l.isOpen)) {
          recoveryLegTickets.add(rb.originalTicket);
          for (const leg of rb.legs) {
            if (leg.isOpen) recoveryLegTickets.add(leg.ticket);
          }
        }
      }

      const nextTrades: OpenTrade[] = [];
      const quickClosed: ClosedTrade[] = [];
      let realizedQuickProfit = 0;

      for (const t of openTradesRef.current) {
        const m = updated.find((x) => x.symbol === t.symbol);
        if (!m) {
          nextTrades.push(t);
          continue;
        }
        const nextProfit = calcSimTradeProfit(t, m);
        const refreshed: OpenTrade = {
          ...t,
          currentPrice: t.type === 'BUY' ? m.bid : m.ask,
          profit: nextProfit,
          netProfit: Number((nextProfit + (t.swap ?? 0) + (t.commission ?? 0)).toFixed(2)),
        };

        if (
          canManageSim &&
          !hedgedLegTickets.has(refreshed.id) &&
          !isHedgeOrderComment(refreshed.comment) &&
          !recoveryLegTickets.has(refreshed.id) &&
          !isRecoveryOrderComment(refreshed.comment)
        ) {
          const decision = evaluatePositionFastProfitProtection({
            trade: refreshed,
            market: m,
            config: fastProfitProtectionRef.current,
          });
          if (decision.action === 'CLOSE_QUICK_TP') {
            const closePrice = refreshed.type === 'BUY' ? m.bid : m.ask;
            realizedQuickProfit += decision.netFloatingProfit;
            quickClosed.push({
              ...refreshed,
              closePrice,
              closedAt: formatTimestamp(new Date()),
              closeReason: 'Quick Take Profit',
            });
            appendLog(`[SIM] ${decision.reason}`, 'success', 'check');
            continue;
          }
          if (decision.action === 'MODIFY_SL') {
            refreshed.sl = decision.nextSl;
          }
        }
        nextTrades.push(refreshed);
      }

      setOpenTrades(nextTrades);
      if (quickClosed.length > 0) {
        setSimBalance((b) => Number((b + realizedQuickProfit).toFixed(2)));
        setClosedTrades((hist) => [...quickClosed, ...hist]);
      }

      const simFloating = nextTrades.reduce((s, tr) => s + tr.profit, 0);
      const simUsedMargin = nextTrades.reduce((s, tr) => s + tr.lots * 37.6, 0);
      const simFreeMargin = Number(
        Math.max(0, simBalanceRef.current + realizedQuickProfit + simFloating - simUsedMargin).toFixed(2)
      );
      const simHistory =
        quickClosed.length > 0 ? [...quickClosed, ...closedTradesRef.current] : closedTradesRef.current;
      void runImmediateHedgeCycle({
        positions: nextTrades,
        history: simHistory,
        liveMarkets: updated,
        account: {
          freeMargin: simFreeMargin,
          tradeAllowed: true,
          marginMode: 'HEDGING',
        },
        mode: 'SIMULATION',
      });
      void runAutomaticRecoveryCycle({
        positions: nextTrades,
        history: simHistory,
        liveMarkets: updated,
        account: {
          freeMargin: simFreeMargin,
          tradeAllowed: true,
          marginMode: 'HEDGING',
        },
        mode: 'SIMULATION',
      });

      if (
        autoTrade &&
        !emergencyStopped &&
        scannerEnabled &&
        killSwitchEvaluation.canExecuteAutoTrade
      ) {
        autoTickCounterRef.current += 1;
        if (autoTickCounterRef.current % 6 === 0 && nextTrades.length < settings.maxOpenTrades) {
          const tradable = updated.filter((m) => m.enabled !== false && m.tradable !== false);
          if (settings.strategy === 'Trend-Pullback Confluence') {
            const evaluated = tradable
              .map((m) => ({
                m,
                evalRes: evaluateTrendPullbackForMarket(m, trendPullback, simBalance, manualLots),
              }))
              .find(
                (item) =>
                  item.evalRes.signal !== null &&
                  !nextTrades.some((t) => symbolsMatchCanonical(t.symbol, item.m.symbol))
              );
            if (evaluated && evaluated.evalRes.signal) {
              appendLog(
                `[SIM] Trend-Pullback Confluence Signal: ${evaluated.evalRes.signal} ${evaluated.m.symbol} (${evaluated.evalRes.reason})`,
                'info',
                'search'
              );
              void executeOrder(
                evaluated.m.symbol,
                evaluated.evalRes.signal,
                evaluated.evalRes.lots,
                'AUTO',
                {
                  slPips: evaluated.evalRes.slPips,
                  tpPips: settings.enableTakeProfit ? evaluated.evalRes.tpPips : 0,
                }
              );
            }
          } else if (settings.strategy === 'Pivot Engulfing') {
            const evaluated = tradable
              .map((m) => ({
                m,
                evalRes: evaluatePivotEngulfingForMarket(
                  m,
                  pivotEngulfing,
                  pivotTrendCandles[m.symbol],
                  simBalance,
                  manualLots
                ),
              }))
              .find(
                (item) =>
                  item.evalRes.signal !== null &&
                  !nextTrades.some((t) => symbolsMatchCanonical(t.symbol, item.m.symbol))
              );
            if (evaluated && evaluated.evalRes.signal) {
              appendLog(
                `[SIM] Pivot Engulfing Signal: ${evaluated.evalRes.signal} ${evaluated.m.symbol} (${evaluated.evalRes.reason})`,
                'info',
                'search'
              );
              void executeOrder(
                evaluated.m.symbol,
                evaluated.evalRes.signal,
                evaluated.evalRes.lots,
                'AUTO',
                {
                  slPips: evaluated.evalRes.slPips,
                  tpPips: settings.enableTakeProfit ? evaluated.evalRes.tpPips : 0,
                }
              );
            }
          } else {
            const evaluated = tradable
              .map((m) => ({
                m,
                evalRes: evaluateMarketStrategy(m, settings),
              }))
              .find(
                (item) =>
                  item.evalRes.signal !== null &&
                  !nextTrades.some((t) => symbolsMatchCanonical(t.symbol, item.m.symbol))
              );
            if (evaluated && evaluated.evalRes.signal) {
              const side: OrderSide = evaluated.evalRes.signal;
              const lots = calculateCompliantLotSize(
                simBalance,
                settings.riskPerTrade,
                settings.stopLossPips,
                evaluated.m,
                manualLots
              );
              appendLog(
                `[SIM] Signal Detected: ${side} ${evaluated.m.symbol} (Confluence ${evaluated.evalRes.score}/9)`,
                'info',
                'search'
              );
              void executeOrder(evaluated.m.symbol, side, lots, 'AUTO');
            }
          }
        }
      }
    }, 1500);

    return () => clearInterval(simInterval);
  }, [
    dataSourceMode,
    autoTrade,
    emergencyStopped,
    scannerEnabled,
    killSwitchEvaluation.canExecuteAutoTrade,
    fastProfitValidation.valid,
    markets,
    openTrades,
    settings,
    pivotEngulfing,
    trendPullback,
    pivotTrendCandles,
    simBalance,
    manualLots,
    executeOrder,
    appendLog,
    runImmediateHedgeCycle,
    runAutomaticRecoveryCycle,
  ]);

  const displayedAccount = useMemo(() => {
    if (dataSourceMode === 'LIVE_MT5' && liveAccount) {
      return {
        login: String(liveAccount.login),
        balance: liveAccount.balance,
        equity: liveAccount.equity,
        freeMargin: liveAccount.freeMargin,
        leverage: `1:${liveAccount.leverage}`,
        currency: liveAccount.currency,
        tradeMode: liveAccount.tradeMode,
        company: liveAccount.company || bridgeStatus?.company || 'MT5 Broker',
        server: liveAccount.server || bridgeStatus?.server || 'Live',
        marginMode: liveAccount.marginMode || bridgeStatus?.marginMode || 'UNKNOWN',
      };
    }
    const eq = Number((simBalance + totalFloatingPnL).toFixed(2));
    const used = Number(openTrades.reduce((s, t) => s + t.lots * 37.6, 0).toFixed(2));
    return {
      login: 'SIM-DEMO',
      balance: simBalance,
      equity: eq,
      freeMargin: Number(Math.max(0, eq - used).toFixed(2)),
      leverage: '1:200',
      currency: 'USD',
      tradeMode: accountMode,
      company: 'Preview Simulation',
      server: 'Local Simulator',
      marginMode: 'HEDGING' as const,
    };
  }, [dataSourceMode, liveAccount, bridgeStatus?.company, bridgeStatus?.server, bridgeStatus?.marginMode, simBalance, totalFloatingPnL, openTrades, accountMode]);

  const formatSymbolPrice = (sym: string, val: number) => {
    const m =
      markets.find((x) => x.symbol === sym) ??
      positionMarketsRef.current.find((x) => x.symbol === sym);
    const dec = m ? m.decimals : sym.toUpperCase().includes('JPY') ? 3 : 2;
    return val.toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
    });
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const isLiveConnected = dataSourceMode === 'LIVE_MT5' && Boolean(bridgeStatus?.mt5Connected);

  const activePivotEvaluation = useMemo<StrategyEvaluationResult | null>(() => {
    if (settings.strategy !== 'Pivot Engulfing' || !activeMarket) {
      return null;
    }
    return evaluatePivotEngulfingForMarket(
      activeMarket,
      pivotEngulfing,
      pivotTrendCandles[activeMarket.symbol],
      liveAccount?.balance ?? simBalance,
      manualLots
    ).evaluation;
  }, [
    settings.strategy,
    activeMarket,
    pivotEngulfing,
    pivotTrendCandles,
    liveAccount?.balance,
    simBalance,
    manualLots,
  ]);

  const activeTrendPullbackEvaluation = useMemo<TrendPullbackEvaluationResult | null>(() => {
    if (settings.strategy !== 'Trend-Pullback Confluence' || !activeMarket) {
      return null;
    }
    return evaluateTrendPullbackForMarket(
      activeMarket,
      trendPullback,
      liveAccount?.balance ?? simBalance,
      manualLots,
      bridgeServerTimeSec
    ).evaluation;
  }, [
    settings.strategy,
    activeMarket,
    trendPullback,
    liveAccount?.balance,
    simBalance,
    manualLots,
    bridgeServerTimeSec,
  ]);

  const dashboardMetrics = useMemo(() => {
    const closedProfit = closedTrades.reduce((s, t) => s + t.profit, 0);
    const totalProfit = Number((totalFloatingPnL + closedProfit).toFixed(2));
    const balBase = Math.max(0.01, displayedAccount.balance);
    const totalProfitPct = Number(((totalProfit / balBase) * 100).toFixed(1));
    const totalOpenLots = Number(openTrades.reduce((s, t) => s + t.lots, 0).toFixed(2));
    const winningCount = closedTrades.filter((t) => t.profit > 0).length;
    const winRatePct =
      closedTrades.length > 0 ? Number(((winningCount / closedTrades.length) * 100).toFixed(1)) : 0;
    return {
      totalProfit,
      totalProfitPct,
      totalOpenLots,
      winningCount,
      closedCount: closedTrades.length,
      winRatePct,
    };
  }, [closedTrades, totalFloatingPnL, displayedAccount.balance, openTrades]);

  const activeRecoveryCount = useMemo(
    () => recoveryBaskets.filter((b) => b.status !== 'RECOVERY_CLOSED').length,
    [recoveryBaskets]
  );

  const activeCanonBase =
    resolveApprovedInstrumentBase(activeMarket.symbol) ?? 'XAUUSD';
  const activeHedgeTriggerPips =
    immediateHedge.adverseTriggerPipsByBase[activeCanonBase] ?? 10;

  const availableChartTimeframes = useMemo<Timeframe[]>(
    () =>
      settings.strategy === 'Pivot Engulfing' ||
      settings.strategy === 'Trend-Pullback Confluence'
        ? ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1']
        : ['M1', 'M5', 'M15', 'M30', 'H1', 'H4'],
    [settings.strategy]
  );

  const handleChangeChartTimeframe = (nextTf: Timeframe) => {
    if (settings.strategy === 'Pivot Engulfing') {
      updatePivotSetting('entryTimeframe', nextTf);
    } else if (settings.strategy === 'Trend-Pullback Confluence') {
      updateTrendPullbackSetting('entryTimeframe', nextTf);
    } else {
      updateSetting('timeframe', nextTf);
    }
  };

  const currencySymbol = displayedAccount.currency === 'USD' ? '$' : `${displayedAccount.currency} `;

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#070d18] text-slate-100 flex flex-col justify-between select-none">
      {/* Main Terminal Window Frame */}
      <div className="flex-1 flex flex-col w-full min-w-0 bg-[#09111f] md:border md:border-[#1d2b44] shadow-2xl overflow-hidden">
        {/* Top Window Title Bar */}
        <header className="min-h-[52px] pt-[env(safe-area-inset-top)] px-2.5 sm:px-4 bg-gradient-to-b from-[#131d32] to-[#0c1424] border-b border-[#1d2b44] flex items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
            <div className="flex items-center gap-2 whitespace-nowrap min-w-0">
              <UniversalBotMark className="w-6 h-6 sm:w-7 sm:h-7 shrink-0" />
              <div className="flex items-baseline gap-2 min-w-0">
                <h1 className="text-[14px] sm:text-[19px] font-bold tracking-tight text-white truncate">
                  <span className="sm:hidden">MT5 Trader</span>
                  <span className="hidden sm:inline">MT5 Multi-Broker Trader</span>
                </h1>
                <span className="hidden sm:inline text-sm font-medium text-slate-400">v1.0.0</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setBridgeModalOpen(true);
                void refreshDetectedTerminals();
              }}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-lg bg-[#101a2d] hover:bg-[#16233b] border border-[#243554] text-[11px] sm:text-xs font-medium text-slate-200 transition-colors cursor-pointer whitespace-nowrap min-h-[36px] min-w-0"
            >
              <span
                className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full shrink-0 ${
                  isLiveConnected
                    ? 'bg-[#22e066] shadow-[0_0_8px_#22e066]'
                    : 'bg-amber-400 shadow-[0_0_8px_#fbbf24]'
                }`}
              />
              <span className="truncate max-w-[92px] sm:max-w-[230px]">
                {isLiveConnected
                  ? displayedAccount.company
                    ? `Connected · ${displayedAccount.company}`
                    : 'Connected'
                  : 'Connect MT5'}
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-3.5 shrink-0 text-xs">
            <button
              type="button"
              onClick={() => setMobileModalOpen(true)}
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg border text-[11px] sm:text-xs font-medium transition-colors cursor-pointer whitespace-nowrap min-h-[36px] ${
                isPwaInstallable
                  ? 'bg-sky-600 hover:bg-sky-500 border-sky-400 text-white'
                  : 'bg-[#101a2d] hover:bg-[#16233b] border-[#243554] text-sky-200'
              }`}
              title="Install on Phone or Download Android APK"
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">
                {isPwaInstallable ? 'Install App / APK' : 'Mobile / APK'}
              </span>
              <span className="sm:hidden">APK</span>
            </button>
            <div className="hidden md:flex items-center gap-3 font-mono-num text-slate-200 whitespace-nowrap">
              <button
                type="button"
                onClick={() =>
                  requestSwitchAccountMode(accountMode === 'DEMO' ? 'REAL' : 'DEMO')
                }
                title="Switch DEMO / REAL account safety mode"
                className="hover:text-white transition-colors cursor-pointer"
              >
                <span className="text-slate-400 font-sans">Account: </span>
                <strong className="text-white">{displayedAccount.login}</strong>
                <span
                  className={`ml-1.5 text-[10px] font-sans font-bold ${
                    displayedAccount.tradeMode === 'DEMO' ? 'text-sky-400' : 'text-rose-400'
                  }`}
                >
                  ({displayedAccount.tradeMode})
                </span>
              </button>
              <span className="text-slate-600">|</span>
              <span>
                <span className="text-slate-400 font-sans">Balance: </span>
                <strong className="text-white">
                  {currencySymbol}
                  {displayedAccount.balance.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </strong>
              </span>
            </div>

            <div className="hidden sm:flex items-center gap-1.5 text-slate-400">
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                title="Dashboard"
                className="p-1.5 rounded hover:bg-[#1a2740] hover:text-white transition-colors cursor-pointer"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                title="Toggle Fullscreen"
                className="p-1.5 rounded hover:bg-[#1a2740] hover:text-white transition-colors cursor-pointer"
              >
                {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                title="Reset View"
                className="p-1.5 rounded hover:bg-rose-600/80 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Bridge Disconnect Error Banner if in Live mode & bridge drops */}
        {dataSourceMode === 'LIVE_MT5' && bridgeError && (
          <div className="px-4 py-1.5 bg-rose-950/80 border-b border-rose-500/40 flex items-center justify-between gap-2 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>MT5 Bridge Disconnected: {bridgeError}. Automated entries paused while reconnecting...</span>
            </div>
            <button
              type="button"
              onClick={() => void syncFromLiveBridge()}
              className="px-2.5 py-0.5 rounded bg-rose-800/70 hover:bg-rose-700 text-white font-medium cursor-pointer"
            >
              Retry Now
            </button>
          </div>
        )}

        {/* Equity Goal Target Reached Notification Banner (non-locking: edit/raise/lower/resume anytime) */}
        {equityKillSwitch.triggered && (
          <div
            role="alert"
            className="px-4 py-2 bg-amber-950/90 border-b border-amber-500/70 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-100"
          >
            <div className="flex items-center gap-2.5 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="text-amber-200 font-bold tracking-wide">
                {PROFIT_TARGET_BANNER_TEXT}
              </span>
              <span className="text-amber-100/90 font-mono-num text-[11px]">
                (Equity:{' '}
                {equityKillSwitch.triggeredEquity !== null
                  ? `${equityKillSwitch.triggeredEquity.toFixed(2)} ${displayedAccount.currency}`
                  : 'Recorded'}
                {equityKillSwitch.triggeredAt
                  ? ` · ${new Date(equityKillSwitch.triggeredAt).toLocaleString()}`
                  : ''}
                )
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 bg-[#0e141e] border border-amber-500/40 rounded px-2 py-0.5">
                <span className="text-[11px] text-amber-200">Next Target ({displayedAccount.currency}):</span>
                <input
                  type="number"
                  aria-label="Next Equity Goal Target Amount"
                  min={0.01}
                  step="any"
                  value={inlineNextTarget}
                  onChange={(e) => setInlineNextTarget(e.target.value)}
                  className="w-24 bg-transparent text-xs font-mono-num text-white focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const parsed = Number(inlineNextTarget);
                  const nextAmt =
                    Number.isFinite(parsed) && parsed > 0
                      ? parsed
                      : Number((equityKillSwitch.targetAmount + 100).toFixed(2));
                  handleUpdateKillSwitchAndRearm(
                    {
                      enabled: true,
                      targetAmount: nextAmt,
                      rearm: true,
                      resetBaseline: equityKillSwitch.targetType === 'PROFIT_TARGET',
                    },
                    true
                  );
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
              >
                <Play className="w-3 h-3" />
                <span>Set New Target &amp; Resume Auto Trade</span>
              </button>
              <button
                type="button"
                onClick={() => setShowKillSwitchResetModal(true)}
                className="px-2.5 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-slate-200 font-medium cursor-pointer"
              >
                Reset Target
              </button>
              <button
                type="button"
                onClick={() => handleUpdateKillSwitchAndRearm({ enabled: false }, false)}
                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-medium cursor-pointer"
              >
                Turn Off Goal
              </button>
            </div>
          </div>
        )}

        {/* Separate Emergency Equity Stop Floor Banner */}
        {emergencyEquityStop.triggered && (
          <div
            role="alert"
            className="px-4 py-2 bg-rose-950/95 border-b border-rose-500/70 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-100"
          >
            <div className="flex items-center gap-2.5 font-semibold">
              <OctagonAlert className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="text-rose-200 font-bold tracking-wide">
                {EMERGENCY_EQUITY_STOP_BANNER_TEXT}
              </span>
              <span className="text-rose-200/90 font-mono-num text-[11px]">
                (Floor {emergencyEquityStop.stopBelowEquity.toFixed(2)} {displayedAccount.currency})
              </span>
            </div>
            <button
              type="button"
              onClick={handleResetEmergencyEquityStop}
              className="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
            >
              Reset Emergency Floor
            </button>
          </div>
        )}

        {/* Body Area: Left Sidebar + Content */}
        <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            onOpenMobileApp={() => setMobileModalOpen(true)}
            openTradeCount={openTrades.length}
            activeRecoveryCount={activeRecoveryCount}
          />

          <main className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-2.5 sm:p-3.5 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-3.5 bg-[#09111f]">
            {/* Compact Mobile Account & Bot Summary Strip */}
            <div className="md:hidden mb-2.5 px-3 py-2 rounded-xl bg-[#0e172a] border border-[#1e2d48] flex items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={() =>
                  requestSwitchAccountMode(accountMode === 'DEMO' ? 'REAL' : 'DEMO')
                }
                className="flex items-center gap-1.5 min-w-0 truncate cursor-pointer"
              >
                <span className="text-slate-400">Acct</span>
                <strong className="font-mono-num text-white truncate">
                  {displayedAccount.login}
                </strong>
                <span
                  className={`font-bold shrink-0 ${
                    displayedAccount.tradeMode === 'DEMO' ? 'text-sky-400' : 'text-rose-400'
                  }`}
                >
                  ({displayedAccount.tradeMode})
                </span>
              </button>
              <div className="flex items-center gap-2 shrink-0 font-mono-num">
                <span className="text-white font-semibold">
                  {currencySymbol}
                  {displayedAccount.balance.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span
                  className={`font-sans font-semibold ${
                    emergencyStopped
                      ? 'text-rose-400'
                      : autoTrade
                      ? 'text-[#22e066]'
                      : 'text-amber-300'
                  }`}
                >
                  · {emergencyStopped ? 'Stopped' : autoTrade ? 'Running' : 'Standby'}
                </span>
              </div>
            </div>

            {activeTab === 'dashboard' && (
              <div className="flex flex-col gap-3 sm:gap-3.5 min-w-0">
                {/* ROW 1: 4 Gradient KPI Cards (2x2 on phones, 4x1 on desktop) */}
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-3.5">
                  {/* 1. Total Profit */}
                  <div className="bg-gradient-to-br from-[#0e3426] via-[#0c241d] to-[#0a1816] border border-[#195a40] rounded-xl px-3 py-2.5 sm:px-4 sm:py-3.5 shadow-[0_8px_22px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
                      <BarChart2 className="w-5 h-5 sm:w-6 sm:h-6 text-[#1fe073]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-xs font-medium text-slate-300 truncate">Total Profit</div>
                      <div className="text-lg sm:text-[22px] font-bold font-mono-num text-white leading-tight truncate">
                        {dashboardMetrics.totalProfit < 0 ? '-' : ''}
                        {currencySymbol}
                        {Math.abs(dashboardMetrics.totalProfit).toFixed(2)}
                      </div>
                      <div
                        className={`text-[11px] sm:text-xs font-semibold font-mono-num ${
                          dashboardMetrics.totalProfit >= 0 ? 'text-[#22e066]' : 'text-rose-400'
                        }`}
                      >
                        {dashboardMetrics.totalProfitPct >= 0 ? '+' : ''}
                        {dashboardMetrics.totalProfitPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  {/* 2. Open Trades */}
                  <button
                    type="button"
                    onClick={() => setActiveTab('recovery')}
                    className="text-left bg-gradient-to-br from-[#0f294b] via-[#0d1f39] to-[#0a1628] border border-[#1d4b82] hover:border-sky-400/60 rounded-xl px-3 py-2.5 sm:px-4 sm:py-3.5 shadow-[0_8px_22px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center gap-2.5 sm:gap-3.5 cursor-pointer transition-colors min-w-0"
                  >
                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center shrink-0">
                      <Wallet className="w-5 h-5 sm:w-6 sm:h-6 text-[#2ea3ff]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-xs font-medium text-slate-300 truncate">Open Trades</div>
                      <div className="text-lg sm:text-[22px] font-bold font-mono-num text-white leading-tight">
                        {openTrades.length}
                      </div>
                      <div className="text-[11px] sm:text-xs font-mono-num text-slate-300 truncate">
                        ({dashboardMetrics.totalOpenLots.toFixed(2)} Lots)
                      </div>
                    </div>
                  </button>

                  {/* 3. Win Rate */}
                  <div className="bg-gradient-to-br from-[#281648] via-[#1d1336] to-[#130f25] border border-[#4a2b82] rounded-xl px-3 py-2.5 sm:px-4 sm:py-3.5 shadow-[0_8px_22px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center shrink-0">
                      <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6 text-[#b36bff]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-xs font-medium text-slate-300 truncate">Win Rate</div>
                      <div className="text-lg sm:text-[22px] font-bold font-mono-num text-white leading-tight">
                        {dashboardMetrics.closedCount > 0
                          ? `${dashboardMetrics.winRatePct.toFixed(1)}%`
                          : '—'}
                      </div>
                      <div className="text-[11px] sm:text-xs font-mono-num text-slate-300">
                        ({dashboardMetrics.winningCount}/{dashboardMetrics.closedCount})
                      </div>
                    </div>
                  </div>

                  {/* 4. Uptime */}
                  <div className="bg-gradient-to-br from-[#3b2a0d] via-[#281e0d] to-[#19150f] border border-[#6e4f1b] rounded-xl px-3 py-2.5 sm:px-4 sm:py-3.5 shadow-[0_8px_22px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.08)] flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                    <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
                      <Clock className="w-5 h-5 sm:w-6 sm:h-6 text-[#ffcf00]" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-xs font-medium text-slate-300 truncate">Uptime</div>
                      <div className="text-lg sm:text-[22px] font-bold font-mono-num text-white leading-tight truncate">
                        {uptimeText}
                      </div>
                      <div
                        className={`text-[11px] sm:text-xs font-semibold ${
                          emergencyStopped
                            ? 'text-rose-400'
                            : autoTrade
                            ? 'text-[#22e066]'
                            : 'text-amber-300'
                        }`}
                      >
                        {emergencyStopped
                          ? 'Stopped'
                          : autoTrade
                          ? 'Active'
                          : 'Standby'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* ROW 2: Candlestick Chart + Quick Controls */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 sm:gap-3.5 min-w-0">
                  <div className="xl:col-span-9 min-w-0 min-h-[260px] sm:min-h-[325px]">
                    <CandlestickChart
                      market={activeMarket}
                      markets={markets}
                      timeframe={effectiveChartTimeframe}
                      availableTimeframes={availableChartTimeframes}
                      openTrades={openTrades}
                      pivotEngulfingEvaluation={activePivotEvaluation}
                      trendPullbackEvaluation={activeTrendPullbackEvaluation}
                      onSelectSymbol={setSelectedSymbol}
                      onChangeTimeframe={handleChangeChartTimeframe}
                    />
                  </div>

                  {/* Quick Controls Panel */}
                  <section className="xl:col-span-3 min-w-0 bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-3.5 sm:p-4 shadow-[0_10px_28px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col justify-between gap-3">
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm sm:text-[15px] font-semibold text-white">Quick Controls</h2>
                        <span className="text-[11px] font-mono-num text-slate-400 truncate">
                          {settings.strategy === 'Trend-Pullback Confluence'
                            ? 'Trend-PB'
                            : settings.strategy}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 xl:grid-cols-1 gap-2 sm:gap-2.5">
                        <button
                          type="button"
                          onClick={handleAutoTradeOn}
                          className={`w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 sm:px-4 rounded-xl bg-gradient-to-b from-[#18cf65] to-[#119948] hover:brightness-110 active:scale-[0.99] text-white font-semibold text-xs sm:text-sm shadow-[0_4px_14px_rgba(17,153,72,0.35),inset_0_1px_0_rgba(255,255,255,0.22)] cursor-pointer transition-all ${
                            autoTrade ? 'ring-2 ring-emerald-300/70' : ''
                          }`}
                        >
                          <Play className="w-4 h-4 fill-white shrink-0" />
                          <span>Start Trading</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleAutoTradeOff}
                          className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 sm:px-4 rounded-xl bg-gradient-to-b from-[#df4343] to-[#ba2828] hover:brightness-110 active:scale-[0.99] text-white font-semibold text-xs sm:text-sm shadow-[0_4px_14px_rgba(186,40,40,0.28),inset_0_1px_0_rgba(255,255,255,0.2)] cursor-pointer transition-all"
                        >
                          <Pause className="w-4 h-4 fill-white shrink-0" />
                          <span>Pause</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            handleAutoTradeOff();
                            setScannerEnabled(false);
                          }}
                          className="w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 sm:px-4 rounded-xl bg-gradient-to-b from-[#cb2f2f] to-[#981919] hover:brightness-110 active:scale-[0.99] text-white font-semibold text-xs sm:text-sm shadow-[0_4px_14px_rgba(152,25,25,0.28),inset_0_1px_0_rgba(255,255,255,0.18)] cursor-pointer transition-all"
                        >
                          <Square className="w-4 h-4 fill-white shrink-0" />
                          <span>Stop</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleEmergencyStop}
                          className={`w-full min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-3 sm:px-4 rounded-xl bg-gradient-to-b from-[#2c394f] to-[#1e283b] hover:from-[#374763] hover:to-[#243047] border border-[#3c4d6b] text-slate-100 font-semibold text-xs sm:text-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] cursor-pointer transition-all ${
                            emergencyStopped ? 'ring-2 ring-rose-500/70' : ''
                          }`}
                        >
                          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                          <span className="truncate">Emergency Stop</span>
                        </button>
                      </div>
                    </div>

                    {/* Compact Manual Order Bar preserved for instant BUY / SELL */}
                    <div className="pt-2.5 border-t border-[#1e2c44] grid grid-cols-12 gap-1.5">
                      <select
                        value={manualLots}
                        onChange={(e) => setManualLots(Number(e.target.value))}
                        aria-label="Manual order lot size"
                        className="col-span-4 min-h-[40px] bg-[#0b1322] border border-[#273855] rounded-lg px-1.5 sm:px-2 py-1.5 text-xs font-mono-num font-semibold text-white focus:outline-none focus:border-sky-400 cursor-pointer"
                      >
                        {[0.01, 0.05, 0.1, 0.25, 0.5, 1.0].map((lot) => (
                          <option key={lot} value={lot}>
                            {lot.toFixed(2)} Lots
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => handleManualTrade('BUY')}
                        className="col-span-4 min-h-[40px] py-1.5 px-2 rounded-lg bg-[#128f44] hover:bg-[#16a851] text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        <span>BUY</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleManualTrade('SELL')}
                        className="col-span-4 min-h-[40px] py-1.5 px-2 rounded-lg bg-[#b92525] hover:bg-[#d12c2c] text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <ArrowDownRight className="w-3.5 h-3.5" />
                        <span>SELL</span>
                      </button>
                    </div>
                  </section>
                </div>

                {/* ROW 3: 3 Color-Tinted Feature Cards (Immediate Hedge | Recovery Trades | Risk Protection) */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
                  {/* Card 1: Immediate Hedge */}
                  <section className="min-w-0 bg-gradient-to-br from-[#0d2722] via-[#0c1c1e] to-[#0a131c] border border-[#1a5244] rounded-xl p-3.5 sm:p-4 shadow-[0_8px_22px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col justify-between gap-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0">
                          <Shield className="w-5 h-5 text-[#22e066]" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold text-white">
                            <span>Immediate Hedge</span>
                            <span
                              className={
                                immediateHedge.enabled ? 'text-[#22e066]' : 'text-slate-400'
                              }
                            >
                              ({immediateHedge.enabled ? 'ON' : 'OFF'})
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 mt-0.5">
                            Auto opposite trades on loss
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={immediateHedge.enabled}
                        aria-label="Toggle Immediate Hedge"
                        onClick={() =>
                          updateImmediateHedgeSetting('enabled', !immediateHedge.enabled)
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          immediateHedge.enabled ? 'bg-[#1bd985]' : 'bg-slate-600/80'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            immediateHedge.enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex flex-col gap-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dash-hedge-trigger"
                          className="text-slate-200 min-w-0 flex-1 leading-snug"
                        >
                          Hedge Trigger ({activeCanonBase} pips)
                        </label>
                        <input
                          id="dash-hedge-trigger"
                          type="number"
                          min={0.5}
                          step={0.5}
                          value={activeHedgeTriggerPips}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val) && val > 0) {
                              updateImmediateHedgeSetting('adverseTriggerPipsByBase', {
                                ...immediateHedge.adverseTriggerPipsByBase,
                                [activeCanonBase]: val,
                              });
                            }
                          }}
                          className="w-[116px] sm:w-[128px] shrink-0 bg-[#0b131d] border border-[#24403b] rounded-lg px-2.5 py-1.5 font-mono-num text-white focus:outline-none focus:border-emerald-400"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dash-hedge-ratio"
                          className="text-slate-200 min-w-0 flex-1 leading-snug"
                        >
                          Hedge Lot Ratio
                        </label>
                        <select
                          id="dash-hedge-ratio"
                          value={immediateHedge.hedgeRatio}
                          onChange={(e) =>
                            updateImmediateHedgeSetting('hedgeRatio', Number(e.target.value))
                          }
                          className="w-[116px] sm:w-[128px] shrink-0 bg-[#0b131d] border border-[#24403b] rounded-lg px-2.5 py-1.5 font-mono-num text-white focus:outline-none focus:border-emerald-400 cursor-pointer"
                        >
                          {[0.25, 0.5, 0.75, 1.0].map((r) => (
                            <option key={r} value={r}>
                              {r.toFixed(2)}x
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </section>

                  {/* Card 2: Recovery Trades */}
                  <section className="min-w-0 bg-gradient-to-br from-[#0f2140] via-[#0d182d] to-[#0a1220] border border-[#204278] rounded-xl p-3.5 sm:p-4 shadow-[0_8px_22px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-400/35 flex items-center justify-center shrink-0">
                          <RefreshCw className="w-5 h-5 text-[#2ea3ff]" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold text-white">
                            <span>Recovery Trades</span>
                            <span
                              className={
                                automaticRecovery.enabled ? 'text-[#2ea3ff]' : 'text-sky-300/80'
                              }
                            >
                              ({automaticRecovery.enabled ? 'ON' : 'OFF'})
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 mt-0.5">
                            {automaticRecovery.tradesPerBatch} opposite trades on loss · Martingale OFF
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={automaticRecovery.enabled}
                        aria-label="Toggle Recovery Trades"
                        onClick={() =>
                          updateAutomaticRecoverySetting('enabled', !automaticRecovery.enabled)
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          automaticRecovery.enabled ? 'bg-[#2ea3ff]' : 'bg-slate-600/80'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            automaticRecovery.enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex flex-col gap-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="dash-rec-count" className="text-slate-200 min-w-0 flex-1 leading-snug">
                          Trades (2–10)
                        </label>
                        <select
                          id="dash-rec-count"
                          value={automaticRecovery.tradesPerBatch}
                          onChange={(e) =>
                            updateAutomaticRecoverySetting('tradesPerBatch', Number(e.target.value))
                          }
                          className="w-[122px] sm:w-[138px] shrink-0 bg-[#0b1322] border border-[#24395c] rounded-lg px-2.5 py-1 font-mono-num text-white focus:outline-none focus:border-sky-400 cursor-pointer"
                        >
                          {[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="dash-rec-lots" className="text-slate-200 min-w-0 flex-1 leading-snug">
                          Recovery Lot Size
                        </label>
                        <select
                          id="dash-rec-lots"
                          value={
                            automaticRecovery.lotSizingMode === 'MATCH_ORIGINAL'
                              ? 'MATCH_ORIGINAL'
                              : String(automaticRecovery.fixedRecoveryLots)
                          }
                          onChange={(e) => {
                            if (e.target.value === 'MATCH_ORIGINAL') {
                              updateAutomaticRecoverySetting('lotSizingMode', 'MATCH_ORIGINAL');
                            } else {
                              updateAutomaticRecoverySetting('lotSizingMode', 'FIXED_LOTS');
                              updateAutomaticRecoverySetting(
                                'fixedRecoveryLots',
                                Number(e.target.value)
                              );
                            }
                          }}
                          className="w-[122px] sm:w-[138px] shrink-0 bg-[#0b1322] border border-[#24395c] rounded-lg px-2 sm:px-2.5 py-1 text-white focus:outline-none focus:border-sky-400 cursor-pointer"
                        >
                          <option value="MATCH_ORIGINAL">Match Original</option>
                          {[0.01, 0.02, 0.05, 0.1, 0.25, 0.5].map((l) => (
                            <option key={l} value={String(l)}>
                              {l.toFixed(2)} Lots
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dash-rec-target"
                          className="text-slate-200 min-w-0 flex-1 leading-snug"
                        >
                          Profit Target ({displayedAccount.currency})
                        </label>
                        <input
                          id="dash-rec-target"
                          type="number"
                          min={0.5}
                          step={0.5}
                          value={automaticRecovery.basketProfitTarget}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              updateAutomaticRecoverySetting('basketProfitTarget', val);
                            }
                          }}
                          className="w-[122px] sm:w-[138px] shrink-0 bg-[#0b1322] border border-[#24395c] rounded-lg px-2.5 py-1 font-mono-num text-white focus:outline-none focus:border-sky-400"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dash-rec-maxloss"
                          className="text-slate-200 min-w-0 flex-1 leading-snug"
                        >
                          Max Basket Loss ({displayedAccount.currency})
                        </label>
                        <input
                          id="dash-rec-maxloss"
                          type="number"
                          min={1}
                          step={5}
                          value={automaticRecovery.maxBasketLoss}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              updateAutomaticRecoverySetting('maxBasketLoss', val);
                            }
                          }}
                          className="w-[122px] sm:w-[138px] shrink-0 bg-[#0b1322] border border-[#24395c] rounded-lg px-2.5 py-1 font-mono-num text-white focus:outline-none focus:border-sky-400"
                        />
                      </div>
                    </div>
                  </section>

                  {/* Card 3: Risk Protection */}
                  <section className="min-w-0 bg-gradient-to-br from-[#2d210e] via-[#1f1810] to-[#131216] border border-[#664b1c] rounded-xl p-3.5 sm:p-4 shadow-[0_8px_22px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center shrink-0">
                          <Zap className="w-5 h-5 text-[#ffcf00]" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold text-white">
                            <span>Risk Protection</span>
                            <span
                              className={
                                emergencyEquityStop.enabled ? 'text-[#22e066]' : 'text-slate-400'
                              }
                            >
                              ({emergencyEquityStop.enabled ? 'ON' : 'OFF'})
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 mt-0.5">
                            Keep your account safe
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={emergencyEquityStop.enabled}
                        aria-label="Toggle Risk Protection"
                        onClick={() =>
                          handleUpdateEmergencyEquityStop('enabled', !emergencyEquityStop.enabled)
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          emergencyEquityStop.enabled ? 'bg-[#1bd985]' : 'bg-slate-600/80'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            emergencyEquityStop.enabled ? 'translate-x-5.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex flex-col gap-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dash-risk-dailyloss"
                          className="text-slate-200 min-w-0 flex-1 leading-snug"
                        >
                          Max Daily Loss
                        </label>
                        <select
                          id="dash-risk-dailyloss"
                          value={settings.maxDailyLoss}
                          onChange={(e) => updateSetting('maxDailyLoss', e.target.value)}
                          className="w-[116px] sm:w-[128px] shrink-0 bg-[#141315] border border-[#4a3b1f] rounded-lg px-2.5 py-1.5 font-mono-num text-white focus:outline-none focus:border-amber-400 cursor-pointer"
                        >
                          {['-2%', '-5%', '-10%', '-15%'].map((l) => (
                            <option key={l} value={l}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dash-risk-spread"
                          className="text-slate-200 min-w-0 flex-1 leading-snug"
                        >
                          Max Spread (pts)
                        </label>
                        <select
                          id="dash-risk-spread"
                          value={automaticRecovery.maxSpreadPoints}
                          onChange={(e) => {
                            const pts = Number(e.target.value);
                            updateAutomaticRecoverySetting('maxSpreadPoints', pts);
                            updateImmediateHedgeSetting('maxSpreadPoints', pts);
                          }}
                          className="w-[116px] sm:w-[128px] shrink-0 bg-[#141315] border border-[#4a3b1f] rounded-lg px-2.5 py-1.5 font-mono-num text-white focus:outline-none focus:border-amber-400 cursor-pointer"
                        >
                          {[15, 25, 30, 50, 100].map((pts) => (
                            <option key={pts} value={pts}>
                              {pts} pts
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="dash-risk-equitystop"
                          className="text-slate-200 min-w-0 flex-1 leading-snug"
                        >
                          Equity Stop ({displayedAccount.currency})
                        </label>
                        <input
                          id="dash-risk-equitystop"
                          type="number"
                          min={0}
                          step={10}
                          value={emergencyEquityStop.stopBelowEquity}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              handleUpdateEmergencyEquityStop('stopBelowEquity', val);
                            }
                          }}
                          className="w-[116px] sm:w-[128px] shrink-0 bg-[#141315] border border-[#4a3b1f] rounded-lg px-2.5 py-1.5 font-mono-num text-white focus:outline-none focus:border-amber-400"
                        />
                      </div>
                    </div>
                  </section>
                </div>

                {/* Live Active Baskets & Diagnostics (only rendered when active or selected) */}
                {settings.strategy === 'Trend-Pullback Confluence' && (
                  <TrendPullbackDiagnosticsPanel
                    markets={markets}
                    config={trendPullback}
                    openTrades={openTrades}
                    maxOpenTrades={settings.maxOpenTrades}
                    selectedSymbol={activeMarket.symbol}
                    onSelectSymbol={setSelectedSymbol}
                    bridgeServerTimeSec={bridgeServerTimeSec}
                    bridgeUtcOffsetSec={bridgeUtcOffsetSec}
                    accountBalance={liveAccount?.balance ?? simBalance}
                    fallbackLots={manualLots}
                    onDisableSessionRestriction={() => {
                      updateTrendPullbackSetting('enableSessionFilter', false);
                      appendLog(
                        'Session hour restriction removed: trading allowed across all market-open hours',
                        'info',
                        'check'
                      );
                    }}
                  />
                )}

                {(immediateHedge.enabled || hasActiveHedgeBaskets || Boolean(hedgeAccountBlockedReason)) && (
                  <HedgeMonitorPanel
                    config={immediateHedge}
                    baskets={hedgeBaskets}
                    accountCurrency={displayedAccount.currency}
                    marginMode={displayedAccount.marginMode}
                    accountBlockedReason={hedgeAccountBlockedReason}
                    markets={markets}
                    onCloseBasket={(basketId) => void handleCloseHedgeBasket(basketId)}
                    onOpenSettings={() => setActiveTab('settings')}
                    compact
                  />
                )}

                {(automaticRecovery.enabled ||
                  hasActiveRecoveryBaskets ||
                  Boolean(recoveryAccountBlockedReason)) && (
                  <RecoveryMonitorPanel
                    config={automaticRecovery}
                    baskets={recoveryBaskets}
                    accountCurrency={displayedAccount.currency}
                    marginMode={displayedAccount.marginMode}
                    accountBlockedReason={recoveryAccountBlockedReason}
                    markets={markets}
                    onCloseBasket={(basketId) => void handleCloseRecoveryBasket(basketId)}
                    onOpenSettings={() => setActiveTab('settings')}
                    compact
                  />
                )}

                {/* Below-the-fold Scanner + Open Trades + Activity Log */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 min-w-0">
                  <section className="xl:col-span-4 min-w-0 bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-3.5 flex flex-col">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#1c283e]">
                      <div className="flex items-center gap-2">
                        <BarChart2 className="w-4 h-4 text-sky-400" />
                        <h2 className="text-[13px] font-semibold text-white">
                          Market Scanner ({totalAvailableSymbols}/{APPROVED_INSTRUMENT_BASES.length})
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRefreshScanner()}
                        title="Refresh Markets Scan"
                        className="p-1 rounded hover:bg-[#1b2840] text-emerald-400 cursor-pointer transition-colors"
                      >
                        <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
                      </button>
                    </div>
                    <div className="flex flex-col divide-y divide-[#1a2438] max-h-[175px] overflow-y-auto">
                      {markets.map((m) => {
                        const isSelected = m.symbol === activeMarket.symbol;
                        const isBull = m.bias === 'Bullish';
                        const isBear = m.bias === 'Bearish';
                        const availability = classifyMarketAvailability(m);
                        return (
                          <button
                            key={m.symbol}
                            type="button"
                            onClick={() => setSelectedSymbol(m.symbol)}
                            className={`w-full flex items-center justify-between py-1.5 px-2 rounded text-xs cursor-pointer transition-colors ${
                              isSelected ? 'bg-[#1a2944] text-white' : 'hover:bg-[#141f34] text-slate-200'
                            }`}
                          >
                            <span className="font-semibold">{m.symbol}</span>
                            <span className="font-mono-num text-slate-300">
                              {m.bid > 0 ? formatSymbolPrice(m.symbol, m.bid) : '—'}
                            </span>
                            <span
                              className={`font-semibold ${
                                m.tradable === false
                                  ? 'text-rose-400'
                                  : isBull
                                  ? 'text-emerald-400'
                                  : isBear
                                  ? 'text-rose-400'
                                  : 'text-amber-400'
                              }`}
                            >
                              {m.tradable === false ? availability.shortLabel : m.bias}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section className="xl:col-span-4 min-w-0 bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-3.5 flex flex-col">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#1c283e]">
                      <div className="flex items-center gap-2">
                        <Briefcase className="w-4 h-4 text-emerald-400" />
                        <h2 className="text-[13px] font-semibold text-white">
                          Open Trades ({openTrades.length})
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('recovery')}
                        className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                      >
                        Manage →
                      </button>
                    </div>
                    {openTrades.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-400">
                        No open trades right now.
                      </div>
                    ) : (
                      <div className="overflow-y-auto max-h-[175px] divide-y divide-[#1a2438] text-xs font-mono-num">
                        {openTrades.map((t) => (
                          <div key={t.id} className="flex items-center justify-between py-1.5 px-1">
                            <span className="font-sans font-semibold text-white">{t.symbol}</span>
                            <span
                              className={`font-sans font-bold ${
                                t.type === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {t.type} {t.lots.toFixed(2)}
                            </span>
                            <span
                              className={`font-semibold ${
                                t.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {t.profit >= 0 ? '+' : ''}
                              {t.profit.toFixed(2)}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCloseTrade(t.id)}
                              title="Close Trade"
                              className="p-1 rounded hover:bg-rose-600/80 text-slate-400 hover:text-white cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section className="xl:col-span-4 min-w-0 bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-3.5 flex flex-col">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#1c283e]">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-slate-300" />
                        <h2 className="text-[13px] font-semibold text-white">Activity Log</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLogs([])}
                        className="text-[11px] font-medium text-slate-400 hover:text-white cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                    <div className="flex flex-col gap-1.5 max-h-[175px] overflow-y-auto text-xs">
                      {logs.length === 0 ? (
                        <div className="py-6 text-center text-slate-500">Activity log cleared.</div>
                      ) : (
                        logs.slice(0, 12).map((entry) => (
                          <div key={entry.id} className="flex items-center gap-2 leading-snug min-w-0">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                entry.level === 'success'
                                  ? 'bg-emerald-500'
                                  : entry.level === 'warning'
                                  ? 'bg-amber-400'
                                  : entry.level === 'error'
                                  ? 'bg-rose-500'
                                  : 'bg-sky-500'
                              }`}
                            />
                            <span className="font-mono-num text-slate-400 text-[11px] shrink-0">
                              {entry.timestamp.split(' ')[1] || entry.timestamp}
                            </span>
                            <span className="text-slate-200 truncate">{entry.message}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </section>
                </div>
              </div>
            )}

            {activeTab === 'strategies' && (
              <div className="flex flex-col gap-3.5 min-w-0">
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 min-w-0">
                  <section className="xl:col-span-4 min-w-0 bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[#1c283e] pb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <BarChart2 className="w-4 h-4 text-sky-400 shrink-0" />
                        <h2 className="text-sm font-semibold text-white truncate">Strategy Configuration</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('settings')}
                        className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Advanced Settings →
                      </button>
                    </div>

                    <div className="flex flex-col gap-2.5 text-xs">
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Active Strategy</span>
                        <select
                          value={settings.strategy}
                          onChange={(e) =>
                            updateSetting('strategy', e.target.value as TradingStrategy)
                          }
                          className="w-[150px] sm:w-[185px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2 sm:px-2.5 py-1.5 text-white focus:outline-none focus:border-sky-400 cursor-pointer"
                        >
                          {(
                            [
                              'Confluence',
                              'EMA Cross',
                              'Breakout',
                              'Scalping',
                              'Pivot Engulfing',
                              'Trend-Pullback Confluence',
                            ] as TradingStrategy[]
                          ).map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Timeframe</span>
                        <select
                          value={effectiveChartTimeframe}
                          onChange={(e) => handleChangeChartTimeframe(e.target.value as Timeframe)}
                          className="w-[150px] sm:w-[185px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 text-white focus:outline-none focus:border-sky-400 cursor-pointer"
                        >
                          {availableChartTimeframes.map((tf) => (
                            <option key={tf} value={tf}>
                              {tf}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Risk Per Trade</span>
                        <select
                          value={settings.riskPerTrade}
                          onChange={(e) => updateSetting('riskPerTrade', e.target.value)}
                          className="w-[150px] sm:w-[185px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 font-mono-num text-white focus:outline-none focus:border-sky-400 cursor-pointer"
                        >
                          {['0.5%', '1%', '2%', '3%', '5%'].map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Max Open Trades</span>
                        <select
                          value={settings.maxOpenTrades}
                          onChange={(e) => updateSetting('maxOpenTrades', Number(e.target.value))}
                          className="w-[150px] sm:w-[185px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 font-mono-num text-white focus:outline-none focus:border-sky-400 cursor-pointer"
                        >
                          {[2, 3, 5, 8, 10, 15].map((n) => (
                            <option key={n} value={n}>
                              {n}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="flex flex-col gap-2 pt-2.5 border-t border-[#1c283e]">
                      {[
                        { key: 'useTrendFilter' as const, label: 'Use Trend Filter (SMA/EMA)' },
                        { key: 'useVolumeFilter' as const, label: 'Use Volume Filter' },
                        { key: 'enableNewsFilter' as const, label: 'Enable News Filter' },
                      ].map(({ key, label }) => {
                        const checked = settings[key];
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => updateSetting(key, !checked)}
                            className="flex items-center gap-2 text-left text-xs text-slate-200 hover:text-white cursor-pointer"
                          >
                            <span
                              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                checked
                                  ? 'bg-emerald-500 border-emerald-400 text-white'
                                  : 'bg-[#0b1322] border-[#304364] text-transparent'
                              }`}
                            >
                              <Check className="w-3 h-3 stroke-[3]" />
                            </span>
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <div className="xl:col-span-8 min-w-0 min-h-[260px] sm:min-h-[340px]">
                    <CandlestickChart
                      market={activeMarket}
                      markets={markets}
                      timeframe={effectiveChartTimeframe}
                      availableTimeframes={availableChartTimeframes}
                      openTrades={openTrades}
                      pivotEngulfingEvaluation={activePivotEvaluation}
                      trendPullbackEvaluation={activeTrendPullbackEvaluation}
                      onSelectSymbol={setSelectedSymbol}
                      onChangeTimeframe={handleChangeChartTimeframe}
                    />
                  </div>
                </div>

                {settings.strategy === 'Trend-Pullback Confluence' && (
                  <TrendPullbackDiagnosticsPanel
                    markets={markets}
                    config={trendPullback}
                    openTrades={openTrades}
                    maxOpenTrades={settings.maxOpenTrades}
                    selectedSymbol={activeMarket.symbol}
                    onSelectSymbol={setSelectedSymbol}
                    bridgeServerTimeSec={bridgeServerTimeSec}
                    bridgeUtcOffsetSec={bridgeUtcOffsetSec}
                    accountBalance={liveAccount?.balance ?? simBalance}
                    fallbackLots={manualLots}
                    onDisableSessionRestriction={() => {
                      updateTrendPullbackSetting('enableSessionFilter', false);
                      appendLog(
                        'Session hour restriction removed: trading allowed across all market-open hours',
                        'info',
                        'check'
                      );
                    }}
                  />
                )}

                <section className="bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-4">
                  <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-[#1c283e]">
                    <h2 className="text-sm font-semibold text-white">
                      Approved Instrument Scanner ({totalAvailableSymbols}/{APPROVED_INSTRUMENT_BASES.length})
                    </h2>
                    <button
                      type="button"
                      onClick={() => void handleRefreshScanner()}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#16233b] hover:bg-[#1e2f4f] text-xs font-medium text-emerald-300 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                      <span>Scan Now</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                    {markets.map((m) => {
                      const availability = classifyMarketAvailability(m);
                      return (
                        <div
                          key={m.symbol}
                          className={`p-3 rounded-lg border flex flex-col gap-1.5 ${
                            m.symbol === activeMarket.symbol
                              ? 'bg-[#17253e] border-sky-400/50'
                              : 'bg-[#0c1424] border-[#1f2d47]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <button
                              type="button"
                              onClick={() => setSelectedSymbol(m.symbol)}
                              className="font-bold text-white hover:text-sky-300 cursor-pointer"
                            >
                              {m.symbol}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleMarketEnabled(m.symbol)}
                              className="text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
                            >
                              {m.enabled === false ? 'Off' : 'On'}
                            </button>
                          </div>
                          <div className="flex items-center justify-between font-mono-num text-slate-300">
                            <span>Bid {m.bid > 0 ? formatSymbolPrice(m.symbol, m.bid) : '—'}</span>
                            <span>{m.confluenceScore}/9</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {m.tradable === false ? availability.detail : `${m.bias} · Spread ${m.spreadPips.toFixed(1)} pips`}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            )}

            {activeTab === 'risk-control' && (
              <div className="flex flex-col gap-3.5">
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
                  <section className="bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between border-b border-[#1c283e] pb-2.5">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-400" />
                        <h2 className="text-sm font-semibold text-white">Equity Goal Protection</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => updateKillSwitchSetting('enabled', !equityKillSwitch.enabled)}
                        className={`px-2.5 py-0.5 rounded text-xs font-bold cursor-pointer ${
                          equityKillSwitch.enabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {equityKillSwitch.enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    <div className="flex flex-col gap-2.5 text-xs">
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Goal Mode</span>
                        <select
                          value={equityKillSwitch.targetType}
                          onChange={(e) =>
                            updateKillSwitchSetting(
                              'targetType',
                              e.target.value as 'PROFIT_TARGET' | 'ACCOUNT_EQUITY'
                            )
                          }
                          className="w-[130px] sm:w-[155px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 text-white"
                        >
                          <option value="PROFIT_TARGET">Profit Target</option>
                          <option value="ACCOUNT_EQUITY">Equity Target</option>
                        </select>
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Target ({displayedAccount.currency})</span>
                        <input
                          type="number"
                          min={0.01}
                          step="any"
                          value={equityKillSwitch.targetAmount}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) updateKillSwitchSetting('targetAmount', val);
                          }}
                          className="w-[130px] sm:w-[155px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                        />
                      </label>
                      <div className="text-[11px] text-slate-400">
                        {killSwitchEvaluation.statusMessage}
                      </div>
                    </div>
                  </section>

                  <section className="min-w-0 bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between border-b border-[#1c283e] pb-2.5">
                      <div className="flex items-center gap-2">
                        <OctagonAlert className="w-4 h-4 text-rose-400" />
                        <h2 className="text-sm font-semibold text-white">Emergency Equity Floor</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateEmergencyEquityStop('enabled', !emergencyEquityStop.enabled)
                        }
                        className={`px-2.5 py-0.5 rounded text-xs font-bold cursor-pointer ${
                          emergencyEquityStop.enabled
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {emergencyEquityStop.enabled ? 'ON' : 'OFF'}
                      </button>
                    </div>
                    <div className="flex flex-col gap-2.5 text-xs">
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Stop Below ({displayedAccount.currency})</span>
                        <input
                          type="number"
                          min={0}
                          step={10}
                          value={emergencyEquityStop.stopBelowEquity}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) {
                              handleUpdateEmergencyEquityStop('stopBelowEquity', val);
                            }
                          }}
                          className="w-[130px] sm:w-[155px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Max Daily Loss</span>
                        <select
                          value={settings.maxDailyLoss}
                          onChange={(e) => updateSetting('maxDailyLoss', e.target.value)}
                          className="w-[130px] sm:w-[155px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                        >
                          {['-2%', '-5%', '-10%', '-15%'].map((l) => (
                            <option key={l} value={l}>
                              {l}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="text-[11px] text-slate-400">
                        {emergencyEquityStopEvaluation.statusMessage}
                      </div>
                    </div>
                  </section>

                  <section className="min-w-0 bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between border-b border-[#1c283e] pb-2.5">
                      <div className="flex items-center gap-2">
                        <Zap className="w-4 h-4 text-amber-400" />
                        <h2 className="text-sm font-semibold text-white">Fast Profit &amp; SL/TP</h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('settings')}
                        className="text-xs text-sky-400 hover:text-sky-300 cursor-pointer"
                      >
                        Full Settings →
                      </button>
                    </div>
                    <div className="flex flex-col gap-2 text-xs">
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Take Profit Pips</span>
                        <input
                          type="number"
                          min={SL_TP_MIN_PIPS}
                          max={SL_TP_MAX_PIPS}
                          value={settings.takeProfitPips}
                          onChange={(e) => updateSetting('takeProfitPips', Number(e.target.value))}
                          className="w-[120px] sm:w-[140px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        <span className="text-slate-300 min-w-0 flex-1">Stop Loss Pips</span>
                        <input
                          type="number"
                          min={SL_TP_MIN_PIPS}
                          max={SL_TP_MAX_PIPS}
                          value={settings.stopLossPips}
                          onChange={(e) => updateSetting('stopLossPips', Number(e.target.value))}
                          className="w-[120px] sm:w-[140px] shrink-0 bg-[#0b1322] border border-[#283956] rounded-lg px-2.5 py-1.5 font-mono-num text-white"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          updateFastProfitSetting(
                            'enableQuickTakeProfit',
                            !fastProfitProtection.enableQuickTakeProfit
                          )
                        }
                        className="flex items-center justify-between pt-1 text-left cursor-pointer"
                      >
                        <span className="text-slate-300">Quick Take Profit ({fastProfitProtection.quickProfitPips}p)</span>
                        <span
                          className={
                            fastProfitProtection.enableQuickTakeProfit
                              ? 'text-emerald-400 font-bold'
                              : 'text-slate-500'
                          }
                        >
                          {fastProfitProtection.enableQuickTakeProfit ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {(activeTab === 'recovery' || activeTab === 'open-trades') && (
              <OpenTradesView
                dataSourceMode={dataSourceMode}
                openTrades={openTrades}
                closedTrades={closedTrades}
                markets={markets}
                selectedSymbol={activeMarket.symbol}
                accountCurrency={displayedAccount.currency}
                marginMode={displayedAccount.marginMode}
                immediateHedge={immediateHedge}
                hedgeBaskets={hedgeBaskets}
                hedgeAccountBlockedReason={hedgeAccountBlockedReason}
                onCloseHedgeBasket={(basketId) => void handleCloseHedgeBasket(basketId)}
                onOpenHedgeSettings={() => setActiveTab('settings')}
                automaticRecovery={automaticRecovery}
                recoveryBaskets={recoveryBaskets}
                recoveryAccountBlockedReason={recoveryAccountBlockedReason}
                onCloseRecoveryBasket={(basketId) => void handleCloseRecoveryBasket(basketId)}
                onOpenRecoverySettings={() => setActiveTab('settings')}
                onSelectSymbol={setSelectedSymbol}
                manualLots={manualLots}
                onChangeLots={setManualLots}
                onManualTrade={handleManualTrade}
                onCloseTrade={(id) => void handleCloseTrade(id, 'Manual Close')}
                onCloseAllTrades={() => void handleCloseAllTrades()}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                pivotEngulfing={pivotEngulfing}
                pivotValidationErrors={pivotValidation.errors}
                trendPullback={trendPullback}
                trendPullbackValidationErrors={trendPullbackValidation.errors}
                slTpValidationErrors={slTpValidation.errors}
                equityKillSwitch={equityKillSwitch}
                killSwitchEvaluation={killSwitchEvaluation}
                killSwitchValidationErrors={killSwitchValidation.errors}
                emergencyEquityStop={emergencyEquityStop}
                emergencyEquityStopEvaluation={emergencyEquityStopEvaluation}
                emergencyEquityStopValidationErrors={emergencyEquityStopValidation.errors}
                fastProfitProtection={fastProfitProtection}
                fastProfitValidationErrors={fastProfitValidation.errors}
                immediateHedge={immediateHedge}
                immediateHedgeValidationErrors={immediateHedgeValidation.errors}
                automaticRecovery={automaticRecovery}
                automaticRecoveryValidationErrors={automaticRecoveryValidation.errors}
                mt5TerminalPath={mt5TerminalPath}
                bridgeConnected={isLiveConnected}
                connectedBrokerCompany={displayedAccount.company}
                connectedBrokerServer={displayedAccount.server}
                marginMode={displayedAccount.marginMode}
                accountCurrency={displayedAccount.currency}
                manualLots={manualLots}
                selectedSymbol={selectedSymbol}
                scannerEnabled={scannerEnabled}
                markets={markets}
                accountMode={accountMode}
                hasUnsavedChanges={hasUnsavedChanges}
                isSaving={isSavingSettings}
                lastSavedAt={lastSavedAt}
                saveError={saveSettingsError}
                onUpdateSettings={updateSetting}
                onUpdatePivotEngulfing={updatePivotSetting}
                onUpdateTrendPullback={updateTrendPullbackSetting}
                onUpdateKillSwitch={updateKillSwitchSetting}
                onUpdateKillSwitchAndRearm={handleUpdateKillSwitchAndRearm}
                onUpdateEmergencyEquityStop={handleUpdateEmergencyEquityStop}
                onResetEmergencyEquityStop={handleResetEmergencyEquityStop}
                onUpdateFastProfitProtection={updateFastProfitSetting}
                onUpdateImmediateHedge={updateImmediateHedgeSetting}
                onResetImmediateHedgeDefaults={() => {
                  setImmediateHedge(createDefaultImmediateHedgeConfig());
                  appendLog('Immediate Hedge Management settings reset to defaults', 'info', 'info');
                }}
                onUpdateAutomaticRecovery={updateAutomaticRecoverySetting}
                onResetAutomaticRecoveryDefaults={() => {
                  setAutomaticRecovery(createDefaultAutomaticRecoveryConfig());
                  appendLog(
                    'Automatic Recovery Trade System settings reset to defaults',
                    'info',
                    'info'
                  );
                }}
                onConfirmResetKillSwitch={handleConfirmResetKillSwitch}
                onUpdateMt5TerminalPath={setMt5TerminalPath}
                onBrowseTerminalPath={() => void handleBrowseTerminalPath()}
                onOpenBrokerWizard={() => {
                  setBridgeModalOpen(true);
                  void refreshDetectedTerminals();
                }}
                onResetPivotDefaults={() => {
                  setPivotEngulfing({
                    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
                    tradingSymbols: [...DEFAULT_PIVOT_ENGULFING_CONFIG.tradingSymbols],
                  });
                  appendLog('Pivot Engulfing parameters reset to defaults', 'info', 'info');
                }}
                onResetTrendPullbackDefaults={() => {
                  setTrendPullback({
                    ...DEFAULT_TREND_PULLBACK_CONFIG,
                    tradingSymbols: [...DEFAULT_TREND_PULLBACK_CONFIG.tradingSymbols],
                  });
                  appendLog('Trend-Pullback Confluence parameters reset to defaults', 'info', 'info');
                }}
                onApplyTrendPullbackEaPreset={() => {
                  setSettings((prev) => ({
                    ...prev,
                    strategy: 'Trend-Pullback Confluence',
                    maxOpenTrades: 2,
                  }));
                  setManualLots(0.01);
                  setTrendPullback({
                    ...DEFAULT_TREND_PULLBACK_CONFIG,
                    tradingSymbols: [...DEFAULT_TREND_PULLBACK_CONFIG.tradingSymbols],
                  });
                  appendLog(
                    'Applied Trend-Pullback Confluence EA preset (0.01 lots · Max 2 trades · Market Open–Close (No Session Restriction) · MaxSpread 25 pts)',
                    'info',
                    'check'
                  );
                }}
                onChangeManualLots={(nextLots) => {
                  const clamped = Math.max(0.01, Math.min(100, Number(nextLots.toFixed(2))));
                  setManualLots(clamped);
                }}
                onSelectSymbol={setSelectedSymbol}
                onToggleScanner={setScannerEnabled}
                onToggleMarketEnabled={toggleMarketEnabled}
                onRequestAccountMode={requestSwitchAccountMode}
                onSaveSettings={handleSaveSettings}
                onResetDefaults={() => {
                  setMt5TerminalPath('');
                  setSettings(INITIAL_SETTINGS);
                  setPivotEngulfing({
                    ...DEFAULT_PIVOT_ENGULFING_CONFIG,
                    tradingSymbols: [...DEFAULT_PIVOT_ENGULFING_CONFIG.tradingSymbols],
                  });
                  setTrendPullback({
                    ...DEFAULT_TREND_PULLBACK_CONFIG,
                    tradingSymbols: [...DEFAULT_TREND_PULLBACK_CONFIG.tradingSymbols],
                  });
                  setEquityKillSwitch({ ...DEFAULT_EQUITY_KILL_SWITCH });
                  setEmergencyEquityStop((prev) =>
                    prev.triggered ? prev : { ...DEFAULT_EMERGENCY_EQUITY_STOP }
                  );
                  setFastProfitProtection({ ...DEFAULT_FAST_PROFIT_PROTECTION });
                  setImmediateHedge(createDefaultImmediateHedgeConfig());
                  setAutomaticRecovery(createDefaultAutomaticRecoveryConfig());
                  setManualLots(0.1);
                  setSelectedSymbol('XAUUSDm');
                  setScannerEnabled(true);
                  setAccountMode('DEMO');
                  setRealConfirmed(false);
                  setMarkets((prev) => prev.map((m) => ({ ...m, enabled: true })));
                  appendLog(
                    emergencyEquityStopRef.current.triggered
                      ? 'Settings reset to defaults (active Emergency Equity Floor stop preserved until reset)'
                      : 'Settings reset to defaults',
                    'info',
                    'info'
                  );
                }}
              />
            )}

            {activeTab === 'logs' && <LogsView logs={logs} onClearLogs={() => setLogs([])} />}

            {activeTab === 'about' && <AboutView />}
          </main>
        </div>

        {/* Bottom Status Footer Bar (desktop) */}
        <footer className="hidden md:flex h-[36px] px-4 bg-gradient-to-b from-[#0d1627] to-[#080f1c] border-t border-[#1d2b44] flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-3 whitespace-nowrap">
            <div className="flex items-center gap-2">
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  emergencyStopped
                    ? 'text-rose-400'
                    : autoTrade
                    ? 'text-[#22e066]'
                    : 'text-amber-400'
                }`}
              />
              <span className="font-medium text-white">
                {emergencyStopped
                  ? 'Emergency Stopped'
                  : autoTrade
                  ? 'Bot Running...'
                  : 'Bot Standby'}
              </span>
            </div>
            <span className="text-slate-600">|</span>
            <span className="text-slate-300 font-mono-num">
              Next Check: 00:00:{String(nextCheckSec).padStart(2, '0')}
            </span>
          </div>

          <div className="flex items-center gap-3 whitespace-nowrap">
            <div className="flex items-center gap-2">
              <BarChart2
                className={`w-4 h-4 ${isLiveConnected ? 'text-[#22e066]' : 'text-amber-400'}`}
              />
              <span className="text-slate-300">
                MT5 Bridge:{' '}
                <strong className={isLiveConnected ? 'text-[#22e066]' : 'text-amber-300'}>
                  {isLiveConnected ? 'Online' : 'Offline (Sim)'}
                </strong>
              </span>
            </div>
            <span className="text-slate-600">|</span>
            <span className="text-slate-300 font-mono-num">Port: 18765</span>
          </div>
        </footer>
      </div>

      {/* Universal MT5 Broker & Terminal Connection Modal */}
      <BrokerConnectionModal
        open={bridgeModalOpen}
        onClose={() => setBridgeModalOpen(false)}
        isLiveConnected={isLiveConnected}
        bridgeStatus={bridgeStatus}
        liveAccount={liveAccount}
        bridgeConnecting={bridgeConnecting}
        bridgeError={bridgeError}
        configuredTerminalPath={mt5TerminalPath}
        terminals={detectedTerminals}
        loadingTerminals={loadingTerminals}
        onRefreshTerminals={refreshDetectedTerminals}
        onSelectTerminal={handleSelectTerminalPath}
        onBrowseTerminal={handleBrowseTerminalPath}
        onConnectBridge={() => handleConnectBridge()}
        onUseSimulation={handleSwitchToSimulation}
      />

      {/* Explicit REAL Account Confirmation Modal (§5 Safety) */}
      {showRealConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#161e2b] border border-rose-500/60 rounded-lg shadow-2xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2 text-rose-400 border-b border-[#253145] pb-2.5">
              <ShieldAlert className="w-5 h-5" />
              <h3 className="text-sm font-bold text-white">Confirm REAL Account Execution</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              DEMO is the default safe operating mode. Enabling <strong>REAL</strong> mode authorizes
              manual and automated orders on live funds when your MT5 terminal is logged into a REAL
              MT5 broker account. Verify your risk settings ({settings.riskPerTrade}, SL{' '}
              {settings.stopLossPips} pips,{' '}
              {settings.enableTakeProfit ? `TP ${settings.takeProfitPips} pips` : 'TP Disabled (No TP)'})
              before continuing.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#253145] text-xs">
              <button
                type="button"
                onClick={() => {
                  setShowRealConfirmModal(false);
                  setAccountMode('DEMO');
                  setRealConfirmed(false);
                }}
                className="px-3.5 py-1.5 rounded bg-[#222d3f] hover:bg-[#2d3b52] text-slate-200 font-medium cursor-pointer"
              >
                Keep DEMO Safe Mode
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountMode('REAL');
                  setRealConfirmed(true);
                  setShowRealConfirmModal(false);
                  appendLog('User explicitly confirmed REAL account execution mode', 'warning', 'stop');
                }}
                className="px-4 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
              >
                I Confirm — Enable REAL Mode
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Manual Confirmation Modal for Equity Goal Reset */}
      {showKillSwitchResetModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#161e2b] border border-amber-500/60 rounded-lg shadow-2xl p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2 text-amber-400 border-b border-[#253145] pb-2.5">
              <OctagonAlert className="w-5 h-5" />
              <h3 className="text-sm font-bold text-white">Reset Equity Goal Target</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              <strong>{PROFIT_TARGET_BANNER_TEXT}</strong>. Confirming this reset clears the
              previous target notification and sets your profit baseline to the current equity (
              <span className="font-mono-num text-white">
                {monitoredEquity !== null
                  ? `${monitoredEquity.toFixed(2)} ${displayedAccount.currency}`
                  : 'current equity'}
              </span>
              ). You can edit, raise, lower, or disable your Equity Goal and resume Auto Trade at any time.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#253145] text-xs">
              <button
                type="button"
                onClick={() => setShowKillSwitchResetModal(false)}
                className="px-3.5 py-1.5 rounded bg-[#222d3f] hover:bg-[#2d3b52] text-slate-200 font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResetKillSwitch}
                className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
              >
                Reset Equity Goal
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenMobileApp={() => setMobileModalOpen(true)}
        activeRecoveryCount={activeRecoveryCount}
        openTradeCount={openTrades.length}
      />

      {/* Offline Status Indicator */}
      {!isOnline && (
        <div className="fixed bottom-20 md:bottom-11 left-3 z-40 px-3 py-1.5 rounded-lg bg-amber-600/95 text-white text-xs font-medium shadow-lg">
          Offline Mode · Using cached UI &amp; Simulated Preview
        </div>
      )}

      {/* Mobile Phone & Android APK Download Modal */}
      <MobileAppModal
        open={mobileModalOpen}
        onClose={() => setMobileModalOpen(false)}
        onRemoteServerUpdated={() => {
          void syncFromLiveBridge();
        }}
      />
    </div>
  );
}

export default App;
