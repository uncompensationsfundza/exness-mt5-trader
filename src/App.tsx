import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Briefcase,
  CandlestickChart as ChartIcon,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Square,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { AboutView } from './components/AboutView';
import { BrokerConnectionModal } from './components/BrokerConnectionModal';
import { CandlestickChart } from './components/CandlestickChart';
import { DerivBotBuilderView } from './components/DerivBotBuilderView';
import { UniversalBotMark } from './components/ExnessLogo';
import { HomeView } from './components/HomeView';
import { LogsView } from './components/LogsView';
import { MenuView } from './components/MenuView';
import { MobileAppModal } from './components/MobileAppModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OpenTradesView } from './components/OpenTradesView';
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
  validateSlTpSettings,
} from './services/mt5OrderMath';
import {
  connectDerivAccount,
  disconnectDerivAccount,
  FALLBACK_VOLATILITY_INDEX_ASSETS,
  fetchDerivEngineStatus,
  fetchDerivTickHistory,
  fetchDerivVolatilityAssets,
  getActiveDerivTransportMode,
  isLocalBackendAvailable,
  pushDerivConfigToServer,
  requestDerivProposal,
  resetDerivBotEngine,
  sellDerivContract,
  setLocalDerivTransportPreference,
  startDerivBotEngine,
  stopDerivBotEngine,
  subscribeBrowserDerivSnapshot,
  subscribeDerivTicks,
  syncDerivEngine,
  verifyDerivContractAvailability,
} from './services/derivApiClient';
import {
  DEFAULT_DERIV_BOT_CONFIG,
  initDerivSessionState,
  validateDerivBotConfig,
} from './services/derivStrategies';
import {
  DerivAccountInfo,
  DerivAccountMode,
  DerivBotConfig,
  DerivContractCheckResult,
  DerivEngineSnapshot,
  DerivExecutionPhase,
  DerivLogEntry,
  DerivOpenContract,
  DerivProposalQuote,
  DerivSessionState,
  DerivTickPoint,
  DerivTradeEntry,
  DerivTransportMode,
  DerivVolatilityAsset,
} from './types/deriv';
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
  BridgeStatus,
  Candle,
  ClosedTrade,
  DataSourceMode,
  MarketSymbol,
  MT5TerminalInfo,
  NavTab,
  OpenTrade,
  OrderSide,
  PivotEngulfingConfig,
  Timeframe,
  TradingSettings,
  TradingStrategy,
  TrendPullbackConfig,
} from './types/trading';

