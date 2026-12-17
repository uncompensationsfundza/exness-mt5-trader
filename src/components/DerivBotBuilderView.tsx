import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  Lock,
  Minus,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  TrendingUp,
  Unplug,
  Wallet,
} from 'lucide-react';
import {
  DerivAccountInfo,
  DerivAccountMode,
  DerivBotConfig,
  DerivContractCheckResult,
  DerivDurationUnit,
  DerivErrorCategory,
  DerivExecutionPhase,
  DerivGrowthRate,
  DerivLogEntry,
  DerivOpenContract,
  DerivOptionContractType,
  DerivOptionDirectionMode,
  DerivProposalQuote,
  DerivSessionState,
  DerivStrategyId,
  DerivTickPoint,
  DerivTradeEntry,
  DerivTradeType,
  DerivTransportMode,
  DerivVolatilityAsset,
} from '../types/deriv';
import {
  DERIV_GROWTH_RATES,
  SEQUENCE_1_3_2_6,
  getDefaultDirectionForOptionType,
  getDerivStrategyTemplate,
  getStrategiesForTradeType,
  isFieldRelevantForStrategy,
  mapStrategyAcrossTradeType,
  normalizeOptionDirectionMode,
  resolveOptionContractSelection,
  roundUsd,
  validateDerivBotConfig,
} from '../services/derivStrategies';
import { canStartDerivExecution } from '../services/derivApiClient';
import { classifyDerivError } from '../services/derivEngineCore';

interface DerivBotBuilderViewProps {
  config: DerivBotConfig;
  account: DerivAccountInfo;
  executionPhase: DerivExecutionPhase;
  pendingRecovery: boolean;
  activeProposal: DerivProposalQuote | null;
  openContracts: DerivOpenContract[];
  assets: DerivVolatilityAsset[];
  assetsLoading: boolean;
  assetsFromApi: boolean;
  assetsError: string | null;
  contractCheck: DerivContractCheckResult | null;
  liveTick: DerivTickPoint | null;
  isRunning: boolean;
  sessionState: DerivSessionState;
  trades: DerivTradeEntry[];
  logs: DerivLogEntry[];
  actionError: string | null;
  actionBusy: boolean;
  onChangeConfig: (updater: (prev: DerivBotConfig) => DerivBotConfig) => void;
  onConnectAccount: (params: {
    accountMode: DerivAccountMode;
    appId: string;
    token?: string;
    useStoredToken?: boolean;
    realConfirmed?: boolean;
  }) => Promise<void>;
  onDisconnectAccount: (clearToken?: boolean) => Promise<void>;
  onSyncAccount: () => Promise<void>;
  onPreviewProposal: () => Promise<void>;
  onSellContract: (contractId: number) => Promise<void>;
  onRefreshAssets: () => void;
  onReverifyContract: () => void;
  onRun: () => void;
  onStop: () => void;
  onResetSession: () => void;
  onOpenChart?: () => void;
  transportMode?: DerivTransportMode;
  isLocalBackend?: boolean;
  onChangeTransportMode?: (mode: DerivTransportMode) => Promise<void> | void;
}

interface NumberStepperCardProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  helperText?: string;
  error?: string;
  disabled?: boolean;
  onChange: (next: number) => void;
}

const NumberStepperCard: React.FC<NumberStepperCardProps> = ({
  id,
  label,
  value,
  min,
  max,
  step,
  prefix,
  suffix,
  decimals = 2,
  helperText,
  error,
  disabled = false,
  onChange,
}) => {
  const [draft, setDraft] = useState<string>(String(value));

  useEffect(() => {
    setDraft(decimals === 0 ? String(Math.round(value)) : String(Number(value.toFixed(decimals))));
  }, [value, decimals]);

  const commit = (rawValue: number) => {
    if (!Number.isFinite(rawValue)) return;
    const clamped = Math.min(max, Math.max(min, rawValue));
    const rounded = decimals === 0 ? Math.round(clamped) : Number(clamped.toFixed(decimals));
    onChange(rounded);
  };

  return (
    <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
          {label}
        </label>
        {suffix && (
          <span className="text-[11px] font-medium text-slate-400 font-mono-num">{suffix}</span>
        )}
      </div>

      <div className="flex items-stretch gap-2">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          disabled={disabled || value <= min}
          onClick={() => commit(value - step)}
          className="w-11 h-11 shrink-0 rounded-lg bg-[#192436] hover:bg-[#22314a] active:bg-[#293c5a] disabled:opacity-40 disabled:cursor-not-allowed border border-[#2c3c56] text-slate-100 flex items-center justify-center transition-colors cursor-pointer"
        >
          <Minus className="w-4 h-4" />
        </button>

        <div className="relative flex-1 flex items-center rounded-lg bg-[#0b1018] border border-[#2c3c56] focus-within:border-[#ff444f] transition-colors px-3">
          {prefix && (
            <span className="text-sm font-semibold text-slate-400 font-mono-num mr-1.5 select-none">
              {prefix}
            </span>
          )}
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            value={draft}
            onChange={(e) => {
              const nextStr = e.target.value;
              setDraft(nextStr);
              const parsed = Number(nextStr);
              if (nextStr.trim() !== '' && Number.isFinite(parsed)) {
                commit(parsed);
              }
            }}
            onBlur={() => {
              const parsed = Number(draft);
              if (!Number.isFinite(parsed)) {
                setDraft(String(value));
              } else {
                commit(parsed);
              }
            }}
            className="w-full h-11 bg-transparent text-center text-base font-semibold text-white font-mono-num focus:outline-none"
          />
        </div>

        <button
          type="button"
          aria-label={`Increase ${label}`}
          disabled={disabled || value >= max}
          onClick={() => commit(value + step)}
          className="w-11 h-11 shrink-0 rounded-lg bg-[#192436] hover:bg-[#22314a] active:bg-[#293c5a] disabled:opacity-40 disabled:cursor-not-allowed border border-[#2c3c56] text-slate-100 flex items-center justify-center transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {error ? (
        <p className="text-[11px] text-rose-400">{error}</p>
      ) : helperText ? (
        <p className="text-[11px] text-slate-400 leading-relaxed">{helperText}</p>
      ) : null}
    </div>
  );
};

