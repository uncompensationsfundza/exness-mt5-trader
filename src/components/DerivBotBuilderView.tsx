import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Lock,
  Minus,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  TrendingUp,
} from 'lucide-react';
import {
  DerivBotConfig,
  DerivDurationUnit,
  DerivGrowthRate,
  DerivLogEntry,
  DerivOptionContractType,
  DerivSessionState,
  DerivStrategyId,
  DerivTickPoint,
  DerivTradeEntry,
  DerivTradeType,
  DerivContractCheckResult,
  DerivVolatilityAsset,
} from '../types/deriv';
import {
  DERIV_GROWTH_RATES,
  SEQUENCE_1_3_2_6,
  getDerivStrategyTemplate,
  getStrategiesForTradeType,
  isFieldRelevantForStrategy,
  mapStrategyAcrossTradeType,
  roundUsd,
  validateDerivBotConfig,
} from '../services/derivStrategies';
import { canStartDerivExecution } from '../services/derivApiClient';

interface DerivBotBuilderViewProps {
  config: DerivBotConfig;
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
  onChangeConfig: (updater: (prev: DerivBotConfig) => DerivBotConfig) => void;
  onRefreshAssets: () => void;
  onReverifyContract: () => void;
  onRun: () => void;
  onStop: () => void;
  onResetSession: () => void;
  onOpenChart?: () => void;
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
  onChangeConfig,
  onRefreshAssets,
  onReverifyContract,
  onRun,
  onStop,
  onResetSession,
  onOpenChart,
}) => {
  const [builderStep, setBuilderStep] = useState<1 | 2>(2);
  const [assetDropdownOpen, setAssetDropdownOpen] = useState(false);
  const [assetQuery, setAssetQuery] = useState('');
  const [showRealConfirmModal, setShowRealConfirmModal] = useState(false);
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

  const configValidation = useMemo(() => validateDerivBotConfig(config), [config]);
  const executionGate = useMemo(
    () =>
      canStartDerivExecution({
        accountMode: config.accountMode,
        realConfirmed: config.realConfirmed,
        contractCheck,
        apiToken: config.apiToken,
      }),
    [config.accountMode, config.realConfirmed, config.apiToken, contractCheck]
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

  const showGrowthRate = isFieldRelevantForStrategy(config.strategyId, 'growthRate');
  const showSize = isFieldRelevantForStrategy(config.strategyId, 'size');
  const showSellCondition = isFieldRelevantForStrategy(config.strategyId, 'sellCondition');
  const showTakeProfit = isFieldRelevantForStrategy(config.strategyId, 'takeProfit');
  const showOptionContractType = isFieldRelevantForStrategy(
    config.strategyId,
    'optionContractType'
  );
  const showDuration = isFieldRelevantForStrategy(config.strategyId, 'duration');

  const canRun = !isRunning && configValidation.valid && executionGate.allowed;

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
                Deriv Quick Strategy
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Independent Deriv Bot engine · Settings auto-save · MT5 terminal untouched
            </p>
          </div>
        </div>

        {/* Demo / Real Account Mode (Demo strictly default) */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg bg-[#0b1018] border border-[#26344a] p-1">
            <button
              type="button"
              onClick={() =>
                onChangeConfig((prev) => ({
                  ...prev,
                  accountMode: 'DEMO',
                  realConfirmed: false,
                }))
              }
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                config.accountMode === 'DEMO'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Demo (Default)
            </button>
            <button
              type="button"
              onClick={() => {
                if (config.accountMode !== 'REAL') {
                  setShowRealConfirmModal(true);
                }
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                config.accountMode === 'REAL'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Real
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
                Grow payout 1%–5% per tick while spot stays inside range barriers. Auto-exit on Take Profit.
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
                Trade Rise/Fall, Even/Odd, or Over/Under contracts with fixed duration and strategy-specific stake sizing.
              </p>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#1e2b3e]">
            <div>
              <label htmlFor="deriv-app-id" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Deriv WebSocket App ID
              </label>
              <input
                id="deriv-app-id"
                type="text"
                value={config.appId}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, appId: e.target.value }))
                }
                placeholder="1089"
                className="w-full h-11 rounded-lg bg-[#0b1018] border border-[#2a3950] px-3 text-sm text-white font-mono-num focus:outline-none focus:border-[#ff444f]"
              />
            </div>
            <div>
              <label htmlFor="deriv-api-token" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Deriv API Token {config.accountMode === 'DEMO' ? '(Optional for Demo)' : '(Required for Real)'}
              </label>
              <input
                id="deriv-api-token"
                type="password"
                value={config.apiToken}
                onChange={(e) =>
                  onChangeConfig((prev) => ({ ...prev, apiToken: e.target.value }))
                }
                placeholder="Paste Deriv API token if authorizing live account"
                className="w-full h-11 rounded-lg bg-[#0b1018] border border-[#2a3950] px-3 text-sm text-white font-mono-num focus:outline-none focus:border-[#ff444f]"
              />
            </div>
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
                    {strategiesForTradeType.length} {config.tradeType === 'ACCUMULATORS' ? 'Accumulators' : 'Options'} templates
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
                  {selectedTemplate.name} ({config.tradeType === 'ACCUMULATORS' ? 'Accumulators' : 'Options'})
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
                    {assets.length} Volatility Indices {assetsFromApi ? 'discovered via Deriv API' : '(catalog)'}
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
                  <span className="px-2 py-0.5 rounded bg-[#1a2538] border border-[#2e405d] text-xs font-bold text-white font-mono-num shrink-0">
                    {selectedAsset?.symbol ?? config.symbol}
                  </span>
                  <div className="truncate">
                    <div className="text-sm font-semibold text-white truncate">
                      {selectedAsset?.displayName ?? config.symbol}
                    </div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {selectedAsset?.submarketDisplayName ?? 'Continuous Indices'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  {liveTick && liveTick.symbol === config.symbol && (
                    <span className="text-xs font-semibold text-emerald-400 font-mono-num">
                      {liveTick.quote.toFixed(
                        selectedAsset && selectedAsset.pipSize < 0.001 ? 4 : selectedAsset && selectedAsset.pipSize < 0.01 ? 3 : 2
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
                        placeholder="Search Volatility Indices (e.g. 10, 75, 1HZ100V)..."
                        className="w-full h-10 rounded-lg bg-[#141d2c] border border-[#2a3b55] pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#ff444f]"
                      />
                    </div>
                  </div>
                  <div role="listbox" className="max-h-64 overflow-y-auto divide-y divide-[#182233]">
                    {filteredAssets.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-slate-400">
                        No Volatility Index matches "{assetQuery}"
                      </div>
                    ) : (
                      filteredAssets.map((asset) => {
                        const selected = asset.symbol === config.symbol;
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
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="text-xs font-bold font-mono-num text-slate-300 w-20 shrink-0">
                                {asset.symbol}
                              </span>
                              <div className="truncate">
                                <div className="text-xs font-semibold truncate">{asset.displayName}</div>
                                <div className="text-[10px] text-slate-400 truncate">
                                  {asset.submarketDisplayName}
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
                <p className="text-[11px] text-amber-300">
                  API discovery note: {assetsError}
                </p>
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
                            onChangeConfig((prev) => ({ ...prev, growthRate: rate as DerivGrowthRate }))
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
                    Higher growth rates compound faster inside a tighter barrier range.
                  </p>
                </div>
              )}

              {/* Options Contract Type (Options only) */}
              {showOptionContractType && (
                <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="deriv-option-contract"
                      className="text-xs font-semibold tracking-wide text-slate-200 uppercase"
                    >
                      Contract type
                    </label>
                    <span className="text-[11px] text-slate-400">Options</span>
                  </div>
                  <div className="relative">
                    <select
                      id="deriv-option-contract"
                      disabled={isRunning}
                      value={config.optionContractType}
                      onChange={(e) =>
                        onChangeConfig((prev) => ({
                          ...prev,
                          optionContractType: e.target.value as DerivOptionContractType,
                        }))
                      }
                      className="w-full h-11 rounded-lg bg-[#0b1018] border border-[#2c3c56] px-3 pr-9 text-sm font-semibold text-white appearance-none focus:outline-none focus:border-[#ff444f] cursor-pointer disabled:opacity-60"
                    >
                      <option value="CALL_PUT">Rise / Fall (CALL / PUT)</option>
                      <option value="EVEN_ODD">Even / Odd (Digits)</option>
                      <option value="OVER_UNDER">Over / Under (Digits)</option>
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Evaluates verified Deriv Volatility Options contracts.
                  </p>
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
                helperText="Bot automatically stops once total session profit reaches this target."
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
                helperText="Bot automatically stops if cumulative drawdown hits this limit."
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
                    <span className="text-[11px] text-slate-400">Auto-close</span>
                  </div>
                  <div className="h-11 rounded-lg bg-[#0b1018] border border-[#2c3c56] px-3.5 flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">Take Profit</span>
                    <Check className="w-4 h-4 text-emerald-400" />
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Closes each Accumulator position immediately once target profit is reached.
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
                  helperText="Target USD profit per Accumulator contract before auto-sell."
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
                        const val = Math.max(1, Math.min(300, Math.round(Number(e.target.value) || 1)));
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
                    Contract expiry length per Options execution.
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
                  <span className="text-xs text-amber-300 max-w-sm">
                    {executionGate.reason}
                  </span>
                )}

                {isRunning ? (
                  <button
                    type="button"
                    onClick={onStop}
                    className="inline-flex items-center justify-center gap-2 px-6 h-11 rounded-lg bg-rose-600 hover:bg-rose-500 text-sm font-bold text-white transition-colors cursor-pointer"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    <span>Stop Bot</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canRun}
                    onClick={onRun}
                    className="inline-flex items-center justify-center gap-2 px-7 h-11 rounded-lg bg-[#ff444f] hover:bg-[#e63944] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-sm font-bold text-white transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Run</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Live Deriv Session & Trades (4 cols on xl) */}
          <div className="xl:col-span-4 space-y-4">
            <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white">Deriv Execution Summary</h3>
                  <p className="text-[11px] text-slate-400">
                    {config.accountMode === 'DEMO' ? 'Demo environment (Virtual USD)' : 'Real Deriv Account'}
                  </p>
                </div>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-md border ${
                    isRunning
                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                      : 'bg-[#0b1018] border-[#26344a] text-slate-300'
                  }`}
                >
                  {isRunning ? 'Running' : 'Ready'}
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
                  <div className="text-[11px] text-slate-400">Session P&amp;L</div>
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
                  <div className="text-[11px] text-slate-400">Trades (W/L)</div>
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
                  disabled={isRunning}
                  onClick={onResetSession}
                  className="text-xs font-medium text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  Reset Session Stats
                </button>
              </div>
            </div>

            {/* Recent Deriv Trades */}
            <div className="rounded-xl bg-[#111927] border border-[#243247] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  Recent Deriv Executions
                </h4>
                <span className="text-[11px] font-mono-num text-slate-400">
                  {trades.length} logged
                </span>
              </div>

              {trades.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Click Run to start executing {selectedTemplate.name} on{' '}
                  {selectedAsset?.displayName ?? config.symbol}.
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {trades.slice(0, 12).map((trade) => (
                    <div
                      key={trade.id}
                      className="rounded-lg bg-[#0b1018] border border-[#1f2c40] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {trade.symbol} · {trade.contractLabel}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-num">
                          Stake ${trade.stake.toFixed(2)} ·{' '}
                          {new Date(trade.timestamp).toLocaleTimeString()}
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
                  Deriv Bot Activity
                </h4>
                <div className="space-y-1.5 max-h-36 overflow-y-auto text-[11px] font-mono-num">
                  {logs.slice(0, 8).map((entry) => (
                    <div key={entry.id} className="text-slate-300 leading-snug">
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
                  Demo trading is enabled by default. Switching to Real mode requires explicit confirmation and your authorized Real Deriv API token.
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