const BOT_AUTO_COMMENT = 'ExnessMT5Trader-AUTO';
const BOT_MANUAL_COMMENT = 'ExnessMT5Trader-MANUAL';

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
  // Independent Deriv Bot Builder state (isolated from MT5 bridge execution)
  const [derivBotConfig, setDerivBotConfig] = useState<DerivBotConfig>(() => ({
    ...DEFAULT_DERIV_BOT_CONFIG,
  }));
  const [derivAssets, setDerivAssets] = useState<DerivVolatilityAsset[]>(
    FALLBACK_VOLATILITY_INDEX_ASSETS
  );
  const [derivAssetsLoading, setDerivAssetsLoading] = useState<boolean>(false);
  const [derivAssetsFromApi, setDerivAssetsFromApi] = useState<boolean>(false);
  const [derivAssetsError, setDerivAssetsError] = useState<string | null>(null);
  const [derivContractCheck, setDerivContractCheck] =
    useState<DerivContractCheckResult | null>(null);
  const [derivLiveTick, setDerivLiveTick] = useState<DerivTickPoint | null>(null);
  const [derivTickHistory, setDerivTickHistory] = useState<DerivTickPoint[]>([]);
  const [derivAccount, setDerivAccount] = useState<DerivAccountInfo>({
    connected: false,
    authorized: false,
    connectionStatus: 'DISCONNECTED',
    accountMode: 'DEMO',
    isVirtual: true,
    loginid: '',
    currency: 'USD',
    balance: null,
    appId: DEFAULT_DERIV_BOT_CONFIG.appId,
    hasDemoToken: false,
    hasRealToken: false,
  });
  const [derivExecutionPhase, setDerivExecutionPhase] = useState<DerivExecutionPhase>('IDLE');
  const [derivPendingRecovery, setDerivPendingRecovery] = useState<boolean>(false);
  const [derivActiveProposal, setDerivActiveProposal] = useState<DerivProposalQuote | null>(null);
  const [derivOpenContracts, setDerivOpenContracts] = useState<DerivOpenContract[]>([]);
  const [derivRunning, setDerivRunning] = useState<boolean>(false);
  const [derivSessionState, setDerivSessionState] = useState<DerivSessionState>(() =>
    initDerivSessionState(DEFAULT_DERIV_BOT_CONFIG)
  );
  const [derivTrades, setDerivTrades] = useState<DerivTradeEntry[]>([]);
  const [derivLogs, setDerivLogs] = useState<DerivLogEntry[]>([]);
  const [derivActionError, setDerivActionError] = useState<string | null>(null);
  const [derivActionBusy, setDerivActionBusy] = useState<boolean>(false);
  const [derivLocalBackend] = useState<boolean>(() => isLocalBackendAvailable());
  const [derivTransportMode, setDerivTransportMode] = useState<DerivTransportMode>(() =>
    getActiveDerivTransportMode()
  );
  const [chartFeedMode, setChartFeedMode] = useState<'MT5' | 'DERIV'>('MT5');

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
  const inFlightOrderKeysRef = useRef<Set<string>>(new Set());
  const positionFirstSeenMsRef = useRef<Map<number, number>>(new Map());

  const hasHydratedSettingsRef = useRef<boolean>(false);
  const lastSavedSnapshotRef = useRef<string>('');
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestPayloadRef = useRef<PersistedSettingsPayload | null>(null);
  const pendingUnsavedRef = useRef<boolean>(false);
  const selectedSymbolRef = useRef<string>(selectedSymbol);
  const mt5TerminalPathRef = useRef<string>(mt5TerminalPath);
  const settingsRef = useRef<TradingSettings>(settings);
  const pivotEngulfingRef = useRef<PivotEngulfingConfig>(pivotEngulfing);
  const trendPullbackRef = useRef<TrendPullbackConfig>(trendPullback);
  const derivBotConfigRef = useRef<DerivBotConfig>(derivBotConfig);
  const derivRunningRef = useRef<boolean>(derivRunning);
  const derivSessionStateRef = useRef<DerivSessionState>(derivSessionState);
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
  derivBotConfigRef.current = derivBotConfig;
  derivRunningRef.current = derivRunning;
  derivSessionStateRef.current = derivSessionState;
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

  const derivErrorSourceRef = useRef<'server' | 'client' | null>(null);

  const applyDerivSnapshot = useCallback(
    (snapshot: DerivEngineSnapshot, clearClientError = false) => {
      setDerivAccount(snapshot.account);
      setDerivRunning(snapshot.running);
      derivRunningRef.current = snapshot.running;
      setDerivExecutionPhase(snapshot.executionPhase);
      setDerivPendingRecovery(snapshot.pendingRecovery);
      setDerivActiveProposal(snapshot.activeProposal);
      setDerivOpenContracts(snapshot.openContracts);
      setDerivSessionState(snapshot.sessionState);
      derivSessionStateRef.current = snapshot.sessionState;
      setDerivTrades(snapshot.trades);
      setDerivLogs(snapshot.logs);
      if (snapshot.lastError) {
        derivErrorSourceRef.current = 'server';
        setDerivActionError(snapshot.lastError);
      } else if (clearClientError || derivErrorSourceRef.current !== 'client') {
        derivErrorSourceRef.current = null;
        setDerivActionError(null);
      }
    },
    []
  );

  const refreshDerivStatus = useCallback(async () => {
    try {
      const snap = await fetchDerivEngineStatus();
      applyDerivSnapshot(snap, false);
    } catch {
      // Server status polling silently skips when offline
    }
  }, [applyDerivSnapshot]);

  const handleRefreshDerivAssets = useCallback(async () => {
    setDerivAssetsLoading(true);
    setDerivAssetsError(null);
    const res = await fetchDerivVolatilityAssets({
      appId: derivBotConfigRef.current.appId,
    });
    setDerivAssets(res.assets);
    setDerivAssetsFromApi(res.discoveredFromApi);
    setDerivAssetsError(res.error ?? null);
    setDerivAssetsLoading(false);
  }, []);

  const handleVerifyDerivContract = useCallback(
    async (overrideConfig?: DerivBotConfig): Promise<DerivContractCheckResult> => {
      const cfg = overrideConfig ?? derivBotConfigRef.current;
      setDerivContractCheck((prev) => ({
        symbol: cfg.symbol,
        tradeType: cfg.tradeType,
        verified: false,
        available: false,
        checking: true,
        source: prev?.source ?? 'UNVERIFIED',
        supportedGrowthRates: prev?.supportedGrowthRates ?? [],
        supportedOptionTypes: prev?.supportedOptionTypes ?? [],
        message: `Checking ${cfg.tradeType} availability for ${cfg.symbol} via Deriv API...`,
        checkedAt: Date.now(),
      }));
      const result = await verifyDerivContractAvailability({
        symbol: cfg.symbol,
        tradeType: cfg.tradeType,
        growthRate: cfg.tradeType === 'ACCUMULATORS' ? cfg.growthRate : undefined,
        appId: cfg.appId,
      });
      setDerivContractCheck(result);
      return result;
    },
    []
  );

  const handleChangeDerivConfig = useCallback(
    (
      updaterOrPatch:
        | ((prev: DerivBotConfig) => DerivBotConfig)
        | Partial<DerivBotConfig>
    ) => {
      setDerivBotConfig((prev) => {
        const rawNext: DerivBotConfig =
          typeof updaterOrPatch === 'function'
            ? updaterOrPatch(prev)
            : { ...prev, ...updaterOrPatch };
        // Keep Real trading strictly disabled while verifying Demo (VRTC)
        const next: DerivBotConfig = {
          ...rawNext,
          accountMode: 'DEMO',
          realConfirmed: false,
          apiToken: '',
        };
        derivBotConfigRef.current = next;
        void pushDerivConfigToServer(next)
          .then((snap) => applyDerivSnapshot(snap, false))
          .catch(() => undefined);
        return next;
      });
    },
    [applyDerivSnapshot]
  );

  const handleConnectDerivAccount = useCallback(
    async (params: {
      accountMode: DerivAccountMode;
      appId: string;
      token?: string;
      useStoredToken?: boolean;
      realConfirmed?: boolean;
    }) => {
      setDerivActionBusy(true);
      derivErrorSourceRef.current = null;
      setDerivActionError(null);
      try {
        const snap = await connectDerivAccount({
          ...params,
          accountMode: 'DEMO',
          realConfirmed: false,
        });
        applyDerivSnapshot(snap, true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to connect Deriv Demo account';
        derivErrorSourceRef.current = 'client';
        setDerivActionError(
          msg.startsWith('[') || msg.toLowerCase().startsWith('deriv')
            ? msg
            : `Connection failed: ${msg}`
        );
      } finally {
        setDerivActionBusy(false);
      }
    },
    [applyDerivSnapshot]
  );

  const handleChangeDerivTransportMode = useCallback(
    async (nextMode: DerivTransportMode) => {
      if (!derivLocalBackend) return;
      setDerivActionBusy(true);
      derivErrorSourceRef.current = null;
      setDerivActionError(null);
      try {
        try {
          await disconnectDerivAccount({
            clearToken: false,
            accountMode: derivBotConfigRef.current.accountMode,
          });
        } catch {
          // ignore if disconnected
        }
        const active = setLocalDerivTransportPreference(nextMode);
        setDerivTransportMode(active);
        const snap = await fetchDerivEngineStatus();
        applyDerivSnapshot(snap, true);
      } catch (err) {
        derivErrorSourceRef.current = 'client';
        setDerivActionError(err instanceof Error ? err.message : 'Unable to switch Deriv transport');
      } finally {
        setDerivActionBusy(false);
      }
    },
    [applyDerivSnapshot, derivLocalBackend]
  );

  const handleDisconnectDerivAccount = useCallback(
    async (clearToken = false) => {
      setDerivActionBusy(true);
      derivErrorSourceRef.current = null;
      setDerivActionError(null);
      try {
        const snap = await disconnectDerivAccount({
          clearToken,
          accountMode: derivBotConfigRef.current.accountMode,
        });
        applyDerivSnapshot(snap, true);
      } catch (err) {
        derivErrorSourceRef.current = 'client';
        setDerivActionError(err instanceof Error ? err.message : 'Disconnect failed');
      } finally {
        setDerivActionBusy(false);
      }
    },
    [applyDerivSnapshot]
  );

  const handleSyncDerivAccount = useCallback(async () => {
    setDerivActionBusy(true);
    derivErrorSourceRef.current = null;
    setDerivActionError(null);
    try {
      const snap = await syncDerivEngine();
      applyDerivSnapshot(snap, true);
    } catch (err) {
      derivErrorSourceRef.current = 'client';
      setDerivActionError(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setDerivActionBusy(false);
    }
  }, [applyDerivSnapshot]);

  const handlePreviewDerivProposal = useCallback(async () => {
    setDerivActionBusy(true);
    derivErrorSourceRef.current = null;
    setDerivActionError(null);
    try {
      const res = await requestDerivProposal(derivBotConfigRef.current);
      applyDerivSnapshot(res.snapshot, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Quote request failed';
      derivErrorSourceRef.current = 'client';
      setDerivActionError(msg.startsWith('Proposal rejected:') ? msg : `Proposal rejected: ${msg}`);
    } finally {
      setDerivActionBusy(false);
    }
  }, [applyDerivSnapshot]);

  const handleSellDerivContract = useCallback(
    async (contractId: number) => {
      setDerivActionBusy(true);
      derivErrorSourceRef.current = null;
      setDerivActionError(null);
      try {
        const res = await sellDerivContract(contractId);
        applyDerivSnapshot(res.snapshot, true);
      } catch (err) {
        derivErrorSourceRef.current = 'client';
        setDerivActionError(err instanceof Error ? err.message : 'Sell contract failed');
      } finally {
        setDerivActionBusy(false);
      }
    },
    [applyDerivSnapshot]
  );

  const handleStopDerivBot = useCallback(
    async (reason = 'Stopped by user') => {
      setDerivActionBusy(true);
      try {
        const snap = await stopDerivBotEngine(reason);
        applyDerivSnapshot(snap, false);
      } catch (err) {
        derivErrorSourceRef.current = 'client';
        setDerivActionError(err instanceof Error ? err.message : 'Unable to stop Deriv bot');
      } finally {
        setDerivActionBusy(false);
      }
    },
    [applyDerivSnapshot]
  );

  const handleResetDerivSession = useCallback(async () => {
    setDerivActionBusy(true);
    derivErrorSourceRef.current = null;
    setDerivActionError(null);
    try {
      const snap = await resetDerivBotEngine();
      applyDerivSnapshot(snap, true);
    } catch (err) {
      derivErrorSourceRef.current = 'client';
      setDerivActionError(err instanceof Error ? err.message : 'Unable to reset Deriv session');
    } finally {
      setDerivActionBusy(false);
    }
  }, [applyDerivSnapshot]);

  const handleRunDerivBot = useCallback(async () => {
    setDerivActionBusy(true);
    derivErrorSourceRef.current = null;
    setDerivActionError(null);
    try {
      const snap = await startDerivBotEngine(derivBotConfigRef.current);
      applyDerivSnapshot(snap, true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start Deriv Bot';
      derivErrorSourceRef.current = 'client';
      setDerivActionError(`Purchase / start failed: ${msg}`);
    } finally {
      setDerivActionBusy(false);
    }
  }, [applyDerivSnapshot]);

  // Subscribe to browser-direct Deriv engine or poll local Windows backend engine
  useEffect(() => {
    void refreshDerivStatus();
    if (derivTransportMode === 'BROWSER_DIRECT') {
      const unsubscribe = subscribeBrowserDerivSnapshot((snap) => {
        applyDerivSnapshot(snap, false);
      });
      return unsubscribe;
    }
    const intervalMs =
      derivRunning || derivOpenContracts.length > 0 || derivPendingRecovery
        ? 1000
        : derivAccount.authorized
        ? 3000
        : 5000;
    const timer = setInterval(() => {
      void refreshDerivStatus();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [
    applyDerivSnapshot,
    derivAccount.authorized,
    derivOpenContracts.length,
    derivPendingRecovery,
    derivRunning,
    derivTransportMode,
    refreshDerivStatus,
  ]);

  // Discover Deriv Volatility Indices on startup (isolated from MT5 bridge)
  useEffect(() => {
    void handleRefreshDerivAssets();
  }, [handleRefreshDerivAssets]);

  // Verify Deriv contract availability whenever asset, trade type, or growth rate changes
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const check = await verifyDerivContractAvailability({
        symbol: derivBotConfig.symbol,
        tradeType: derivBotConfig.tradeType,
        growthRate:
          derivBotConfig.tradeType === 'ACCUMULATORS' ? derivBotConfig.growthRate : undefined,
        appId: derivBotConfig.appId,
      });
      if (!cancelled) {
        setDerivContractCheck(check);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    derivBotConfig.symbol,
    derivBotConfig.tradeType,
    derivBotConfig.growthRate,
    derivBotConfig.appId,
  ]);

  // Subscribe to public Deriv WebSocket tick feed strictly for spot display and live Chart sparkline
  useEffect(() => {
    let active = true;
    setDerivTickHistory([]);
    setDerivLiveTick(null);

    void fetchDerivTickHistory(derivBotConfig.symbol, 60, {
      appId: derivBotConfig.appId,
    })
      .then((hist) => {
        if (!active || hist.length === 0) return;
        setDerivTickHistory(hist);
        setDerivLiveTick(hist[hist.length - 1]);
      })
      .catch(() => {
        // Live stream below still provides ticks when available
      });

    const unsubscribe = subscribeDerivTicks({
      symbol: derivBotConfig.symbol,
      appId: derivBotConfig.appId,
      onTick: (tick) => {
        if (!active) return;
        setDerivLiveTick(tick);
        setDerivTickHistory((prev) => [...prev.slice(-119), tick]);
      },
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [derivBotConfig.symbol, derivBotConfig.appId]);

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
    [appendLog, getKnownBotTicketSets]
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
          const restoredDeriv: DerivBotConfig = restored.derivBotConfig
            ? {
                ...DEFAULT_DERIV_BOT_CONFIG,
                ...restored.derivBotConfig,
                // Safety invariant: always boot Deriv Bot Builder in DEMO mode by default
                accountMode: 'DEMO',
                realConfirmed: false,
                apiToken: '',
              }
            : { ...DEFAULT_DERIV_BOT_CONFIG };

          selectedSymbolRef.current = restored.selectedSymbol;
          mt5TerminalPathRef.current = restoredTerminalPath;
          settingsRef.current = restored.settings;
          pivotEngulfingRef.current = restoredPivot;
          trendPullbackRef.current = restoredTrendPullback;
          derivBotConfigRef.current = restoredDeriv;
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
            derivBotConfig: restoredDeriv,
          });
          lastSavedSnapshotRef.current = restoredSnapshotKey;
          latestPayloadRef.current = {
            ...restored,
            mt5TerminalPath: restoredTerminalPath,
            pivotEngulfing: restoredPivot,
            trendPullback: restoredTrendPullback,
            derivBotConfig: restoredDeriv,
          };
          pendingUnsavedRef.current = false;

          setMt5TerminalPath(restoredTerminalPath);
          setSettings(restored.settings);
          setPivotEngulfing(restoredPivot);
          setTrendPullback(restoredTrendPullback);
          setDerivBotConfig(restoredDeriv);
          void pushDerivConfigToServer(restoredDeriv).catch(() => undefined);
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
            derivBotConfig: DEFAULT_DERIV_BOT_CONFIG,
          });
        }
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
      if (source === 'AUTO' && emergencyStoppedRef.current) {
        return;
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

  const handleAutoTradeOn = () => {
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

  const pivotValidation = useMemo(
    () => validatePivotEngulfingConfig(pivotEngulfing),
    [pivotEngulfing]
  );

  const trendPullbackValidation = useMemo(
    () => validateTrendPullbackConfig(trendPullback),
    [trendPullback]
  );

  const derivValidation = useMemo(
    () => validateDerivBotConfig(derivBotConfig),
    [derivBotConfig]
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
      derivBotConfig,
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
      derivBotConfig,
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

      if (payload.derivBotConfig) {
        const derivCheck = validateDerivBotConfig({
          ...payload.derivBotConfig,
          accountMode: 'DEMO',
          realConfirmed: false,
        });
        if (!derivCheck.valid) {
          const firstErr =
            Object.values(derivCheck.errors)[0] ||
            'Fix invalid Deriv Bot Builder parameters before saving';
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
      !derivValidation.valid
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
    derivValidation.valid,
    performSaveSettings,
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
        validatePivotEngulfingConfig(
          latestPayloadRef.current.pivotEngulfing ?? DEFAULT_PIVOT_ENGULFING_CONFIG
        ).valid &&
        validateTrendPullbackConfig(
          latestPayloadRef.current.trendPullback ?? DEFAULT_TREND_PULLBACK_CONFIG
        ).valid &&
        validateDerivBotConfig({
          ...(latestPayloadRef.current.derivBotConfig ?? DEFAULT_DERIV_BOT_CONFIG),
          accountMode: 'DEMO',
          realConfirmed: false,
        }).valid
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

      const nextTrades: OpenTrade[] = openTradesRef.current.map((t) => {
        const m = updated.find((x) => x.symbol === t.symbol);
        if (!m) return t;
        const nextProfit = calcSimTradeProfit(t, m);
        return {
          ...t,
          currentPrice: t.type === 'BUY' ? m.bid : m.ask,
          profit: nextProfit,
          netProfit: Number((nextProfit + (t.swap ?? 0) + (t.commission ?? 0)).toFixed(2)),
        };
      });
      setOpenTrades(nextTrades);

      if (
        autoTrade &&
        !emergencyStopped &&
        scannerEnabled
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

  const activeCanonBase =
    resolveApprovedInstrumentBase(activeMarket.symbol) ?? 'XAUUSD';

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

        {/* Body Area: Left Sidebar + Content */}
        <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
          <Sidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            onOpenMobileApp={() => setMobileModalOpen(true)}
            openTradeCount={openTrades.length}
            derivRunning={derivRunning}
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

            {activeTab === 'home' && (
              <HomeView
                mt5Connected={isLiveConnected}
                mt5AccountLabel={`${displayedAccount.company} · ${displayedAccount.login} (${displayedAccount.tradeMode})`}
                mt5Balance={displayedAccount.balance}
                mt5Equity={displayedAccount.equity}
                mt5Currency={displayedAccount.currency}
                mt5OpenCount={openTrades.length}
                mt5BotRunning={autoTrade}
                derivConfig={derivBotConfig}
                derivAccount={derivAccount}
                derivOpenCount={derivOpenContracts.length}
                derivRunning={derivRunning}
                derivSession={derivSessionState}
                onNavigate={setActiveTab}
              />
            )}

            {activeTab === 'bot-builder' && (
              <DerivBotBuilderView
                config={derivBotConfig}
                account={derivAccount}
                executionPhase={derivExecutionPhase}
                pendingRecovery={derivPendingRecovery}
                activeProposal={derivActiveProposal}
                openContracts={derivOpenContracts}
                assets={derivAssets}
                assetsLoading={derivAssetsLoading}
                assetsFromApi={derivAssetsFromApi}
                assetsError={derivAssetsError}
                contractCheck={derivContractCheck}
                liveTick={derivLiveTick}
                isRunning={derivRunning}
                sessionState={derivSessionState}
                trades={derivTrades}
                logs={derivLogs}
                actionError={derivActionError}
                actionBusy={derivActionBusy}
                onChangeConfig={handleChangeDerivConfig}
                onConnectAccount={handleConnectDerivAccount}
                onDisconnectAccount={handleDisconnectDerivAccount}
                onSyncAccount={handleSyncDerivAccount}
                onPreviewProposal={handlePreviewDerivProposal}
                onSellContract={handleSellDerivContract}
                onRefreshAssets={() => void handleRefreshDerivAssets()}
                onReverifyContract={() => void handleVerifyDerivContract()}
                onRun={() => void handleRunDerivBot()}
                onStop={() => void handleStopDerivBot('Stopped by user')}
                onResetSession={() => void handleResetDerivSession()}
                onOpenChart={() => {
                  setChartFeedMode('DERIV');
                  setActiveTab('chart');
                }}
                transportMode={derivTransportMode}
                isLocalBackend={derivLocalBackend}
                onChangeTransportMode={handleChangeDerivTransportMode}
              />
            )}

            {activeTab === 'chart' && (
              <div className="flex flex-col gap-3.5 min-w-0">
                <div className="rounded-xl bg-[#101722] border border-[#223047] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <ChartIcon className="w-4 h-4 text-sky-400" />
                    <span className="text-sm font-bold text-white">Live Market Chart</span>
                    <span className="text-xs text-slate-400">
                      ({chartFeedMode === 'MT5' ? `${activeMarket.symbol} · ${effectiveChartTimeframe}` : `Deriv ${derivBotConfig.symbol}`})
                    </span>
                  </div>
                  <div className="inline-flex rounded-lg bg-[#0a1019] border border-[#243247] p-1">
                    <button
                      type="button"
                      onClick={() => setChartFeedMode('MT5')}
                      className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                        chartFeedMode === 'MT5'
                          ? 'bg-sky-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      MT5 Chart
                    </button>
                    <button
                      type="button"
                      onClick={() => setChartFeedMode('DERIV')}
                      className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                        chartFeedMode === 'DERIV'
                          ? 'bg-[#ff444f] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      Deriv Volatility Feed
                    </button>
                  </div>
                </div>

                {chartFeedMode === 'MT5' ? (
                  <div className="min-h-[420px] sm:min-h-[520px]">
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
                ) : (
                  <div className="rounded-xl bg-[#101722] border border-[#223047] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-xs text-slate-400">Deriv Volatility Index Stream</div>
                        <div className="text-lg font-bold text-white flex items-center gap-2">
                          <span>{derivAssets.find((a) => a.symbol === derivBotConfig.symbol)?.displayName || derivBotConfig.symbol}</span>
                          <span className="text-xs font-mono-num text-slate-400">({derivBotConfig.symbol})</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-slate-400">Latest Spot</div>
                        <div className="text-xl font-bold font-mono-num text-emerald-400">
                          {derivLiveTick ? derivLiveTick.quote.toFixed(4) : 'Connecting...'}
                        </div>
                      </div>
                    </div>

                    {derivTickHistory.length > 1 ? (
                      (() => {
                        const quotes = derivTickHistory.map((p) => p.quote);
                        const minQ = Math.min(...quotes);
                        const maxQ = Math.max(...quotes);
                        const span = Math.max(1e-6, maxQ - minQ);
                        const pts = derivTickHistory
                          .map((p, i) => {
                            const x = (i / Math.max(1, derivTickHistory.length - 1)) * 780;
                            const y = 210 - ((p.quote - minQ) / span) * 180;
                            return `${x.toFixed(1)},${y.toFixed(1)}`;
                          })
                          .join(' ');
                        return (
                          <div className="rounded-lg bg-[#090e17] border border-[#1d283b] p-3">
                            <svg viewBox="0 0 780 230" className="w-full h-56 overflow-visible">
                              <polyline
                                fill="none"
                                stroke="#ff444f"
                                strokeWidth="2.5"
                                strokeLinejoin="round"
                                strokeLinecap="round"
                                points={pts}
                              />
                            </svg>
                            <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-400 pt-1 border-t border-[#162032]">
                              <span>Low: {minQ.toFixed(4)}</span>
                              <span>{derivTickHistory.length} ticks buffered</span>
                              <span>High: {maxQ.toFixed(4)}</span>
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <div className="py-12 text-center text-xs text-slate-400 bg-[#090e17] rounded-lg border border-[#1d283b]">
                        Waiting for Deriv WebSocket tick data on {derivBotConfig.symbol}...
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'menu' && (
              <MenuView
                mt5OpenCount={openTrades.length}
                mt5HistoryCount={closedTrades.length}
                mt5LogsCount={logs.length}
                selectedStrategyName={settings.strategy}
                onNavigate={setActiveTab}
                onOpenMobileModal={() => setMobileModalOpen(true)}
                onOpenBrokerModal={() => {
                  setBridgeModalOpen(true);
                  void refreshDetectedTerminals();
                }}
              />
            )}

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
                    onClick={() => setActiveTab('open-trades')}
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

                {/* Live Strategy Diagnostics (when Trend-Pullback Confluence selected) */}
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
                        onClick={() => setActiveTab('open-trades')}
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

            {activeTab === 'open-trades' && (
              <OpenTradesView
                dataSourceMode={dataSourceMode}
                openTrades={openTrades}
                closedTrades={closedTrades}
                markets={markets}
                selectedSymbol={activeMarket.symbol}
                accountCurrency={displayedAccount.currency}
                marginMode={displayedAccount.marginMode}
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
                  setManualLots(0.1);
                  setSelectedSymbol('XAUUSDm');
                  setScannerEnabled(true);
                  setAccountMode('DEMO');
                  setRealConfirmed(false);
                  setMarkets((prev) => prev.map((m) => ({ ...m, enabled: true })));
                  appendLog('Settings reset to defaults', 'info', 'info');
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

      {/* Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        openTradeCount={openTrades.length}
        derivRunning={derivRunning}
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