export const DerivBotBuilderView: React.FC<DerivBotBuilderViewProps> = ({
  config,
  account,
  executionPhase,
  pendingRecovery,
  activeProposal,
  openContracts,
  assets,
  assetsLoading,
  assetsFromApi,
  assetsError,
  contractCheck,
  liveTick,
  isRunning,
  sessionState,
  trades,
  logs,
  actionError,
  actionBusy,
  onChangeConfig,
  onConnectAccount,
  onDisconnectAccount,
  onSyncAccount,
  onPreviewProposal,
  onSellContract,
  onRefreshAssets,
  onReverifyContract,
  onRun,
  onStop,
  onResetSession,
  onOpenChart,
  transportMode,
  isLocalBackend = false,
  onChangeTransportMode,
}) => {
  const effectiveTransportMode: DerivTransportMode =
    transportMode ?? account.transportMode ?? 'BROWSER_DIRECT';
  const [builderStep, setBuilderStep] = useState<1 | 2>(2);
  const [assetDropdownOpen, setAssetDropdownOpen] = useState(false);
  const [assetQuery, setAssetQuery] = useState('');
  const [showRealConfirmModal, setShowRealConfirmModal] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [sellingId, setSellingId] = useState<number | null>(null);
  const assetDropdownRef = useRef<HTMLDivElement | null>(null);

  const strategiesForTradeType = useMemo(
    () => getStrategiesForTradeType(config.tradeType),
    [config.tradeType]
  );

  const selectedTemplate = useMemo(
    () => getDerivStrategyTemplate(config.strategyId),
    [config.strategyId]
  );

  const selectedAsset = useMemo(
    () => assets.find((a) => a.symbol === config.symbol) ?? assets[0],
    [assets, config.symbol]
  );

  const filteredAssets = useMemo(() => {
    const q = assetQuery.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter(
      (item) =>
        item.displayName.toLowerCase().includes(q) ||
        item.symbol.toLowerCase().includes(q) ||
        item.submarketDisplayName.toLowerCase().includes(q)
    );
  }, [assets, assetQuery]);

  const requiredContractType = useMemo(() => {
    if (config.tradeType === 'ACCUMULATORS') return 'ACCU';
    return resolveOptionContractSelection({
      optionContractType: config.optionContractType,
      optionDirectionMode: config.optionDirectionMode,
      optionDigitBarrier: config.optionDigitBarrier,
      tradeCount: sessionState.totalTrades,
      supportedOptionTypes: contractCheck?.supportedOptionTypes,
    }).contractType;
  }, [
    config.tradeType,
    config.optionContractType,
    config.optionDirectionMode,
    config.optionDigitBarrier,
    sessionState.totalTrades,
    contractCheck?.supportedOptionTypes,
  ]);

  const configValidation = useMemo(() => validateDerivBotConfig(config), [config]);
  const executionGate = useMemo(
    () =>
      canStartDerivExecution({
        accountMode: config.accountMode,
        realConfirmed: config.realConfirmed,
        contractCheck,
        accountAuthorized: account.authorized,
        connectedMode: account.accountMode,
        connectedIsVirtual: account.isVirtual,
        balance: account.balance,
        stake: sessionState.currentStake,
        pendingRecovery,
        requiredContractType,
      }),
    [
      config.accountMode,
      config.realConfirmed,
      contractCheck,
      account.authorized,
      account.accountMode,
      account.isVirtual,
      account.balance,
      sessionState.currentStake,
      pendingRecovery,
      requiredContractType,
    ]
  );

  useEffect(() => {
    if (!assetDropdownOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        assetDropdownRef.current &&
        !assetDropdownRef.current.contains(event.target as Node)
      ) {
        setAssetDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [assetDropdownOpen]);

  const handleSelectTradeType = (tradeType: DerivTradeType) => {
    onChangeConfig((prev) => ({
      ...prev,
      tradeType,
      strategyId: mapStrategyAcrossTradeType(prev.strategyId, tradeType),
    }));
  };

  const handleSelectStrategy = (strategyId: DerivStrategyId) => {
    const nextTemplate = getDerivStrategyTemplate(strategyId);
    onChangeConfig((prev) => ({
      ...prev,
      tradeType: nextTemplate.tradeType,
      strategyId,
    }));
  };

  const handleConnectSubmit = async (useStored = false) => {
    setConnecting(true);
    try {
      await onConnectAccount({
        accountMode: config.accountMode,
        appId: config.appId || '1089',
        token: useStored ? undefined : tokenInput.trim(),
        useStoredToken: useStored,
        realConfirmed: config.accountMode === 'REAL' ? config.realConfirmed : false,
      });
      setTokenInput('');
    } finally {
      setConnecting(false);
    }
  };

  const hasSavedTokenForMode =
    config.accountMode === 'DEMO' ? account.hasDemoToken : account.hasRealToken;
  const maskedTokenForMode =
    config.accountMode === 'DEMO' ? account.maskedDemoToken : account.maskedRealToken;

  const showGrowthRate = isFieldRelevantForStrategy(config.strategyId, 'growthRate');
  const showSize = isFieldRelevantForStrategy(config.strategyId, 'size');
  const showSellCondition = isFieldRelevantForStrategy(config.strategyId, 'sellCondition');
  const showTakeProfit = isFieldRelevantForStrategy(config.strategyId, 'takeProfit');
  const showOptionContractType = isFieldRelevantForStrategy(
    config.strategyId,
    'optionContractType'
  );
  const showDuration = isFieldRelevantForStrategy(config.strategyId, 'duration');

  const activeDirectionMode = normalizeOptionDirectionMode(
    config.optionContractType,
    config.optionDirectionMode
  );
  const canRun = !isRunning && !actionBusy && configValidation.valid && executionGate.allowed;

  return (
    <div className="space-y-5">
      {/* Header Strip */}
      <div className="rounded-xl bg-[#101722] border border-[#223047] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#ff444f]/15 border border-[#ff444f]/30 flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-[#ff444f]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base sm:text-lg font-bold text-white tracking-tight">
                {builderStep === 2
                  ? 'Step 2/2: Choose your strategy'
                  : 'Step 1/2: Select trade type & mode'}
              </h2>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#182233] border border-[#2a3b55] text-slate-300">
                Deriv Live API Execution
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Official Deriv WebSocket execution (proposal · buy · proposal_open_contract · sell) · MT5 terminal untouched
            </p>
          </div>
        </div>

        {/* Demo / Real Account Mode (Demo strictly default) */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg bg-[#0b1018] border border-[#26344a] p-1">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => {
                onChangeConfig((prev) => ({
                  ...prev,
                  accountMode: 'DEMO',
                  realConfirmed: false,
                }));
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                config.accountMode === 'DEMO'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Demo (Default)
            </button>
            <button
              type="button"
              disabled={true}
              title="Real trading is disabled while verifying Demo (VRTC) integration"
              className="px-3 py-1.5 rounded-md text-xs font-semibold text-slate-500 cursor-not-allowed opacity-60 inline-flex items-center gap-1"
            >
              <Lock className="w-3 h-3" />
              <span>Real (Disabled)</span>
            </button>
          </div>

          {onOpenChart && (
            <button
              type="button"
              onClick={onOpenChart}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#162030] hover:bg-[#1e2c42] border border-[#2a3b55] text-xs font-medium text-slate-200 transition-colors cursor-pointer"
            >
              <TrendingUp className="w-3.5 h-3.5 text-[#ff444f]" />
              <span>Live Volatility Chart</span>
            </button>
          )}
        </div>
      </div>

      {/* Real-Money Warning Banner when REAL is enabled */}
      {config.accountMode === 'REAL' && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-500/60 px-4 py-3 flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="text-xs text-rose-100 space-y-0.5">
            <div className="font-bold uppercase tracking-wide text-rose-300">
              Real-Money Deriv Trading Mode Active
            </div>
            <p className="text-rose-200/90">
              Contracts submitted in Real mode execute live purchases against your funded Deriv account
              {account.authorized && !account.isVirtual ? ` (${account.loginid})` : ''}. Real losses cannot be reversed.
            </p>
          </div>
        </div>
      )}

      {/* Authenticated Deriv Account Connection Bar (DPAPI/AES Encrypted Server Vault) */}
      <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                account.authorized
                  ? account.isVirtual
                    ? 'bg-emerald-500/15 border-emerald-500/40'
                    : 'bg-rose-500/15 border-rose-500/40'
                  : 'bg-[#0b1018] border-[#26344a]'
              }`}
            >
              <Wallet
                className={`w-4 h-4 ${
                  account.authorized
                    ? account.isVirtual
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                    : 'text-slate-400'
                }`}
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wide text-white">
                  Deriv Account Connection
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                    account.connectionStatus === 'AUTHENTICATED' || account.authorized
                      ? 'bg-emerald-950/70 border-emerald-500/40 text-emerald-300'
                      : account.connectionStatus === 'CONNECTED'
                      ? 'bg-sky-950/70 border-sky-500/40 text-sky-300'
                      : account.connectionStatus === 'CONNECTING' ||
                        account.connectionStatus === 'AUTHENTICATING' ||
                        account.connectionStatus === 'RECONNECTING'
                      ? 'bg-amber-950/70 border-amber-500/40 text-amber-300'
                      : account.connectionStatus === 'ERROR'
                      ? 'bg-rose-950/70 border-rose-500/40 text-rose-300'
                      : 'bg-[#0b1018] border-[#26344a] text-slate-400'
                  }`}
                >
                  {account.authorized
                    ? `${account.connectionStatus} · ${account.isVirtual ? 'DEMO' : 'REAL'} · ${account.loginid}`
                    : account.connectionStatus}
                </span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                    effectiveTransportMode === 'LOCAL_BACKEND'
                      ? 'bg-indigo-950/60 border-indigo-500/40 text-indigo-200'
                      : 'bg-sky-950/60 border-sky-500/40 text-sky-200'
                  }`}
                >
                  {effectiveTransportMode === 'LOCAL_BACKEND'
                    ? 'Local Windows Backend (DPAPI Vault)'
                    : 'Direct Browser WS (Your PC IP · No Cloud Proxy)'}
                </span>
                {isLocalBackend && onChangeTransportMode && (
                  <button
                    type="button"
                    disabled={isRunning || connecting || actionBusy}
                    onClick={() =>
                      void onChangeTransportMode(
                        effectiveTransportMode === 'LOCAL_BACKEND'
                          ? 'BROWSER_DIRECT'
                          : 'LOCAL_BACKEND'
                      )
                    }
                    className="text-[10px] font-semibold px-2 py-0.5 rounded border border-[#2c3c56] bg-[#162030] hover:bg-[#1e2c42] text-slate-300 cursor-pointer disabled:opacity-40"
                    title="Switch between the local Windows backend engine and direct browser WebSocket mode"
                  >
                    {effectiveTransportMode === 'LOCAL_BACKEND'
                      ? 'Switch to Direct Browser WS'
                      : 'Switch to Local Backend'}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {account.authorized
                  ? effectiveTransportMode === 'BROWSER_DIRECT'
                    ? `Direct browser WebSocket active from your PC · Token held in memory only for this session (${
                        hasSavedTokenForMode ? maskedTokenForMode : 'RAM'
                      }; never saved in localStorage, settings, or cloud proxy)`
                    : `Authenticated WebSocket session active via local Windows backend · Tokens stored encrypted on your PC (${
                        hasSavedTokenForMode ? maskedTokenForMode : 'vault'
                      })`
                  : account.connectionStatus === 'CONNECTING'
                  ? `Opening direct ${
                      effectiveTransportMode === 'BROWSER_DIRECT' ? 'browser' : 'local backend'
                    } WebSocket transport to Deriv (App ID ${account.appId || config.appId || '1089'})...`
                  : account.connectionStatus === 'CONNECTED'
                  ? 'WebSocket transport open; preparing Deriv authorization...'
                  : account.connectionStatus === 'AUTHENTICATING'
                  ? `Authenticating Deriv ${config.accountMode} API token & verifying Read/Trade scopes...`
                  : account.connectionStatus === 'RECONNECTING'
                  ? 'Connection interrupted; re-establishing Deriv WebSocket with backoff...'
                  : account.connectionStatus === 'ERROR'
                  ? 'Deriv connection reported an error. Review diagnostic category & details below before retrying.'
                  : effectiveTransportMode === 'BROWSER_DIRECT'
                  ? `Connects directly from your browser to Deriv WebSockets (bypasses AI Studio cloud proxy). Your ${
                      config.accountMode === 'DEMO' ? 'Demo (VRTC)' : 'Real'
                    } token stays in RAM only for this tab; use the Windows desktop app for encrypted DPAPI token storage.`
                  : `Connect a Deriv ${
                      config.accountMode === 'DEMO' ? 'Demo (VRTC)' : 'Real'
                    } API token with Read & Trade scopes (encrypted via Windows DPAPI).`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-lg bg-[#0b1018] border border-[#243247] px-3.5 py-2 text-right">
              <div className="text-[10px] uppercase tracking-wide text-slate-400">
                Actual Account Balance
              </div>
              <div className="text-sm font-bold font-mono-num text-white">
                {account.authorized && account.balance !== null
                  ? `${account.currency} ${account.balance.toFixed(2)}`
                  : 'Not connected'}
              </div>
            </div>

            {account.authorized && (
              <>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void onSyncAccount()}
                  className="inline-flex items-center gap-1.5 px-3 h-10 rounded-lg bg-[#182336] hover:bg-[#22314a] border border-[#2c3c56] text-xs font-semibold text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${actionBusy ? 'animate-spin' : ''}`} />
                  <span>Sync Balance &amp; History</span>
                </button>
                <button
                  type="button"
                  disabled={isRunning || actionBusy}
                  onClick={() => void onDisconnectAccount(false)}
                  className="inline-flex items-center gap-1.5 px-3 h-10 rounded-lg bg-[#182336] hover:bg-[#22314a] border border-[#2c3c56] text-xs font-semibold text-slate-300 cursor-pointer disabled:opacity-50"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Disconnect</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Token Connect Form (encrypted on server, cleared from memory input after connect) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t border-[#1e2b3e]">
          <div className="md:col-span-2">
            <label htmlFor="deriv-app-id-bar" className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
              App ID
            </label>
            <input
              id="deriv-app-id-bar"
              type="text"
              disabled={isRunning || connecting}
              value={config.appId}
              onChange={(e) => onChangeConfig((prev) => ({ ...prev, appId: e.target.value }))}
              placeholder="1089"
              className="w-full h-10 rounded-lg bg-[#0b1018] border border-[#2a3950] px-3 text-xs text-white font-mono-num focus:outline-none focus:border-[#ff444f]"
            />
          </div>
          <div className="md:col-span-6">
            <label htmlFor="deriv-token-input-bar" className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
              Deriv {config.accountMode} API Token (Read + Trade scopes)
            </label>
            <div className="relative flex items-center">
              <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                id="deriv-token-input-bar"
                type="password"
                autoComplete="off"
                disabled={isRunning || connecting}
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder={
                  hasSavedTokenForMode
                    ? `Encrypted ${config.accountMode} token saved (${maskedTokenForMode}) — paste new token to replace`
                    : `Paste Deriv ${config.accountMode === 'DEMO' ? 'VRTC Demo' : 'Real'} API token`
                }
                className="w-full h-10 rounded-lg bg-[#0b1018] border border-[#2a3950] pl-8 pr-3 text-xs text-white font-mono-num placeholder:text-slate-500 focus:outline-none focus:border-[#ff444f]"
              />
            </div>
          </div>
          <div className="md:col-span-4 flex items-end gap-2">
            <button
              type="button"
              disabled={
                isRunning ||
                connecting ||
                (!tokenInput.trim() && !hasSavedTokenForMode) ||
                (config.accountMode === 'REAL' && !config.realConfirmed)
              }
              onClick={() => void handleConnectSubmit(!tokenInput.trim() && hasSavedTokenForMode)}
              className="flex-1 h-10 rounded-lg bg-[#ff444f] hover:bg-[#e63944] disabled:bg-slate-700 disabled:text-slate-400 text-xs font-semibold text-white transition-colors cursor-pointer disabled:cursor-not-allowed px-3"
            >
              {connecting
                ? 'Connecting...'
                : !tokenInput.trim() && hasSavedTokenForMode
                ? `Connect Saved ${config.accountMode}`
                : `Authorize ${config.accountMode}`}
            </button>
            {hasSavedTokenForMode && (
              <button
                type="button"
                title={`Clear saved ${config.accountMode} token`}
                disabled={isRunning || connecting}
                onClick={() => void onDisconnectAccount(true)}
                className="h-10 px-3 rounded-lg bg-[#192436] hover:bg-rose-950/60 border border-[#2c3c56] hover:border-rose-500/50 text-slate-300 hover:text-rose-200 flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {(actionError || account.lastError) &&
          (() => {
            const errorText = actionError || account.lastError || '';
            const category: DerivErrorCategory =
              account.lastErrorCategory ?? classifyDerivError(errorText) ?? 'UNKNOWN';
            const categoryLabel =
              category === 'AUTH'
                ? 'Authentication'
                : category === 'WEBSOCKET'
                ? 'WebSocket Connectivity'
                : category === 'GATEWAY'
                ? 'Deriv Gateway'
                : 'Connection Diagnostic';
            return (
              <div className="rounded-lg bg-rose-950/50 border border-rose-500/40 px-3 py-2.5 text-xs text-rose-200 flex flex-wrap items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded bg-rose-900/70 border border-rose-400/40 text-rose-100 shrink-0">
                  {categoryLabel}
                </span>
                <span className="flex-1 leading-relaxed">{errorText}</span>
              </div>
            );
          })()}
      </div>

      {/* Step 1/2 View (Accessed via Back button) */}
      {builderStep === 1 ? (
        <div className="rounded-xl bg-[#101722] border border-[#223047] p-6 space-y-6">
          <div>
            <h3 className="text-sm font-semibold text-white">Choose a Deriv Trade Type</h3>
            <p className="text-xs text-slate-400 mt-1">
              Select whether your automated bot compounds tick-by-tick within a range (Accumulators) or executes directional/digit contracts (Options).
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => handleSelectTradeType('ACCUMULATORS')}
              className={`text-left rounded-xl p-5 border transition-colors cursor-pointer ${
                config.tradeType === 'ACCUMULATORS'
                  ? 'bg-[#192334] border-[#ff444f]'
                  : 'bg-[#0b1018] border-[#233146] hover:border-[#364b6b]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-white">Accumulators</span>
                <span className="text-[11px] font-mono-num text-slate-300">6 strategies</span>
              </div>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                Real ACCU contracts with 1%–5% growth rate and server-side Take Profit limit order.
              </p>
            </button>

            <button
              type="button"
              onClick={() => handleSelectTradeType('OPTIONS')}
              className={`text-left rounded-xl p-5 border transition-colors cursor-pointer ${
                config.tradeType === 'OPTIONS'
                  ? 'bg-[#192334] border-[#ff444f]'
                  : 'bg-[#0b1018] border-[#233146] hover:border-[#364b6b]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-white">Options</span>
                <span className="text-[11px] font-mono-num text-slate-300">7 strategies</span>
              </div>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                Real CALL/PUT, DIGITEVEN/DIGITODD, and DIGITOVER/DIGITUNDER contracts with live Deriv proposal pricing.
              </p>
            </button>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setBuilderStep(2)}
              className="px-5 h-11 rounded-lg bg-[#ff444f] hover:bg-[#e63944] text-sm font-semibold text-white transition-colors cursor-pointer"
            >
              Continue to Step 2/2
            </button>
          </div>
        </div>
      ) : (
        /* Step 2/2: Main Configuration Layout + Live Runner Panel */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left / Main Configuration Cards (8 cols on xl) */}
          <div className="xl:col-span-8 space-y-4">
            {/* Top Selection Row: Trade Type, Strategy Dropdown, Searchable Asset Dropdown */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Trade Type Card */}
              <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
                    Trade type
                  </span>
                  <span className="text-[11px] text-slate-400">13 templates total</span>
                </div>
                <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#0b1018] border border-[#26344a]">
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => handleSelectTradeType('ACCUMULATORS')}
                    className={`h-10 rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                      config.tradeType === 'ACCUMULATORS'
                        ? 'bg-[#ff444f] text-white'
                        : 'text-slate-300 hover:text-white hover:bg-[#162032]'
                    }`}
                  >
                    Accumulators
                  </button>
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => handleSelectTradeType('OPTIONS')}
                    className={`h-10 rounded-md text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                      config.tradeType === 'OPTIONS'
                        ? 'bg-[#ff444f] text-white'
                        : 'text-slate-300 hover:text-white hover:bg-[#162032]'
                    }`}
                  >
                    Options
                  </button>
                </div>
              </div>

              {/* Strategy Dropdown Card */}
              <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="deriv-strategy-select"
                    className="text-xs font-semibold tracking-wide text-slate-200 uppercase"
                  >
                    Strategy
                  </label>
                  <span className="text-[11px] text-slate-400">
                    {strategiesForTradeType.length}{' '}
                    {config.tradeType === 'ACCUMULATORS' ? 'Accumulators' : 'Options'} templates
                  </span>
                </div>
                <div className="relative">
                  <select
                    id="deriv-strategy-select"
                    disabled={isRunning}
                    value={config.strategyId}
                    onChange={(e) => handleSelectStrategy(e.target.value as DerivStrategyId)}
                    className="w-full h-11 rounded-lg bg-[#0b1018] border border-[#2c3c56] px-3 pr-9 text-sm font-semibold text-white appearance-none focus:outline-none focus:border-[#ff444f] cursor-pointer disabled:opacity-60"
                  >
                    {strategiesForTradeType.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} — {item.shortTag}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            {/* Active Strategy Rule Summary Banner */}
            <div className="rounded-xl bg-[#0e1522] border border-[#223047] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-white">
                  {selectedTemplate.name} (
                  {config.tradeType === 'ACCUMULATORS' ? 'Accumulators' : 'Options'})
                </div>
                <p className="text-xs text-slate-400">{selectedTemplate.description}</p>
              </div>
              <div className="text-[11px] font-mono-num text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-md px-2.5 py-1.5 shrink-0">
                {selectedTemplate.stakingRuleSummary}
              </div>
            </div>

            {/* Asset Searchable Dropdown + Contract Availability Verification */}
            <div
              ref={assetDropdownRef}
              className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-3 relative"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
                    Asset
                  </span>
                  <span className="ml-2 text-[11px] text-slate-400">
                    {assets.length} Volatility Indices{' '}
                    {assetsFromApi ? 'discovered via Deriv API' : '(catalog)'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onRefreshAssets}
                    disabled={assetsLoading}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300 hover:text-white px-2.5 py-1 rounded bg-[#182336] border border-[#2a3b55] cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${assetsLoading ? 'animate-spin' : ''}`} />
                    <span>Refresh Indices</span>
                  </button>
                  <button
                    type="button"
                    onClick={onReverifyContract}
                    disabled={contractCheck?.checking}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300 hover:text-white px-2.5 py-1 rounded bg-[#182336] border border-[#2a3b55] cursor-pointer disabled:opacity-50"
                  >
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    <span>Verify Contract</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                aria-expanded={assetDropdownOpen}
                aria-haspopup="listbox"
                disabled={isRunning}
                onClick={() => setAssetDropdownOpen((open) => !open)}
                className="w-full min-h-[44px] rounded-lg bg-[#0b1018] border border-[#2c3c56] hover:border-[#3c5275] px-3.5 py-2 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-60"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative px-2 py-1 rounded bg-[#1a2538] border border-[#2e405d] flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-bold text-white font-mono-num">
                      {selectedAsset?.displayName.match(/(\d+)/)?.[1] ??
                        selectedAsset?.symbol ??
                        config.symbol}
                    </span>
                    {(selectedAsset?.isOneSecond ?? config.symbol.startsWith('1HZ')) && (
                      <span className="px-1 py-0.2 rounded bg-[#ff444f] text-[9px] font-bold text-white leading-tight">
                        1s
                      </span>
                    )}
                  </div>
                  <div className="truncate">
                    <div className="text-sm font-semibold text-white truncate">
                      {selectedAsset?.displayName ?? config.symbol}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {selectedAsset?.symbol ?? config.symbol} ·{' '}
                      {selectedAsset?.submarketDisplayName ?? 'Continuous Indices'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {liveTick && liveTick.symbol === config.symbol && (
                    <span className="text-xs font-semibold text-emerald-400 font-mono-num">
                      {liveTick.quote.toFixed(
                        selectedAsset && selectedAsset.pipSize < 0.001
                          ? 4
                          : selectedAsset && selectedAsset.pipSize < 0.01
                          ? 3
                          : 2
                      )}
                    </span>
                  )}
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform ${
                      assetDropdownOpen ? 'rotate-180' : ''
                    }`}
                  />
                </div>
              </button>

              {assetDropdownOpen && (
                <div className="absolute left-4 right-4 top-[110px] z-30 rounded-xl bg-[#0e1522] border border-[#334663] shadow-2xl overflow-hidden">
                  <div className="p-2.5 border-b border-[#1f2d42] bg-[#0b1018]">
                    <div className="relative flex items-center">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
                      <input
                        type="text"
                        autoFocus
                        value={assetQuery}
                        onChange={(e) => setAssetQuery(e.target.value)}
                        placeholder="Search Volatility Indices (e.g. 15, 30, 90, 100, 1HZ15V)..."
                        className="w-full h-10 rounded-lg bg-[#141d2c] border border-[#2a3b55] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#ff444f]"
                      />
                    </div>
                  </div>
                  <div className="px-3.5 py-2 border-b border-[#ff444f]/60 bg-[#121a29] flex items-center justify-between">
                    <span className="text-xs font-bold text-[#ff444f] tracking-wide">
                      Continuous Indices
                    </span>
                    <span className="text-[10px] font-mono-num text-slate-400">
                      {filteredAssets.length} available
                    </span>
                  </div>
                  <div role="listbox" className="max-h-80 overflow-y-auto divide-y divide-[#182233]">
                    {filteredAssets.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-400">
                        No Volatility Index matches "{assetQuery}"
                      </div>
                    ) : (
                      filteredAssets.map((asset) => {
                        const selected = asset.symbol === config.symbol;
                        const indexNumber =
                          asset.displayName.match(/(\d+)/)?.[1] ??
                          asset.symbol.match(/(\d+)/)?.[1] ??
                          asset.symbol;
                        return (
                          <button
                            key={asset.symbol}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              onChangeConfig((prev) => ({ ...prev, symbol: asset.symbol }));
                              setAssetDropdownOpen(false);
                              setAssetQuery('');
                            }}
                            className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[#1a263b] text-white'
                                : 'hover:bg-[#141e2f] text-slate-200'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-16 px-2 py-1 rounded bg-[#141e2e] border border-[#2a3b55] flex items-center justify-between gap-1 shrink-0">
                                <span className="text-xs font-bold font-mono-num text-white">
                                  {indexNumber}
                                </span>
                                {asset.isOneSecond ? (
                                  <span className="px-1 rounded bg-[#ff444f] text-[9px] font-bold text-white leading-tight">
                                    1s
                                  </span>
                                ) : (
                                  <span className="text-[9px] font-mono-num text-slate-400">2s</span>
                                )}
                              </div>
                              <div className="truncate">
                                <div className="text-xs font-semibold truncate">
                                  {asset.displayName}
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono-num truncate">
                                  {asset.symbol} · {asset.submarketDisplayName}
                                  {asset.isTradingSuspended ? ' · Suspended' : ''}
                                </div>
                              </div>
                            </div>
                            {selected && <Check className="w-4 h-4 text-[#ff444f] shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Contract Verification Status Row */}
              <div
                className={`rounded-lg px-3 py-2 border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  contractCheck?.checking
                    ? 'bg-[#162030] border-[#2d3f5c] text-slate-300'
                    : contractCheck?.verified && contractCheck.available
                    ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                    : 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                }`}
              >
                <div className="flex items-center gap-2">
                  {contractCheck?.verified && contractCheck.available ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  )}
                  <span>
                    {contractCheck?.checking
                      ? `Checking contract availability for ${config.symbol}...`
                      : contractCheck?.message ||
                        'Verifying contract availability via Deriv API...'}
                  </span>
                </div>
                {contractCheck?.minStake !== undefined && (
                  <span className="font-mono-num text-[11px] text-slate-300">
                    Min stake: ${contractCheck.minStake.toFixed(2)} USD
                  </span>
                )}
              </div>

              {assetsError && (
                <p className="text-[11px] text-amber-300">API discovery note: {assetsError}</p>
              )}
            </div>

            {/* Strategy Parameter Cards Grid (Strictly filtered by selected strategy) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Initial stake (Always relevant) */}
              <NumberStepperCard
                id="deriv-initial-stake"
                label="Initial stake"
                value={config.initialStake}
                min={1}
                max={50000}
                step={1}
                prefix="$"
                suffix="USD"
                decimals={2}
                helperText="Base stake amount per cycle in USD."
                error={configValidation.errors.initialStake}
                disabled={isRunning}
                onChange={(initialStake) =>
                  onChangeConfig((prev) => ({ ...prev, initialStake: roundUsd(initialStake) }))
                }
              />

              {/* Growth rate (Accumulators only) */}
              {showGrowthRate && (
                <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
                      Growth rate
                    </span>
                    <span className="text-[11px] font-mono-num text-slate-400">
                      {Math.round(config.growthRate * 100)}% per tick
                    </span>
                  </div>

                  <div className="grid grid-cols-5 gap-1.5">
                    {DERIV_GROWTH_RATES.map((rate) => {
                      const active = Math.abs(config.growthRate - rate) < 1e-5;
                      const supported =
                        !contractCheck?.verified ||
                        contractCheck.supportedGrowthRates.length === 0 ||
                        contractCheck.supportedGrowthRates.some((r) => Math.abs(r - rate) < 1e-4);
                      return (
                        <button
                          key={rate}
                          type="button"
                          disabled={isRunning || !supported}
                          onClick={() =>
                            onChangeConfig((prev) => ({
                              ...prev,
                              growthRate: rate as DerivGrowthRate,
                            }))
                          }
                          className={`h-11 rounded-lg text-xs font-bold font-mono-num border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                            active
                              ? 'bg-[#ff444f] border-[#ff444f] text-white'
                              : 'bg-[#0b1018] border-[#2c3c56] text-slate-300 hover:border-[#41577a] hover:text-white'
                          }`}
                        >
                          {Math.round(rate * 100)}%
                        </button>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Higher growth rates compound faster inside a tighter Deriv barrier range.
                  </p>
                </div>
              )}

              {/* Options Contract Type + Direction + Digit Barrier (Options only) */}
              {showOptionContractType && (
                <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="deriv-option-contract"
                      className="text-xs font-semibold tracking-wide text-slate-200 uppercase"
                    >
                      Contract type
                    </label>
                    <span className="text-[11px] font-mono-num text-slate-400">
                      {requiredContractType}
                    </span>
                  </div>
                  <div className="relative">
                    <select
                      id="deriv-option-contract"
                      disabled={isRunning}
                      value={config.optionContractType}
                      onChange={(e) => {
                        const nextType = e.target.value as DerivOptionContractType;
                        onChangeConfig((prev) => ({
                          ...prev,
                          optionContractType: nextType,
                          optionDirectionMode: getDefaultDirectionForOptionType(nextType),
                        }));
                      }}
                      className="w-full h-11 rounded-lg bg-[#0b1018] border border-[#2c3c56] px-3 pr-9 text-sm font-semibold text-white appearance-none focus:outline-none focus:border-[#ff444f] cursor-pointer disabled:opacity-60"
                    >
                      <option value="CALL_PUT">Rise / Fall (CALL / PUT)</option>
                      <option value="EVEN_ODD">Even / Odd (DIGITEVEN / DIGITODD)</option>
                      <option value="OVER_UNDER">Over / Under (DIGITOVER / DIGITUNDER)</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>

                  {/* Prediction / Direction Selector */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="deriv-option-direction"
                        className="text-[11px] font-semibold text-slate-300 uppercase"
                      >
                        Side / Prediction
                      </label>
                    </div>
                    <div className="relative">
                      <select
                        id="deriv-option-direction"
                        disabled={isRunning}
                        value={activeDirectionMode}
                        onChange={(e) =>
                          onChangeConfig((prev) => ({
                            ...prev,
                            optionDirectionMode: e.target.value as DerivOptionDirectionMode,
                          }))
                        }
                        className="w-full h-10 rounded-lg bg-[#0b1018] border border-[#2c3c56] px-3 pr-9 text-xs font-semibold text-white appearance-none focus:outline-none focus:border-[#ff444f] cursor-pointer disabled:opacity-60"
                      >
                        {config.optionContractType === 'CALL_PUT' && (
                          <>
                            <option value="TREND_FOLLOW">Follow Latest Tick (CALL / PUT)</option>
                            <option value="RISE">Always Rise (CALL)</option>
                            <option value="FALL">Always Fall (PUT)</option>
                          </>
                        )}
                        {config.optionContractType === 'EVEN_ODD' && (
                          <>
                            <option value="EVEN">Digit Even (DIGITEVEN)</option>
                            <option value="ODD">Digit Odd (DIGITODD)</option>
                            <option value="ALTERNATE">Alternate Even / Odd</option>
                          </>
                        )}
                        {config.optionContractType === 'OVER_UNDER' && (
                          <>
                            <option value="OVER">Digit Over (DIGITOVER)</option>
                            <option value="UNDER">Digit Under (DIGITUNDER)</option>
                          </>
                        )}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* Digit Barrier for DIGITOVER / DIGITUNDER */}
                  {config.optionContractType === 'OVER_UNDER' && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-300 uppercase">
                          Digit Barrier
                        </span>
                        <span className="text-[11px] font-mono-num text-emerald-300">
                          {activeDirectionMode === 'UNDER' ? 'Under' : 'Over'}{' '}
                          {config.optionDigitBarrier ?? 4}
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => {
                          const disabledForSide =
                            (activeDirectionMode === 'OVER' && digit > 8) ||
                            (activeDirectionMode === 'UNDER' && digit < 1);
                          const active = (config.optionDigitBarrier ?? 4) === digit;
                          return (
                            <button
                              key={digit}
                              type="button"
                              disabled={isRunning || disabledForSide}
                              onClick={() =>
                                onChangeConfig((prev) => ({
                                  ...prev,
                                  optionDigitBarrier: digit,
                                }))
                              }
                              className={`h-8 rounded text-xs font-bold font-mono-num border cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                                active
                                  ? 'bg-[#ff444f] border-[#ff444f] text-white'
                                  : 'bg-[#0b1018] border-[#2c3c56] text-slate-300 hover:border-[#41577a]'
                              }`}
                            >
                              {digit}
                            </button>
                          );
                        })}
                      </div>
                      {configValidation.errors.optionDigitBarrier && (
                        <p className="text-[11px] text-rose-400">
                          {configValidation.errors.optionDigitBarrier}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Profit threshold */}
              <NumberStepperCard
                id="deriv-profit-threshold"
                label="Profit threshold"
                value={config.profitThreshold}
                min={1}
                max={100000}
                step={1}
                prefix="$"
                suffix="USD"
                decimals={2}
                helperText="Bot stops new purchases once confirmed realized session profit reaches this target."
                error={configValidation.errors.profitThreshold}
                disabled={isRunning}
                onChange={(profitThreshold) =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    profitThreshold: roundUsd(profitThreshold),
                  }))
                }
              />

              {/* Loss threshold */}
              <NumberStepperCard
                id="deriv-loss-threshold"
                label="Loss threshold"
                value={config.lossThreshold}
                min={1}
                max={100000}
                step={1}
                prefix="$"
                suffix="USD"
                decimals={2}
                helperText="Session drawdown limit enforced before next purchase (Deriv limits per-trade loss to stake)."
                error={configValidation.errors.lossThreshold}
                disabled={isRunning}
                onChange={(lossThreshold) =>
                  onChangeConfig((prev) => ({
                    ...prev,
                    lossThreshold: roundUsd(lossThreshold),
                  }))
                }
              />

              {/* Size (Shown ONLY on strategies whose staking rule uses Size) */}
              {showSize && (
                <NumberStepperCard
                  id="deriv-size"
                  label="Size"
                  value={config.size}
                  min={0.5}
                  max={50}
                  step={selectedTemplate.sizeRole === 'multiplier' ? 0.5 : 1}
                  suffix={selectedTemplate.sizeRole === 'multiplier' ? '× mult' : 'units'}
                  decimals={1}
                  helperText={selectedTemplate.sizeHelperText}
                  error={configValidation.errors.size}
                  disabled={isRunning}
                  onChange={(size) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      size: Math.round(size * 10) / 10,
                    }))
                  }
                />
              )}

              {/* Sell conditions (Accumulators only) */}
              {showSellCondition && (
                <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
                      Sell conditions
                    </span>
                    <span className="text-[11px] text-emerald-400">Server limit_order</span>
                  </div>
                  <div className="h-11 rounded-lg bg-[#0b1018] border border-[#2c3c56] px-3.5 flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">Take Profit</span>
                    <Check className="w-4 h-4 text-emerald-400" />
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Sent via official Deriv ACCU proposal limit_order.take_profit for server-side auto-close.
                  </p>
                </div>
              )}

              {/* Take Profit (Accumulators only) */}
              {showTakeProfit && (
                <NumberStepperCard
                  id="deriv-take-profit"
                  label="Take Profit"
                  value={config.takeProfit}
                  min={0.5}
                  max={100000}
                  step={0.5}
                  prefix="$"
                  suffix="USD"
                  decimals={2}
                  helperText="Target USD profit sent in ACCU proposal limit_order.take_profit."
                  error={configValidation.errors.takeProfit}
                  disabled={isRunning}
                  onChange={(takeProfit) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      takeProfit: Math.round(Math.max(0.5, takeProfit) * 100) / 100,
                    }))
                  }
                />
              )}

              {/* Duration (Options only) */}
              {showDuration && (
                <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="deriv-duration"
                      className="text-xs font-semibold tracking-wide text-slate-200 uppercase"
                    >
                      Duration
                    </label>
                    <select
                      aria-label="Duration unit"
                      disabled={isRunning}
                      value={config.durationUnit}
                      onChange={(e) =>
                        onChangeConfig((prev) => ({
                          ...prev,
                          durationUnit: e.target.value as DerivDurationUnit,
                        }))
                      }
                      className="rounded bg-[#182336] border border-[#2c3c56] px-2 py-0.5 text-[11px] font-semibold text-slate-200 focus:outline-none"
                    >
                      <option value="t">Ticks</option>
                      <option value="s">Seconds</option>
                      <option value="m">Minutes</option>
                    </select>
                  </div>

                  <div className="flex items-stretch gap-2">
                    <button
                      type="button"
                      disabled={isRunning || config.duration <= 1}
                      onClick={() =>
                        onChangeConfig((prev) => ({
                          ...prev,
                          duration: Math.max(1, prev.duration - 1),
                        }))
                      }
                      className="w-11 h-11 rounded-lg bg-[#192436] hover:bg-[#22314a] disabled:opacity-40 border border-[#2c3c56] text-white flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      id="deriv-duration"
                      type="number"
                      min={1}
                      max={300}
                      disabled={isRunning}
                      value={config.duration}
                      onChange={(e) => {
                        const val = Math.max(
                          1,
                          Math.min(300, Math.round(Number(e.target.value) || 1))
                        );
                        onChangeConfig((prev) => ({ ...prev, duration: val }));
                      }}
                      className="flex-1 h-11 rounded-lg bg-[#0b1018] border border-[#2c3c56] text-center text-base font-semibold text-white font-mono-num focus:outline-none focus:border-[#ff444f]"
                    />
                    <button
                      type="button"
                      disabled={isRunning || config.duration >= 300}
                      onClick={() =>
                        onChangeConfig((prev) => ({
                          ...prev,
                          duration: Math.min(300, prev.duration + 1),
                        }))
                      }
                      className="w-11 h-11 rounded-lg bg-[#192436] hover:bg-[#22314a] disabled:opacity-40 border border-[#2c3c56] text-white flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-[11px] text-slate-400">
                    Exact expiry duration submitted in Options proposal.
                  </p>
                </div>
              )}

              {/* Strategy-specific Sequence Card for 1-3-2-6 or Oscar's Grind */}
              {(config.strategyId.endsWith('1_3_2_6') ||
                config.strategyId.endsWith('oscars_grind')) && (
                <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold tracking-wide text-slate-200 uppercase">
                      {config.strategyId.endsWith('1_3_2_6')
                        ? 'Sequence progression'
                        : 'Grind cycle rule'}
                    </span>
                    <span className="text-[11px] font-mono-num text-emerald-400">Fixed rule</span>
                  </div>

                  {config.strategyId.endsWith('1_3_2_6') ? (
                    <div className="grid grid-cols-4 gap-2">
                      {SEQUENCE_1_3_2_6.map((unit, idx) => {
                        const active = sessionState.stepIndex === idx;
                        return (
                          <div
                            key={`${unit}-${idx}`}
                            className={`h-11 rounded-lg border flex flex-col items-center justify-center font-mono-num ${
                              active
                                ? 'bg-[#ff444f]/20 border-[#ff444f] text-white'
                                : 'bg-[#0b1018] border-[#26344a] text-slate-400'
                            }`}
                          >
                            <span className="text-xs font-bold">{unit}×</span>
                            <span className="text-[10px]">
                              ${(unit * config.initialStake).toFixed(0)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="h-11 rounded-lg bg-[#0b1018] border border-[#26344a] px-3 flex items-center justify-between text-xs">
                      <span className="text-slate-300">Current cycle stake</span>
                      <span className="font-mono-num font-bold text-white">
                        {sessionState.oscarUnitStake} unit(s) · $
                        {(sessionState.oscarUnitStake * config.initialStake).toFixed(2)}
                      </span>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-400">
                    Multiplier Size is omitted because this strategy uses deterministic progression rules.
                  </p>
                </div>
              )}
            </div>

            {/* Live Deriv Proposal Quote Card */}
            <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-white">
                    Live Deriv Contract Quote (Proposal)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Official quoted price &amp; payout from Deriv API before purchase
                  </p>
                </div>
                <button
                  type="button"
                  disabled={!account.authorized || isRunning || quoting || actionBusy}
                  onClick={() => {
                    setQuoting(true);
                    void onPreviewProposal().finally(() => setQuoting(false));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 h-9 rounded-lg bg-[#182336] hover:bg-[#22314a] border border-[#2c3c56] text-xs font-semibold text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${quoting ? 'animate-spin' : ''}`} />
                  <span>{quoting ? 'Quoting...' : 'Get Live Quote'}</span>
                </button>
              </div>

              {(actionError || account.lastError) && (
                <div className="rounded-lg bg-rose-950/55 border border-rose-500/45 px-3 py-2 text-xs text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{actionError || account.lastError}</span>
                </div>
              )}

              {activeProposal ? (
                <div className="rounded-lg bg-[#0b1018] border border-[#223047] p-3 space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">Contract</div>
                      <div className="font-bold text-white font-mono-num">
                        {activeProposal.contractType} · {activeProposal.symbol}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">Ask Price</div>
                      <div className="font-bold text-white font-mono-num">
                        {activeProposal.currency} {activeProposal.askPrice.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">
                        {activeProposal.tradeType === 'ACCUMULATORS' ? 'Max Payout' : 'Payout'}
                      </div>
                      <div className="font-bold text-emerald-400 font-mono-num">
                        {activeProposal.payout > 0
                          ? `${activeProposal.currency} ${activeProposal.payout.toFixed(2)}`
                          : 'Variable'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">Quoted Spot</div>
                      <div className="font-bold text-slate-200 font-mono-num">
                        {activeProposal.spot}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-300 leading-relaxed pt-1 border-t border-[#182233]">
                    {activeProposal.longcode}
                  </div>
                  <div className="text-[10px] font-mono-num text-slate-500">
                    Proposal ID: {activeProposal.id}
                    {activeProposal.maximumTicks ? ` · Max ticks: ${activeProposal.maximumTicks}` : ''}
                    {activeProposal.tickSizePercentage
                      ? ` · Barrier ±${activeProposal.tickSizePercentage}`
                      : ''}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg bg-[#0b1018] border border-[#1f2c40] px-3 py-3 text-xs text-slate-400">
                  {account.authorized
                    ? 'Click "Get Live Quote" to preview Deriv proposal pricing, or click Run to request a quote and buy.'
                    : 'Authorize your Deriv account above to fetch live Deriv contract quotes.'}
                </div>
              )}
            </div>

            {/* Footer Actions Bar: Back and Run / Stop */}
            <div className="rounded-xl bg-[#101722] border border-[#223047] p-4 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setBuilderStep(1)}
                className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-lg bg-[#182336] hover:bg-[#22314a] border border-[#2e405d] text-sm font-semibold text-slate-100 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <div className="flex flex-wrap items-center gap-3">
                {!executionGate.allowed && (
                  <span className="text-xs text-amber-300 max-w-sm">{executionGate.reason}</span>
                )}

                {isRunning ? (
                  <button
                    type="button"
                    onClick={onStop}
                    className="inline-flex items-center justify-center gap-2 px-6 h-11 rounded-lg bg-rose-600 hover:bg-rose-500 text-sm font-bold text-white transition-colors cursor-pointer"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    <span>Emergency Stop Bot</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canRun}
                    onClick={onRun}
                    className="inline-flex items-center justify-center gap-2 px-7 h-11 rounded-lg bg-[#ff444f] hover:bg-[#e63944] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-sm font-bold text-white transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>{config.accountMode === 'REAL' ? 'Run Real Bot' : 'Run Demo Bot'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Live Deriv Session, Open Contracts & Actual Trade History (4 cols on xl) */}
          <div className="xl:col-span-4 space-y-4">
            <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white">Deriv Execution Summary</h3>
                  <p className="text-[11px] text-slate-400">
                    {account.authorized
                      ? `${account.isVirtual ? 'Demo' : 'Real'} · ${account.loginid} · ${executionPhase}`
                      : `Disconnected (${config.accountMode} mode)`}
                  </p>
                </div>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                    isRunning
                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                      : pendingRecovery
                      ? 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                      : 'bg-[#0b1018] border-[#26344a] text-slate-300'
                  }`}
                >
                  {isRunning ? 'Running' : pendingRecovery ? 'Reconciling' : 'Standby'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg bg-[#0b1018] border border-[#223047] p-3">
                  <div className="text-[11px] text-slate-400">Next Stake</div>
                  <div className="text-base font-bold text-white font-mono-num mt-0.5">
                    ${sessionState.currentStake.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0b1018] border border-[#223047] p-3">
                  <div className="text-[11px] text-slate-400">Realized Session P&amp;L</div>
                  <div
                    className={`text-base font-bold font-mono-num mt-0.5 ${
                      sessionState.sessionProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {sessionState.sessionProfit >= 0 ? '+' : '-'}$
                    {Math.abs(sessionState.sessionProfit).toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0b1018] border border-[#223047] p-3">
                  <div className="text-[11px] text-slate-400">Settled (W/L)</div>
                  <div className="text-sm font-bold text-white font-mono-num mt-0.5">
                    {sessionState.totalTrades} ({sessionState.wins}/{sessionState.losses})
                  </div>
                </div>
                <div className="rounded-lg bg-[#0b1018] border border-[#223047] p-3">
                  <div className="text-[11px] text-slate-400">Target / Max Loss</div>
                  <div className="text-xs font-semibold text-slate-200 font-mono-num mt-1">
                    +${config.profitThreshold.toFixed(0)} / -${config.lossThreshold.toFixed(0)}
                  </div>
                </div>
              </div>

              {(openContracts[0] || trades[0]) && (
                <div className="rounded-lg bg-[#0b1018] border border-[#223047] px-3 py-2 flex items-center justify-between text-xs">
                  <span className="text-slate-400">
                    {openContracts[0] ? 'Active Contract ID' : 'Last Contract ID'}
                  </span>
                  <span className="font-bold text-white font-mono-num">
                    #{openContracts[0]?.contractId ?? trades[0]?.contractId}
                  </span>
                </div>
              )}

              {sessionState.stoppedReason && (
                <div className="rounded-lg bg-amber-950/45 border border-amber-500/40 px-3 py-2 text-xs text-amber-200">
                  {sessionState.stoppedReason === 'PROFIT_THRESHOLD'
                    ? `Profit threshold ($${config.profitThreshold.toFixed(2)}) reached.`
                    : `Loss threshold ($${config.lossThreshold.toFixed(2)}) reached.`}
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-slate-400">
                  Auto-saved · {selectedAsset?.symbol ?? config.symbol}
                </span>
                <button
                  type="button"
                  disabled={isRunning || openContracts.length > 0}
                  onClick={onResetSession}
                  className="text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  Reset Session Stats
                </button>
              </div>
            </div>

            {/* Live Open Contracts from Deriv portfolio / proposal_open_contract */}
            <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Open Deriv Contracts
                </h4>
                <span className="text-[11px] font-mono-num text-slate-400">
                  {openContracts.length} open
                </span>
              </div>

              {openContracts.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-500">
                  No open Deriv contracts.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {openContracts.map((c) => (
                    <div
                      key={c.contractId}
                      className="rounded-lg bg-[#0b1018] border border-[#26344a] p-3 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-white font-mono-num">
                          Contract ID #{c.contractId} · {c.contractType} · {c.symbol}
                        </div>
                        <span
                          className={`font-mono-num font-bold ${
                            c.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {c.profit >= 0 ? '+' : '-'}${Math.abs(c.profit).toFixed(2)}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-400 font-mono-num">
                        <div>Buy: ${c.buyPrice.toFixed(2)}</div>
                        <div>Status: {c.status}</div>
                        <div>Entry: {c.entrySpot ?? '—'}</div>
                        <div>Spot: {c.currentSpot ?? '—'}</div>
                        {c.tickCount !== undefined && <div>Ticks: {c.tickCount}</div>}
                        {c.takeProfit !== undefined && <div>TP: ${c.takeProfit.toFixed(2)}</div>}
                      </div>
                      <div className="pt-1 flex items-center justify-between gap-2">
                        {c.isValidToSell ? (
                          <button
                            type="button"
                            disabled={sellingId === c.contractId}
                            onClick={() => {
                              setSellingId(c.contractId);
                              void onSellContract(c.contractId).finally(() => setSellingId(null));
                            }}
                            className="w-full h-8 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                          >
                            {sellingId === c.contractId
                              ? 'Closing...'
                              : `Sell Contract #${c.contractId}${
                                  c.bidPrice !== undefined ? ` ($${c.bidPrice.toFixed(2)})` : ''
                                }`}
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400 leading-snug">
                            {c.validationError ||
                              'Early sell not permitted by Deriv — contract settles automatically.'}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Actual Settled Deriv Trades (profit_table + confirmed settlements) */}
            <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Actual Deriv Trade History
                </h4>
                <span className="text-[11px] font-mono-num text-slate-400">
                  {trades.length} settled
                </span>
              </div>

              {trades.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  {account.authorized
                    ? 'No settled Deriv trades recorded yet.'
                    : 'Connect your Deriv account to load profit_table history and run contracts.'}
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {trades.slice(0, 15).map((trade) => (
                    <div
                      key={trade.id}
                      className="rounded-lg bg-[#0b1018] border border-[#1f2c40] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate font-mono-num">
                          #{trade.contractId} · {trade.symbol} · {trade.contractLabel}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-num truncate">
                          Stake ${trade.stake.toFixed(2)} · Payout ${trade.payout.toFixed(2)}
                          {trade.balanceAfter !== undefined
                            ? ` · Bal $${trade.balanceAfter.toFixed(2)}`
                            : ''}
                        </div>
                      </div>
                      <span
                        className={`font-mono-num font-bold shrink-0 ${
                          trade.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {trade.profit >= 0 ? '+' : '-'}${Math.abs(trade.profit).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Compact Deriv Activity Log */}
            {logs.length > 0 && (
              <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Deriv Engine Activity
                </h4>
                <div className="space-y-1.5 max-h-40 overflow-y-auto text-[11px] font-mono-num">
                  {logs.slice(0, 10).map((entry) => (
                    <div
                      key={entry.id}
                      className={`leading-snug ${
                        entry.level === 'ERROR'
                          ? 'text-rose-300'
                          : entry.level === 'WARN'
                          ? 'text-amber-300'
                          : entry.level === 'TRADE'
                          ? 'text-emerald-300'
                          : 'text-slate-300'
                      }`}
                    >
                      <span className="text-slate-500 mr-1.5">
                        {new Date(entry.timestamp).toLocaleTimeString()}
                      </span>
                      <span>{entry.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Explicit Real Trading Confirmation Modal */}
      {showRealConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl bg-[#111927] border border-rose-500/50 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-rose-500/15 border border-rose-500/40 flex items-center justify-center shrink-0">
                <Lock className="w-4 h-4 text-rose-400" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">Enable Real Deriv Trading?</h3>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Demo mode is active by default. Enabling Real mode unlocks live-money contract purchases using a non-virtual Deriv API token. Confirm only if you intend to trade real funds.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowRealConfirmModal(false)}
                className="px-4 py-2 rounded-lg bg-[#1a2538] hover:bg-[#23324b] text-xs font-semibold text-slate-200 cursor-pointer"
              >
                Keep Demo Mode
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeConfig((prev) => ({
                    ...prev,
                    accountMode: 'REAL',
                    realConfirmed: true,
                  }));
                  setShowRealConfirmModal(false);
                }}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
              >
                Confirm Real Mode
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
