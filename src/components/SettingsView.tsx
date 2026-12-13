import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  CandlestickChart as ChartIcon,
  Check,
  CheckCircle2,
  FolderOpen,
  Link2,
  OctagonAlert,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  AutomaticRecoveryConfig,
  BasketExitPolicy,
  EmergencyEquityStopConfig,
  EquityGoalTargetAction,
  EquityKillSwitchConfig,
  EquityKillSwitchTargetType,
  FastProfitProtectionConfig,
  ImmediateHedgeConfig,
  MarketSymbol,
  OrphanHedgeAction,
  PivotEngulfingConfig,
  PivotTimeframe,
  RecoveryLossTriggerMode,
  RecoveryLotSizingMode,
  RecoveryOrphanAction,
  StopLossMethod,
  StrategyTimeframe,
  TakeProfitMethod,
  Timeframe,
  TradingMode,
  TradingSettings,
  TradingStrategy,
  TrendPullbackConfig,
  TrendPullbackLotMode,
} from '../types/trading';
import {
  VALID_PIVOT_TIMEFRAMES,
  VALID_STOP_LOSS_METHODS,
  VALID_STRATEGY_TIMEFRAMES,
  VALID_TAKE_PROFIT_METHODS,
} from '../services/pivotEngulfingStrategy';
import { VALID_LOT_SIZING_MODES } from '../services/trendPullbackStrategy';
import {
  EMERGENCY_EQUITY_STOP_BANNER_TEXT,
  EmergencyEquityStopEvaluation,
  EquityKillSwitchEvaluation,
  PROFIT_TARGET_BANNER_TEXT,
  SL_TP_MAX_PIPS,
  SL_TP_MIN_PIPS,
} from '../services/riskProtection';
import {
  APPROVED_INSTRUMENT_BASES,
  APPROVED_INSTRUMENT_METADATA,
  classifyMarketAvailability,
  isApprovedInstrumentSymbol,
  symbolsMatchCanonical,
} from '../services/instrumentUniverse';
import {
  DEFAULT_ADVERSE_TRIGGER_PIPS_BY_BASE,
  MAX_HEDGES_PER_POSITION_CAP,
  MAX_HEDGE_RATIO,
  MAX_HEDGE_RETRY_LIMIT,
  MIN_HEDGE_RATIO,
  OBSERVATION_MAX_SECONDS,
  OBSERVATION_MIN_SECONDS,
  VALID_BASKET_EXIT_POLICIES,
  VALID_ORPHAN_HEDGE_ACTIONS,
} from '../services/immediateHedgeManager';
import {
  RECOVERY_MAX_BATCHES_CAP,
  RECOVERY_MAX_TRADES_PER_BATCH,
  RECOVERY_MIN_BATCHES,
  RECOVERY_MIN_TRADES_PER_BATCH,
  VALID_RECOVERY_LOT_MODES,
  VALID_RECOVERY_ORPHAN_ACTIONS,
  VALID_RECOVERY_TRIGGER_MODES,
} from '../services/automaticRecoveryManager';

interface SettingsViewProps {
  settings: TradingSettings;
  pivotEngulfing: PivotEngulfingConfig;
  pivotValidationErrors: Record<string, string>;
  trendPullback: TrendPullbackConfig;
  trendPullbackValidationErrors: Record<string, string>;
  slTpValidationErrors: { takeProfitPips?: string; stopLossPips?: string };
  equityKillSwitch: EquityKillSwitchConfig;
  killSwitchEvaluation: EquityKillSwitchEvaluation;
  killSwitchValidationErrors: { targetType?: string; targetAmount?: string; targetAction?: string };
  emergencyEquityStop: EmergencyEquityStopConfig;
  emergencyEquityStopEvaluation: EmergencyEquityStopEvaluation;
  emergencyEquityStopValidationErrors: { stopBelowEquity?: string };
  fastProfitProtection: FastProfitProtectionConfig;
  fastProfitValidationErrors: {
    quickProfitPips?: string;
    trailingActivationPips?: string;
    trailingDistancePips?: string;
    breakEvenActivationPips?: string;
  };
  immediateHedge: ImmediateHedgeConfig;
  immediateHedgeValidationErrors: Record<string, string>;
  automaticRecovery: AutomaticRecoveryConfig;
  automaticRecoveryValidationErrors: Record<string, string>;
  mt5TerminalPath: string;
  bridgeConnected: boolean;
  connectedBrokerCompany?: string;
  connectedBrokerServer?: string;
  marginMode?: string;
  accountCurrency: string;
  manualLots: number;
  selectedSymbol: string;
  scannerEnabled: boolean;
  markets: MarketSymbol[];
  accountMode: 'DEMO' | 'REAL';
  hasUnsavedChanges: boolean;
  isSaving: boolean;
  lastSavedAt: string | null;
  saveError: string | null;
  onUpdateSettings: <K extends keyof TradingSettings>(key: K, value: TradingSettings[K]) => void;
  onUpdatePivotEngulfing: <K extends keyof PivotEngulfingConfig>(
    key: K,
    value: PivotEngulfingConfig[K]
  ) => void;
  onUpdateTrendPullback: <K extends keyof TrendPullbackConfig>(
    key: K,
    value: TrendPullbackConfig[K]
  ) => void;
  onUpdateKillSwitch: <K extends keyof EquityKillSwitchConfig>(
    key: K,
    value: EquityKillSwitchConfig[K]
  ) => void;
  onUpdateKillSwitchAndRearm: (
    patch: Partial<Pick<EquityKillSwitchConfig, 'enabled' | 'targetType' | 'targetAmount' | 'targetAction'>> & {
      rearm?: boolean;
      resetBaseline?: boolean;
    },
    resumeAutoTrade?: boolean
  ) => void;
  onUpdateEmergencyEquityStop: <K extends keyof EmergencyEquityStopConfig>(
    key: K,
    value: EmergencyEquityStopConfig[K]
  ) => void;
  onResetEmergencyEquityStop: () => void;
  onUpdateFastProfitProtection: <K extends keyof FastProfitProtectionConfig>(
    key: K,
    value: FastProfitProtectionConfig[K]
  ) => void;
  onUpdateImmediateHedge: <K extends keyof ImmediateHedgeConfig>(
    key: K,
    value: ImmediateHedgeConfig[K]
  ) => void;
  onResetImmediateHedgeDefaults: () => void;
  onUpdateAutomaticRecovery: <K extends keyof AutomaticRecoveryConfig>(
    key: K,
    value: AutomaticRecoveryConfig[K]
  ) => void;
  onResetAutomaticRecoveryDefaults: () => void;
  onConfirmResetKillSwitch: () => void;
  onUpdateMt5TerminalPath: (path: string) => void;
  onBrowseTerminalPath: () => void;
  onOpenBrokerWizard: () => void;
  onResetPivotDefaults: () => void;
  onResetTrendPullbackDefaults: () => void;
  onApplyTrendPullbackEaPreset: () => void;
  onChangeManualLots: (lots: number) => void;
  onSelectSymbol: (symbol: string) => void;
  onToggleScanner: (enabled: boolean) => void;
  onToggleMarketEnabled: (symbol: string) => void;
  onRequestAccountMode: (mode: 'DEMO' | 'REAL') => void;
  onSaveSettings: () => void;
  onResetDefaults: () => void;
}

const SL_METHOD_LABELS: Record<StopLossMethod, string> = {
  ATR_STRUCTURE: 'Candle Structure + ATR Buffer',
  ATR_MULTIPLIER: 'ATR Multiplier',
  FIXED_PIPS: 'Fixed Pips',
  PIVOT_LEVEL: 'Nearest Pivot + ATR Buffer',
};

const TP_METHOD_LABELS: Record<TakeProfitMethod, string> = {
  PIVOT_RR: 'Pivot-Snapped Reward:Risk',
  FIXED_RR: 'Fixed Reward:Risk Multiple',
  FIXED_PIPS: 'Fixed Pips',
  PIVOT_LEVEL: 'Next Structural Pivot Level',
};

const BASKET_EXIT_LABELS: Record<BasketExitPolicy, string> = {
  CLOSE_ALL: 'Close Both Original & Hedge Together',
  CLOSE_ORIGINAL_FIRST: 'Close Original First, Then Hedge',
  CLOSE_HEDGE_FIRST: 'Close Hedge First, Then Original',
};

const ORPHAN_HEDGE_LABELS: Record<OrphanHedgeAction, string> = {
  CLOSE_IMMEDIATELY: 'Close Orphan Hedge Immediately',
  KEEP_OPEN: 'Keep Open (Standard Protection)',
};

function formatSavedTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  pivotEngulfing,
  pivotValidationErrors,
  trendPullback,
  trendPullbackValidationErrors,
  slTpValidationErrors,
  equityKillSwitch,
  killSwitchEvaluation,
  killSwitchValidationErrors,
  emergencyEquityStop,
  emergencyEquityStopEvaluation,
  emergencyEquityStopValidationErrors,
  fastProfitProtection,
  fastProfitValidationErrors,
  immediateHedge,
  immediateHedgeValidationErrors,
  automaticRecovery,
  automaticRecoveryValidationErrors,
  mt5TerminalPath,
  bridgeConnected,
  connectedBrokerCompany,
  connectedBrokerServer,
  marginMode,
  accountCurrency,
  manualLots,
  selectedSymbol,
  scannerEnabled,
  markets,
  accountMode,
  hasUnsavedChanges,
  isSaving,
  lastSavedAt,
  saveError,
  onUpdateSettings,
  onUpdatePivotEngulfing,
  onUpdateTrendPullback,
  onUpdateKillSwitch,
  onUpdateKillSwitchAndRearm,
  onUpdateEmergencyEquityStop,
  onResetEmergencyEquityStop,
  onUpdateFastProfitProtection,
  onUpdateImmediateHedge,
  onResetImmediateHedgeDefaults,
  onUpdateAutomaticRecovery,
  onResetAutomaticRecoveryDefaults,
  onConfirmResetKillSwitch,
  onUpdateMt5TerminalPath,
  onBrowseTerminalPath,
  onOpenBrokerWizard,
  onResetPivotDefaults,
  onResetTrendPullbackDefaults,
  onApplyTrendPullbackEaPreset,
  onChangeManualLots,
  onSelectSymbol,
  onToggleScanner,
  onToggleMarketEnabled,
  onRequestAccountMode,
  onSaveSettings,
  onResetDefaults,
}) => {
  const [confirmKillResetOpen, setConfirmKillResetOpen] = useState(false);
  const savedTimeText = formatSavedTime(lastSavedAt);
  const validationErrorList = [
    ...Object.values(slTpValidationErrors).filter((v): v is string => Boolean(v)),
    ...Object.values(killSwitchValidationErrors).filter((v): v is string => Boolean(v)),
    ...Object.values(emergencyEquityStopValidationErrors).filter((v): v is string => Boolean(v)),
    ...Object.values(fastProfitValidationErrors).filter((v): v is string => Boolean(v)),
    ...Object.values(pivotValidationErrors).filter((v): v is string => Boolean(v)),
    ...Object.values(trendPullbackValidationErrors).filter((v): v is string => Boolean(v)),
    ...Object.values(immediateHedgeValidationErrors).filter((v): v is string => Boolean(v)),
    ...Object.values(automaticRecoveryValidationErrors).filter((v): v is string => Boolean(v)),
  ];
  const hasValidationErrors = validationErrorList.length > 0;
  const isPivotStrategySelected = settings.strategy === 'Pivot Engulfing';
  const isTrendPullbackSelected = settings.strategy === 'Trend-Pullback Confluence';

  const formatMoney = (val: number | null) =>
    val === null ? 'Unavailable' : `${val.toFixed(2)} ${accountCurrency}`;

  const approvedMarkets = APPROVED_INSTRUMENT_BASES.map((base) => {
    const matched = markets.find((m) => symbolsMatchCanonical(m.symbol, base));
    const fallbackReason = `Unavailable: ${base} not found on connected MT5 terminal`;
    const availability = classifyMarketAvailability(
      matched ?? {
        symbol: base,
        tradable: false,
        availabilityStatus: 'MISSING',
        untradableReason: fallbackReason,
      }
    );
    return {
      base,
      symbol: matched?.symbol ?? APPROVED_INSTRUMENT_METADATA[base].defaultSymbol,
      tradable: matched ? matched.tradable !== false : false,
      enabled: matched ? matched.enabled !== false : false,
      untradableReason: matched?.untradableReason ?? fallbackReason,
      availabilityStatus: availability.status,
      shortLabel: availability.shortLabel,
      detail: availability.detail,
      foundOnBroker: availability.foundOnBroker,
    };
  });
  const nonTradableDiagnostics = approvedMarkets.filter((m) => !m.tradable);

  const togglePivotTradingSymbol = (sym: string) => {
    if (!isApprovedInstrumentSymbol(sym)) return;
    const exists = pivotEngulfing.tradingSymbols.some((s) => symbolsMatchCanonical(s, sym));
    const next = exists
      ? pivotEngulfing.tradingSymbols.filter((s) => !symbolsMatchCanonical(s, sym))
      : [...pivotEngulfing.tradingSymbols, sym];
    onUpdatePivotEngulfing('tradingSymbols', next);
  };

  const toggleTrendPullbackSymbol = (sym: string) => {
    if (!isApprovedInstrumentSymbol(sym)) return;
    const exists = trendPullback.tradingSymbols.some((s) => symbolsMatchCanonical(s, sym));
    const next = exists
      ? trendPullback.tradingSymbols.filter((s) => !symbolsMatchCanonical(s, sym))
      : [...trendPullback.tradingSymbols, sym];
    onUpdateTrendPullback('tradingSymbols', next);
  };

  const numValue = (raw: string, fallback = 0): number => {
    if (raw.trim() === '') return fallback;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : fallback;
  };

  const inputClass = (field?: string) =>
    `bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
      field && pivotValidationErrors[field]
        ? 'border-rose-500 focus:border-rose-400'
        : 'border-[#2f3d54] focus:border-amber-400'
    }`;

  const tpInputClass = (field?: string) =>
    `bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
      field && trendPullbackValidationErrors[field]
        ? 'border-rose-500 focus:border-rose-400'
        : 'border-[#2f3d54] focus:border-amber-400'
    }`;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Persistent Save Status & Actions Bar */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          {saveError ? (
            <span className="inline-flex items-center gap-1.5 text-rose-300 font-medium" role="alert">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>Failed to save settings: {saveError}</span>
            </span>
          ) : hasValidationErrors ? (
            <span className="inline-flex items-center gap-1.5 text-rose-300 font-medium" role="alert">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>Invalid configuration: {validationErrorList[0]}</span>
            </span>
          ) : isSaving ? (
            <span className="inline-flex items-center gap-1.5 text-sky-300 font-medium">
              <Save className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Saving settings...</span>
            </span>
          ) : hasUnsavedChanges ? (
            <span className="inline-flex items-center gap-1.5 text-amber-300 font-medium">
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Unsaved Changes</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Settings Saved{savedTimeText ? ` (${savedTimeText})` : ''}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-xs text-slate-200 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            onClick={onSaveSettings}
            disabled={!hasUnsavedChanges || isSaving || hasValidationErrors}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded text-xs font-semibold border transition-colors ${
              !hasUnsavedChanges || isSaving || hasValidationErrors
                ? 'bg-[#1b2433] border-[#2b374d] text-slate-500 cursor-not-allowed'
                : 'bg-emerald-600 hover:bg-emerald-500 border-emerald-400/60 text-white cursor-pointer shadow-sm'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>
      </div>

      {/* Universal MT5 Broker & Terminal Connection Configuration */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2.5">
            <Link2 className={`w-4 h-4 ${bridgeConnected ? 'text-emerald-400' : 'text-amber-400'}`} />
            <h2 className="text-sm font-semibold text-white">
              Universal MT5 Broker &amp; Terminal Connection
            </h2>
            <span className="text-[11px] font-mono-num text-slate-300">
              {bridgeConnected
                ? `${connectedBrokerCompany || 'MT5 Broker'} · ${connectedBrokerServer || 'Live'} (${accountCurrency}${marginMode && marginMode !== 'UNKNOWN' ? ` · ${marginMode}` : ''})`
                : 'Auto-Detect / Manual Terminal Path'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenBrokerWizard}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Open Terminal Selector</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 text-xs">
          <label className="flex-1 flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Selected MetaTrader 5 Terminal Executable (<code className="text-amber-300">terminal64.exe</code>)
            </span>
            <input
              type="text"
              aria-label="Selected MT5 Terminal Executable Path"
              value={mt5TerminalPath}
              onChange={(e) => onUpdateMt5TerminalPath(e.target.value)}
              placeholder="Auto-detect installed MT5 (Exness, IC Markets, Pepperstone, XM, Tickmill, etc.)"
              className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white font-mono-num focus:outline-none focus:border-amber-400"
            />
          </label>
          <div className="flex items-end gap-2 pt-4">
            <button
              type="button"
              onClick={onBrowseTerminalPath}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-xs font-medium text-slate-200 cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
              <span>Browse...</span>
            </button>
            {mt5TerminalPath && (
              <button
                type="button"
                onClick={() => onUpdateMt5TerminalPath('')}
                className="px-3 py-2 rounded bg-[#151d2b] hover:bg-[#232e42] border border-[#32425c] text-xs text-slate-300 cursor-pointer"
              >
                Auto-Detect
              </button>
            )}
          </div>
        </div>
        <p className="text-[11px] text-slate-400">
          Works with any Windows MetaTrader 5 terminal (Exness, IC Markets, Pepperstone, XM, Tickmill, etc.), any DEMO or REAL balance, any account currency, and Hedging or Netting accounts. Symbol suffixes, digits, filling modes, and tick values are read automatically from your connected broker.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Existing Risk & Execution Parameters (Preserved) */}
        <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-[#253145] pb-2.5">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-white">Strategy &amp; Risk Configuration</h2>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Trading Mode</span>
              <select
                value={settings.tradingMode}
                onChange={(e) => onUpdateSettings('tradingMode', e.target.value as TradingMode)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-emerald-400 font-medium focus:outline-none focus:border-amber-400"
              >
                <option value="Live Trading">Live Trading</option>
                <option value="Demo Simulation">Demo Simulation</option>
                <option value="Conservative">Conservative</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Strategy Engine</span>
              <select
                aria-label="Strategy Engine"
                value={settings.strategy}
                onChange={(e) => onUpdateSettings('strategy', e.target.value as TradingStrategy)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white focus:outline-none focus:border-amber-400"
              >
                <option value="Trend-Pullback Confluence">Trend-Pullback Confluence (EA Strategy)</option>
                <option value="Confluence">Confluence</option>
                <option value="EMA Cross">EMA Cross</option>
                <option value="Breakout">Breakout</option>
                <option value="Scalping">Scalping</option>
                <option value="Pivot Engulfing">Pivot Engulfing (Chart Strategy)</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Chart Timeframe</span>
              <select
                value={settings.timeframe}
                onChange={(e) => onUpdateSettings('timeframe', e.target.value as Timeframe)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white focus:outline-none focus:border-amber-400"
              >
                {VALID_STRATEGY_TIMEFRAMES.map((tf) => (
                  <option key={tf} value={tf}>{tf}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Risk Per Trade</span>
              <select
                value={settings.riskPerTrade}
                onChange={(e) => onUpdateSettings('riskPerTrade', e.target.value)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white font-mono-num focus:outline-none focus:border-amber-400"
              >
                {['0.5%', '1%', '2%', '3%', '5%'].map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Lot Size</span>
              <select
                aria-label="Default lot size"
                value={manualLots}
                onChange={(e) => onChangeManualLots(Number(e.target.value))}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white font-mono-num focus:outline-none focus:border-amber-400"
              >
                {Array.from(new Set([0.01, 0.05, 0.1, 0.25, 0.5, 1, Number(manualLots.toFixed(2))]))
                  .sort((a, b) => a - b)
                  .map((lot) => (
                    <option key={lot} value={lot}>{lot.toFixed(2)}</option>
                  ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Account Mode Preference</span>
              <select
                aria-label="Account mode preference"
                value={accountMode}
                onChange={(e) => onRequestAccountMode(e.target.value as 'DEMO' | 'REAL')}
                className={`bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 font-semibold focus:outline-none focus:border-amber-400 ${
                  accountMode === 'REAL' ? 'text-rose-400' : 'text-sky-300'
                }`}
              >
                <option value="DEMO">DEMO (Safe Default)</option>
                <option value="REAL">REAL (Requires Confirmation)</option>
              </select>
            </label>

            <div className="sm:col-span-2 bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-200 font-semibold">
                  Order Take Profit &amp; Stop Loss ({SL_TP_MIN_PIPS}–{SL_TP_MAX_PIPS} pips)
                </span>
                <button
                  type="button"
                  aria-label="Enable Take Profit Toggle"
                  onClick={() => onUpdateSettings('enableTakeProfit', !settings.enableTakeProfit)}
                  className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                    settings.enableTakeProfit
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                      : 'bg-slate-800 border-slate-600 text-slate-300'
                  }`}
                >
                  Enable Take Profit: {settings.enableTakeProfit ? 'ON' : 'OFF (No TP)'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-slate-300 font-medium">
                    Take Profit (pips){!settings.enableTakeProfit ? ' — Disabled' : ''}
                  </span>
                  <input
                    aria-label="Take Profit (pips)"
                    type="number"
                    min={SL_TP_MIN_PIPS}
                    max={SL_TP_MAX_PIPS}
                    step={1}
                    disabled={!settings.enableTakeProfit}
                    value={settings.takeProfitPips}
                    onChange={(e) =>
                      onUpdateSettings('takeProfitPips', numValue(e.target.value, 0))
                    }
                    className={`bg-[#0e141e] border rounded px-3 py-1.5 font-mono-num focus:outline-none ${
                      !settings.enableTakeProfit
                        ? 'border-[#253145] text-slate-500 cursor-not-allowed'
                        : slTpValidationErrors.takeProfitPips
                        ? 'border-rose-500 text-white focus:border-rose-400'
                        : 'border-[#2f3d54] text-white focus:border-amber-400'
                    }`}
                  />
                  {settings.enableTakeProfit && slTpValidationErrors.takeProfitPips ? (
                    <span className="text-[10px] text-rose-400">
                      {slTpValidationErrors.takeProfitPips}
                    </span>
                  ) : !settings.enableTakeProfit ? (
                    <span className="text-[10px] text-slate-400">
                      TP disabled — new orders execute without Take Profit (tp = 0).
                    </span>
                  ) : null}
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-slate-300 font-medium">Stop Loss (pips)</span>
                  <input
                    aria-label="Stop Loss (pips)"
                    type="number"
                    min={SL_TP_MIN_PIPS}
                    max={SL_TP_MAX_PIPS}
                    step={1}
                    value={settings.stopLossPips}
                    onChange={(e) =>
                      onUpdateSettings('stopLossPips', numValue(e.target.value, 0))
                    }
                    className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                      slTpValidationErrors.stopLossPips
                        ? 'border-rose-500 focus:border-rose-400'
                        : 'border-[#2f3d54] focus:border-amber-400'
                    }`}
                  />
                  {slTpValidationErrors.stopLossPips && (
                    <span className="text-[10px] text-rose-400">
                      {slTpValidationErrors.stopLossPips}
                    </span>
                  )}
                </label>
              </div>
              <span className="text-[10px] text-slate-400">
                Applies to new orders only. Existing open positions remain under normal SL/TP management.
              </span>
            </div>
          </div>
        </div>

        {/* Filters & Guardrails (Preserved) */}
        <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-4">
          <div className="flex items-center gap-2 border-b border-[#253145] pb-2.5">
            <Wrench className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Market Scope &amp; Safety Filters</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Allowed Trading Universe</span>
              <select
                value="Forex & Gold Only"
                onChange={(e) => onUpdateSettings('symbolScope', e.target.value)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white focus:outline-none focus:border-amber-400"
              >
                <option value="Forex & Gold Only">
                  Approved {APPROVED_INSTRUMENT_BASES.length} Pairs (FX, Gold &amp; Crypto)
                </option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Active Chart Symbol</span>
              <select
                aria-label="Active chart symbol"
                value={selectedSymbol}
                onChange={(e) => onSelectSymbol(e.target.value)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-amber-300 font-semibold focus:outline-none focus:border-amber-400"
              >
                {approvedMarkets.map((m) => (
                  <option key={m.base} value={m.symbol}>
                    {m.symbol}{!m.tradable ? ` (${m.shortLabel})` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Max Open Trades</span>
              <select
                value={settings.maxOpenTrades}
                onChange={(e) => onUpdateSettings('maxOpenTrades', Number(e.target.value))}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white font-mono-num focus:outline-none focus:border-amber-400"
              >
                {[2, 3, 5, 8, 10, 15].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Max Daily Loss Guardrail</span>
              <select
                value={settings.maxDailyLoss}
                onChange={(e) => onUpdateSettings('maxDailyLoss', e.target.value)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white font-mono-num focus:outline-none focus:border-amber-400"
              >
                {['-2%', '-5%', '-10%', '-15%'].map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-2.5 pt-2 border-t border-[#253145]">
            {[
              { key: 'useTrendFilter' as const, label: 'Use Trend Filter (SMA/EMA 200)' },
              { key: 'useVolumeFilter' as const, label: 'Use Volume Filter' },
              { key: 'enableNewsFilter' as const, label: 'Enable News Filter' },
            ].map(({ key, label }) => {
              const checked = settings[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onUpdateSettings(key, !checked)}
                  className="flex items-center gap-2.5 text-left text-xs text-slate-200 hover:text-white cursor-pointer"
                >
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                      checked
                        ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                        : 'bg-[#0e141e] border-[#384863] text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3 stroke-[3]" />
                  </span>
                  <span>{label}</span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onToggleScanner(!scannerEnabled)}
              className="flex items-center gap-2.5 text-left text-xs text-slate-200 hover:text-white cursor-pointer"
            >
              <span
                className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                  scannerEnabled
                    ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                    : 'bg-[#0e141e] border-[#384863] text-transparent'
                }`}
              >
                <Check className="w-3 h-3 stroke-[3]" />
              </span>
              <span>Enable Market Scanner Auto-Evaluation</span>
            </button>
          </div>

          <div className="flex flex-col gap-1.5 pt-2 border-t border-[#253145]">
            <span className="text-xs font-medium text-slate-300">
              Enabled Scanner Markets (Approved {APPROVED_INSTRUMENT_BASES.length} Pairs)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {approvedMarkets.map((m) => {
                const enabled = m.enabled && m.tradable;
                return (
                  <button
                    key={m.base}
                    type="button"
                    disabled={!m.tradable}
                    title={!m.tradable ? m.detail : undefined}
                    onClick={() => onToggleMarketEnabled(m.symbol)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono-num border transition-colors ${
                      !m.tradable
                        ? m.foundOnBroker
                          ? 'bg-amber-950/30 border-amber-500/40 text-amber-200 cursor-not-allowed'
                          : 'bg-rose-950/30 border-rose-500/40 text-rose-300 cursor-not-allowed'
                        : enabled
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 cursor-pointer'
                        : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500 cursor-pointer'
                    }`}
                  >
                    {m.symbol}{!m.tradable ? ` (${m.shortLabel})` : ''}
                  </button>
                );
              })}
            </div>
            {nonTradableDiagnostics.length > 0 && (
              <div className="mt-1 rounded bg-[#0e141e] border border-[#2c3a52] px-2.5 py-2 text-[11px] text-slate-300 space-y-0.5">
                <div className="font-semibold text-amber-300">Symbol Availability Diagnostics</div>
                {nonTradableDiagnostics.map((m) => (
                  <div key={`diag-scan-${m.base}`} className="flex items-start gap-1.5">
                    <span className="font-mono-num font-semibold text-white shrink-0">{m.symbol}:</span>
                    <span className="text-slate-300">{m.detail}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="mt-auto flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded px-3 py-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              Settings auto-save after changes and persist locally across restarts. Auto Trade always starts OFF for safety.
            </span>
          </div>
        </div>
      </div>

      {/* Feature 1: Configurable Equity Goal & Profit Target Management (Never permanently locks trading) */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2.5">
            <ShieldAlert
              className={`w-4 h-4 ${
                equityKillSwitch.triggered
                  ? 'text-amber-400'
                  : equityKillSwitch.enabled
                  ? 'text-emerald-400'
                  : 'text-slate-400'
              }`}
            />
            <h2 className="text-sm font-semibold text-white">
              Account Equity Goal &amp; Profit Target Management
            </h2>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                equityKillSwitch.triggered
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : equityKillSwitch.enabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-400'
              }`}
            >
              {equityKillSwitch.triggered
                ? 'TARGET REACHED – READY TO UPDATE / RESUME'
                : equityKillSwitch.enabled
                ? 'ARMED & MONITORING'
                : 'DISABLED'}
            </span>
          </div>

          <button
            type="button"
            aria-label="Enable Equity Kill-Switch Toggle"
            onClick={() => onUpdateKillSwitch('enabled', !equityKillSwitch.enabled)}
            className={`px-3 py-1 rounded border text-xs font-semibold transition-colors cursor-pointer ${
              equityKillSwitch.enabled
                ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                : 'bg-[#0e141e] border-[#32425c] text-slate-300 hover:text-white'
            }`}
          >
            Equity Goal: {equityKillSwitch.enabled ? 'ON' : 'OFF'}
          </button>
        </div>

        {equityKillSwitch.triggered && (
          <div
            role="alert"
            className="bg-amber-950/60 border border-amber-500/60 rounded p-3 flex flex-col gap-2.5 text-xs text-amber-100"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-amber-300">
                <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{PROFIT_TARGET_BANNER_TEXT}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const currentEq = killSwitchEvaluation.currentEquity;
                    const bumpAmount =
                      equityKillSwitch.targetType === 'ACCOUNT_EQUITY' &&
                      currentEq !== null &&
                      equityKillSwitch.targetAmount <= currentEq
                        ? Number((currentEq + 100).toFixed(2))
                        : equityKillSwitch.targetAmount;
                    onUpdateKillSwitchAndRearm(
                      {
                        enabled: true,
                        targetAmount: bumpAmount,
                        rearm: true,
                        resetBaseline: true,
                      },
                      true
                    );
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Set New Target &amp; Resume Auto Trade</span>
                </button>
                {!confirmKillResetOpen && (
                  <button
                    type="button"
                    onClick={() => setConfirmKillResetOpen(true)}
                    className="px-3 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-slate-100 font-semibold cursor-pointer"
                  >
                    Reset Target Only...
                  </button>
                )}
              </div>
            </div>
            <div className="text-[11px] text-amber-200 flex flex-wrap gap-4 font-mono-num">
              <span>
                Reached At:{' '}
                {equityKillSwitch.triggeredAt
                  ? new Date(equityKillSwitch.triggeredAt).toLocaleString()
                  : 'Recorded'}
              </span>
              <span>
                Equity at Target:{' '}
                {equityKillSwitch.triggeredEquity !== null
                  ? `${equityKillSwitch.triggeredEquity.toFixed(2)} ${accountCurrency}`
                  : '—'}
              </span>
              <span>
                Action Executed:{' '}
                {equityKillSwitch.targetAction === 'CLOSE_BOT_POSITIONS'
                  ? 'Closed bot-managed positions & paused Auto Trade'
                  : 'Paused new Auto Trade entries'}
              </span>
            </div>
            <p className="text-[11px] text-amber-200/90">
              You can edit the target amount below (raise or lower it), change the target type or action, disable the Equity Goal, or click <strong>Set New Target &amp; Resume Auto Trade</strong> at any time without reinstalling.
            </p>

            {confirmKillResetOpen && (
              <div className="mt-1 p-2.5 rounded bg-[#0e141e] border border-amber-500/50 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-200">
                  Reset the profit baseline to current equity and clear the reached state while keeping Auto-Trade OFF?
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmKillResetOpen(false)}
                    className="px-2.5 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] text-slate-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onConfirmResetKillSwitch();
                      setConfirmKillResetOpen(false);
                    }}
                    className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                  >
                    Confirm Reset Baseline
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Target Type</span>
            <select
              aria-label="Kill-Switch Target Type"
              value={equityKillSwitch.targetType}
              onChange={(e) =>
                onUpdateKillSwitch('targetType', e.target.value as EquityKillSwitchTargetType)
              }
              className={`bg-[#0e141e] border rounded px-3 py-2 text-white focus:outline-none ${
                killSwitchValidationErrors.targetType
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            >
              <option value="ACCOUNT_EQUITY">Account Equity Target</option>
              <option value="PROFIT_TARGET">Profit Target (Above Baseline)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              {equityKillSwitch.targetType === 'ACCOUNT_EQUITY'
                ? `Target Equity (${accountCurrency})`
                : `Target Profit (${accountCurrency})`}
            </span>
            <input
              aria-label="Kill-Switch Target Amount"
              type="number"
              min={0.01}
              step="0.01"
              value={equityKillSwitch.targetAmount}
              onChange={(e) =>
                onUpdateKillSwitch('targetAmount', numValue(e.target.value, 0))
              }
              className={`bg-[#0e141e] border rounded px-3 py-2 text-white font-mono-num focus:outline-none ${
                killSwitchValidationErrors.targetAmount
                  ? 'border-rose-500 focus:border-rose-400'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {killSwitchValidationErrors.targetAmount && (
              <span className="text-[10px] text-rose-400">
                {killSwitchValidationErrors.targetAmount}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">When Target Is Reached</span>
            <select
              aria-label="Equity Goal Target Action"
              value={equityKillSwitch.targetAction ?? 'PAUSE_NEW_ENTRIES'}
              onChange={(e) =>
                onUpdateKillSwitch('targetAction', e.target.value as EquityGoalTargetAction)
              }
              className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white focus:outline-none focus:border-amber-400"
            >
              <option value="PAUSE_NEW_ENTRIES">Pause New Entries Only</option>
              <option value="CLOSE_BOT_POSITIONS">Close Bot Positions &amp; Pause</option>
            </select>
          </label>

          <div className="grid grid-cols-3 gap-2 bg-[#0e141e]/80 border border-[#253145] rounded px-3 py-2">
            <div className="flex flex-col justify-center">
              <span className="text-[10px] text-slate-400">Current Eq</span>
              <span className="font-mono-num font-bold text-white">
                {formatMoney(killSwitchEvaluation.currentEquity)}
              </span>
            </div>
            <div className="flex flex-col justify-center">
              <span className="text-[10px] text-slate-400">Target</span>
              <span className="font-mono-num font-bold text-amber-300">
                {equityKillSwitch.targetType === 'ACCOUNT_EQUITY'
                  ? formatMoney(equityKillSwitch.targetAmount)
                  : `${equityKillSwitch.targetAmount.toFixed(2)} ${accountCurrency}`}
              </span>
              {equityKillSwitch.targetType === 'PROFIT_TARGET' && (
                <span className="text-[9px] font-mono-num text-slate-400">
                  Base:{' '}
                  {killSwitchEvaluation.baselineEquity !== null
                    ? killSwitchEvaluation.baselineEquity.toFixed(2)
                    : equityKillSwitch.enabled
                    ? 'Pending'
                    : 'On Arm'}
                </span>
              )}
            </div>
            <div className="flex flex-col justify-center">
              <span className="text-[10px] text-slate-400">Remaining</span>
              <span className="font-mono-num font-bold text-emerald-300">
                {formatMoney(killSwitchEvaluation.remainingAmount)}
              </span>
            </div>
          </div>
        </div>
        <p className="text-[11px] text-slate-400">
          Supports arbitrary targets in any broker currency. Reaching a target executes your selected action, notifies you clearly, and always allows entering another target or resuming Auto Trade immediately.
        </p>
      </div>

      {/* Separate Risk Feature: Configurable Emergency Equity Stop (Drawdown Floor) */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2.5">
            <OctagonAlert
              className={`w-4 h-4 ${
                emergencyEquityStop.triggered
                  ? 'text-rose-400'
                  : emergencyEquityStop.enabled
                  ? 'text-amber-400'
                  : 'text-slate-400'
              }`}
            />
            <h2 className="text-sm font-semibold text-white">
              Emergency Equity Stop (Account Protection Floor)
            </h2>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                emergencyEquityStop.triggered
                  ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                  : emergencyEquityStop.enabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-400'
              }`}
            >
              {emergencyEquityStop.triggered
                ? 'TRIGGERED – AUTO TRADE HALTED'
                : emergencyEquityStop.enabled
                ? 'ARMED & MONITORING'
                : 'DISABLED'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {emergencyEquityStop.triggered && (
              <button
                type="button"
                onClick={onResetEmergencyEquityStop}
                className="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
              >
                Reset Emergency Stop
              </button>
            )}
            <button
              type="button"
              aria-label="Enable Emergency Equity Stop Toggle"
              onClick={() => onUpdateEmergencyEquityStop('enabled', !emergencyEquityStop.enabled)}
              className={`px-3 py-1 rounded border text-xs font-semibold cursor-pointer transition-colors ${
                emergencyEquityStop.enabled
                  ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-300 hover:text-white'
              }`}
            >
              Emergency Floor: {emergencyEquityStop.enabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {emergencyEquityStop.triggered && (
          <div className="bg-rose-950/70 border border-rose-500/50 rounded p-2.5 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              {emergencyEquityStop.triggeredReason || EMERGENCY_EQUITY_STOP_BANNER_TEXT}
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Stop Auto Trade If Equity Falls To / Below ({accountCurrency})
            </span>
            <input
              aria-label="Emergency Equity Stop Floor"
              type="number"
              min={0}
              step="0.01"
              value={emergencyEquityStop.stopBelowEquity}
              onChange={(e) =>
                onUpdateEmergencyEquityStop('stopBelowEquity', numValue(e.target.value, 0))
              }
              className={`bg-[#0e141e] border rounded px-3 py-2 text-white font-mono-num focus:outline-none ${
                emergencyEquityStopValidationErrors.stopBelowEquity
                  ? 'border-rose-500 focus:border-rose-400'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {emergencyEquityStopValidationErrors.stopBelowEquity && (
              <span className="text-[10px] text-rose-400">
                {emergencyEquityStopValidationErrors.stopBelowEquity}
              </span>
            )}
          </label>

          <div className="md:col-span-2 grid grid-cols-2 gap-3 bg-[#0e141e]/80 border border-[#253145] rounded px-3 py-2">
            <div className="flex flex-col justify-center">
              <span className="text-[10px] text-slate-400">Current Monitored Equity</span>
              <span className="font-mono-num font-bold text-white">
                {formatMoney(emergencyEquityStopEvaluation.currentEquity)}
              </span>
            </div>
            <div className="flex flex-col justify-center">
              <span className="text-[10px] text-slate-400">Emergency Equity Floor</span>
              <span className="font-mono-num font-bold text-rose-300">
                {emergencyEquityStop.stopBelowEquity.toFixed(2)} {accountCurrency}
              </span>
            </div>
          </div>
        </div>
        <p className="text-[11px] text-slate-400">
          Separate from your profit Equity Goal: halts Auto Trade immediately if live equity drops at or below your drawdown safety floor.
        </p>
      </div>

      {/* Fast Profit Protection (Quick Take Profit, Trailing Profit Protection, Break-Even) */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2.5">
            <Zap className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Fast Profit Protection</h2>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                fastProfitProtection.enableQuickTakeProfit ||
                fastProfitProtection.enableTrailingProfit ||
                fastProfitProtection.enableBreakEven
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-400'
              }`}
            >
              {fastProfitProtection.enableQuickTakeProfit ||
              fastProfitProtection.enableTrailingProfit ||
              fastProfitProtection.enableBreakEven
                ? 'ACTIVE ON BUY & SELL POSITIONS'
                : 'DISABLED'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-xs">
          {/* 1. Quick Take Profit */}
          <div className="bg-[#0e141e]/75 border border-[#253145] rounded p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white">Quick Take Profit</span>
              <button
                type="button"
                aria-label="Enable Quick Take Profit Toggle"
                onClick={() =>
                  onUpdateFastProfitProtection(
                    'enableQuickTakeProfit',
                    !fastProfitProtection.enableQuickTakeProfit
                  )
                }
                className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  fastProfitProtection.enableQuickTakeProfit
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                    : 'bg-[#151d2b] border-[#32425c] text-slate-300'
                }`}
              >
                {fastProfitProtection.enableQuickTakeProfit ? 'ON' : 'OFF'}
              </button>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-slate-300 font-medium">
                Quick Profit Target ({SL_TP_MIN_PIPS}–{SL_TP_MAX_PIPS} pips)
              </span>
              <input
                aria-label="Quick Profit Target (pips)"
                type="number"
                min={SL_TP_MIN_PIPS}
                max={SL_TP_MAX_PIPS}
                step={1}
                value={fastProfitProtection.quickProfitPips}
                onChange={(e) =>
                  onUpdateFastProfitProtection('quickProfitPips', numValue(e.target.value, 0))
                }
                className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                  fastProfitValidationErrors.quickProfitPips
                    ? 'border-rose-500 focus:border-rose-400'
                    : 'border-[#2f3d54] focus:border-amber-400'
                }`}
              />
              {fastProfitValidationErrors.quickProfitPips && (
                <span className="text-[10px] text-rose-400">
                  {fastProfitValidationErrors.quickProfitPips}
                </span>
              )}
            </label>
            <span className="text-[10px] text-slate-400">
              Closes the full BUY or SELL position immediately once net MT5 floating profit reaches the exact symbol-spec monetary value of the target pips.
            </span>
          </div>

          {/* 2. Trailing Profit Protection */}
          <div className="bg-[#0e141e]/75 border border-[#253145] rounded p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white">Trailing Profit Protection</span>
              <button
                type="button"
                aria-label="Enable Trailing Profit Protection Toggle"
                onClick={() =>
                  onUpdateFastProfitProtection(
                    'enableTrailingProfit',
                    !fastProfitProtection.enableTrailingProfit
                  )
                }
                className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  fastProfitProtection.enableTrailingProfit
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                    : 'bg-[#151d2b] border-[#32425c] text-slate-300'
                }`}
              >
                {fastProfitProtection.enableTrailingProfit ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-slate-300 font-medium">Activation (pips)</span>
                <input
                  aria-label="Trailing Activation Threshold (pips)"
                  type="number"
                  min={SL_TP_MIN_PIPS}
                  max={SL_TP_MAX_PIPS}
                  step={1}
                  value={fastProfitProtection.trailingActivationPips}
                  onChange={(e) =>
                    onUpdateFastProfitProtection('trailingActivationPips', numValue(e.target.value, 0))
                  }
                  className={`bg-[#0e141e] border rounded px-2.5 py-1.5 text-white font-mono-num focus:outline-none ${
                    fastProfitValidationErrors.trailingActivationPips
                      ? 'border-rose-500 focus:border-rose-400'
                      : 'border-[#2f3d54] focus:border-amber-400'
                  }`}
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-300 font-medium">Trailing Dist (pips)</span>
                <input
                  aria-label="Trailing Distance (pips)"
                  type="number"
                  min={SL_TP_MIN_PIPS}
                  max={SL_TP_MAX_PIPS}
                  step={1}
                  value={fastProfitProtection.trailingDistancePips}
                  onChange={(e) =>
                    onUpdateFastProfitProtection('trailingDistancePips', numValue(e.target.value, 0))
                  }
                  className={`bg-[#0e141e] border rounded px-2.5 py-1.5 text-white font-mono-num focus:outline-none ${
                    fastProfitValidationErrors.trailingDistancePips
                      ? 'border-rose-500 focus:border-rose-400'
                      : 'border-[#2f3d54] focus:border-amber-400'
                  }`}
                />
              </label>
            </div>
            {(fastProfitValidationErrors.trailingActivationPips ||
              fastProfitValidationErrors.trailingDistancePips) && (
              <span className="text-[10px] text-rose-400">
                {fastProfitValidationErrors.trailingActivationPips ||
                  fastProfitValidationErrors.trailingDistancePips}
              </span>
            )}
            <span className="text-[10px] text-slate-400">
              Trails Stop Loss forward in profit as price moves favourably. Never moves SL backwards or widens risk.
            </span>
          </div>

          {/* 3. Break-Even Protection */}
          <div className="bg-[#0e141e]/75 border border-[#253145] rounded p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white">Break-Even Protection</span>
              <button
                type="button"
                aria-label="Enable Break-Even Protection Toggle"
                onClick={() =>
                  onUpdateFastProfitProtection(
                    'enableBreakEven',
                    !fastProfitProtection.enableBreakEven
                  )
                }
                className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  fastProfitProtection.enableBreakEven
                    ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                    : 'bg-[#151d2b] border-[#32425c] text-slate-300'
                }`}
              >
                {fastProfitProtection.enableBreakEven ? 'ON' : 'OFF'}
              </button>
            </div>

            <label className="flex flex-col gap-1">
              <span className="text-slate-300 font-medium">
                Break-Even Activation ({SL_TP_MIN_PIPS}–{SL_TP_MAX_PIPS} pips)
              </span>
              <input
                aria-label="Break-Even Activation Threshold (pips)"
                type="number"
                min={SL_TP_MIN_PIPS}
                max={SL_TP_MAX_PIPS}
                step={1}
                value={fastProfitProtection.breakEvenActivationPips}
                onChange={(e) =>
                  onUpdateFastProfitProtection('breakEvenActivationPips', numValue(e.target.value, 0))
                }
                className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                  fastProfitValidationErrors.breakEvenActivationPips
                    ? 'border-rose-500 focus:border-rose-400'
                    : 'border-[#2f3d54] focus:border-amber-400'
                }`}
              />
              {fastProfitValidationErrors.breakEvenActivationPips && (
                <span className="text-[10px] text-rose-400">
                  {fastProfitValidationErrors.breakEvenActivationPips}
                </span>
              )}
            </label>
            <span className="text-[10px] text-slate-400">
              Moves Stop Loss to entry price (plus swap/commission cost buffer when accrued) once reached. Never worsens an existing SL.
            </span>
          </div>
        </div>

        <p className="text-[11px] text-slate-400">
          Monitors live MT5 prices continuously across all strategies, enforces broker stop levels and precision, and strictly preserves Equity Kill-Switch, Emergency STOP, and DEMO/REAL controls.
        </p>
      </div>

      {/* Immediate Opposite-Trade Hedge Management (Position Management Layer) */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight
              className={`w-4 h-4 ${immediateHedge.enabled ? 'text-sky-400' : 'text-slate-400'}`}
            />
            <h2 className="text-sm font-semibold text-white">
              Immediate Opposite-Trade Hedge Management
            </h2>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                immediateHedge.enabled
                  ? 'bg-sky-500/15 border-sky-400/50 text-sky-300'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-400'
              }`}
            >
              {immediateHedge.enabled ? 'ENABLED · HEDGING ACCOUNTS ONLY' : 'DISABLED'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onResetImmediateHedgeDefaults}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-[11px] text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Hedge Defaults</span>
            </button>
            <button
              type="button"
              aria-label="Enable Immediate Hedge Toggle"
              onClick={() => onUpdateImmediateHedge('enabled', !immediateHedge.enabled)}
              className={`px-3 py-1 rounded border text-xs font-semibold cursor-pointer transition-colors ${
                immediateHedge.enabled
                  ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-300 hover:text-white'
              }`}
            >
              Immediate Hedge: {immediateHedge.enabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {(marginMode === 'NETTING' || marginMode === 'EXCHANGE') && (
          <div className="rounded border border-rose-500/50 bg-rose-950/60 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              <strong>Hedging Incompatible ({marginMode} Account):</strong> Opening an opposite order on the same symbol nets/closes the original trade. Immediate opposite-trade hedging automatically stays blocked on this account.
            </span>
          </div>
        )}

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Continuously monitors <strong>bot-managed AUTO positions</strong> via live MT5 bid/ask quotes (manual and third-party EA positions are excluded). After the observation delay, if adverse move reaches your instrument trigger, an opposite hedge is submitted within the next cycle without waiting for another signal or candle close.
        </p>

        {/* Core Timing, Sizing & Safety Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Observation Period ({OBSERVATION_MIN_SECONDS}–{OBSERVATION_MAX_SECONDS}s)
            </span>
            <input
              aria-label="Hedge Observation Period (seconds)"
              type="number"
              min={OBSERVATION_MIN_SECONDS}
              max={OBSERVATION_MAX_SECONDS}
              step={0.5}
              value={immediateHedge.observationSeconds}
              onChange={(e) =>
                onUpdateImmediateHedge('observationSeconds', numValue(e.target.value, 5))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                immediateHedgeValidationErrors.observationSeconds
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.observationSeconds && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.observationSeconds}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Hedge Ratio ({MIN_HEDGE_RATIO.toFixed(2)}–{MAX_HEDGE_RATIO.toFixed(2)}, Non-Martingale)
            </span>
            <input
              aria-label="Hedge Volume Ratio"
              type="number"
              min={MIN_HEDGE_RATIO}
              max={MAX_HEDGE_RATIO}
              step={0.05}
              value={immediateHedge.hedgeRatio}
              onChange={(e) =>
                onUpdateImmediateHedge('hedgeRatio', numValue(e.target.value, 0.5))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                immediateHedgeValidationErrors.hedgeRatio
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.hedgeRatio && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.hedgeRatio}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Max Hedges Per Original (1–{MAX_HEDGES_PER_POSITION_CAP})
            </span>
            <input
              aria-label="Max Hedges Per Original Position"
              type="number"
              min={1}
              max={MAX_HEDGES_PER_POSITION_CAP}
              step={1}
              value={immediateHedge.maxHedgesPerPosition}
              onChange={(e) =>
                onUpdateImmediateHedge('maxHedgesPerPosition', Math.trunc(numValue(e.target.value, 1)))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                immediateHedgeValidationErrors.maxHedgesPerPosition
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.maxHedgesPerPosition && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.maxHedgesPerPosition}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Max Total Open Positions</span>
            <input
              aria-label="Hedge Max Total Open Positions"
              type="number"
              min={1}
              max={50}
              step={1}
              value={immediateHedge.maxTotalOpenPositions}
              onChange={(e) =>
                onUpdateImmediateHedge('maxTotalOpenPositions', Math.trunc(numValue(e.target.value, 10)))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                immediateHedgeValidationErrors.maxTotalOpenPositions
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.maxTotalOpenPositions && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.maxTotalOpenPositions}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Max Spread Allowed (Points)</span>
            <input
              aria-label="Hedge Max Spread Points"
              type="number"
              min={1}
              max={50000}
              step={1}
              value={immediateHedge.maxSpreadPoints}
              onChange={(e) =>
                onUpdateImmediateHedge('maxSpreadPoints', Math.trunc(numValue(e.target.value, 30)))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                immediateHedgeValidationErrors.maxSpreadPoints
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.maxSpreadPoints && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.maxSpreadPoints}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Min Free Margin ({accountCurrency})
            </span>
            <input
              aria-label="Hedge Min Free Margin"
              type="number"
              min={0}
              step="1"
              value={immediateHedge.minFreeMargin}
              onChange={(e) =>
                onUpdateImmediateHedge('minFreeMargin', numValue(e.target.value, 50))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                immediateHedgeValidationErrors.minFreeMargin
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.minFreeMargin && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.minFreeMargin}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Order Retry Limit (0–{MAX_HEDGE_RETRY_LIMIT})
            </span>
            <input
              aria-label="Hedge Retry Limit"
              type="number"
              min={0}
              max={MAX_HEDGE_RETRY_LIMIT}
              step={1}
              value={immediateHedge.retryLimit}
              onChange={(e) =>
                onUpdateImmediateHedge('retryLimit', Math.trunc(numValue(e.target.value, 2)))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                immediateHedgeValidationErrors.retryLimit
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.retryLimit && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.retryLimit}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Orphan Hedge Handling</span>
            <select
              aria-label="Orphan Hedge Handling"
              value={immediateHedge.orphanHedgeAction}
              onChange={(e) =>
                onUpdateImmediateHedge('orphanHedgeAction', e.target.value as OrphanHedgeAction)
              }
              className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-1.5 text-white focus:outline-none focus:border-amber-400"
            >
              {VALID_ORPHAN_HEDGE_ACTIONS.map((act) => (
                <option key={act} value={act}>
                  {ORPHAN_HEDGE_LABELS[act]}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Linked Basket Profit Target, Exit Policy & Max Basket Loss */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-[#253145] text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Basket Combined Net Profit Target ({accountCurrency})
            </span>
            <input
              aria-label="Basket Net Profit Target"
              type="number"
              min={0.01}
              step="0.25"
              value={immediateHedge.basketNetProfitTarget}
              onChange={(e) =>
                onUpdateImmediateHedge('basketNetProfitTarget', numValue(e.target.value, 2.5))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                immediateHedgeValidationErrors.basketNetProfitTarget
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.basketNetProfitTarget && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.basketNetProfitTarget}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Basket Exit Policy</span>
            <select
              aria-label="Basket Exit Policy"
              value={immediateHedge.basketExitPolicy}
              onChange={(e) =>
                onUpdateImmediateHedge('basketExitPolicy', e.target.value as BasketExitPolicy)
              }
              className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-1.5 text-white focus:outline-none focus:border-amber-400"
            >
              {VALID_BASKET_EXIT_POLICIES.map((pol) => (
                <option key={pol} value={pol}>
                  {BASKET_EXIT_LABELS[pol]}
                </option>
              ))}
            </select>
          </label>

          <div className="bg-[#0e141e]/75 border border-[#253145] rounded p-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300 font-medium">
                Max Basket Loss Protection ({accountCurrency})
              </span>
              <button
                type="button"
                aria-label="Max Basket Loss Protection Toggle"
                onClick={() =>
                  onUpdateImmediateHedge('enableMaxBasketLoss', !immediateHedge.enableMaxBasketLoss)
                }
                className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                  immediateHedge.enableMaxBasketLoss
                    ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                    : 'bg-[#151d2b] border-[#32425c] text-slate-400'
                }`}
              >
                {immediateHedge.enableMaxBasketLoss ? 'ON' : 'OFF'}
              </button>
            </div>
            <input
              aria-label="Max Basket Loss Amount"
              type="number"
              min={0.5}
              step="1"
              disabled={!immediateHedge.enableMaxBasketLoss}
              value={immediateHedge.maxBasketLoss}
              onChange={(e) =>
                onUpdateImmediateHedge('maxBasketLoss', numValue(e.target.value, 50))
              }
              className={`bg-[#0e141e] border rounded px-2.5 py-1 text-white font-mono-num focus:outline-none ${
                !immediateHedge.enableMaxBasketLoss
                  ? 'border-[#253145] text-slate-500 cursor-not-allowed'
                  : immediateHedgeValidationErrors.maxBasketLoss
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {immediateHedgeValidationErrors.maxBasketLoss && (
              <span className="text-[10px] text-rose-400">
                {immediateHedgeValidationErrors.maxBasketLoss}
              </span>
            )}
          </div>
        </div>

        {/* Per-Instrument Adverse Movement Trigger Distance (pips) */}
        <div className="pt-3 border-t border-[#253145] flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-200">
              Adverse Movement Trigger Threshold per Instrument (pips)
            </span>
            <span className="text-[10px] text-slate-400">
              Evaluated using exact MT5 symbol pip/point specification (Forex, Metals, Crypto)
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
            {APPROVED_INSTRUMENT_BASES.map((base) => {
              const val =
                immediateHedge.adverseTriggerPipsByBase?.[base] ??
                DEFAULT_ADVERSE_TRIGGER_PIPS_BY_BASE[base] ??
                10;
              const errKey = `trigger_${base}`;
              return (
                <label key={`hedge-trig-${base}`} className="flex flex-col gap-1">
                  <span className="text-[11px] font-mono-num text-slate-300 font-semibold">
                    {base}
                  </span>
                  <input
                    aria-label={`${base} Adverse Trigger Pips`}
                    type="number"
                    min={0.5}
                    max={50000}
                    step={base === 'BTCUSD' || base === 'ETHUSD' ? 1 : 0.5}
                    value={val}
                    onChange={(e) => {
                      const nextMap = {
                        ...immediateHedge.adverseTriggerPipsByBase,
                        [base]: numValue(e.target.value, DEFAULT_ADVERSE_TRIGGER_PIPS_BY_BASE[base] ?? 10),
                      };
                      onUpdateImmediateHedge('adverseTriggerPipsByBase', nextMap);
                    }}
                    className={`bg-[#0e141e] border rounded px-2 py-1 text-white font-mono-num focus:outline-none ${
                      immediateHedgeValidationErrors[errKey]
                        ? 'border-rose-500'
                        : 'border-[#2f3d54] focus:border-amber-400'
                    }`}
                  />
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {/* Automatic Recovery Trade System (Separate from Immediate Hedge Management) */}
      <div className="bg-gradient-to-b from-[#1c212d] to-[#131823] border border-[#3a3628] rounded-md p-4 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2c2b26] pb-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <RefreshCw
              className={`w-4 h-4 ${automaticRecovery.enabled ? 'text-amber-400' : 'text-slate-400'}`}
            />
            <h2 className="text-sm font-semibold text-white">
              Automatic Recovery Trade System
            </h2>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                automaticRecovery.enabled
                  ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-400'
              }`}
            >
              {automaticRecovery.enabled
                ? `ENABLED · ${automaticRecovery.tradesPerBatch} TRADES/BATCH · MAX ${automaticRecovery.maxBatches} BATCHES`
                : 'DISABLED'}
            </span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded border bg-[#0e141e] border-slate-600/70 text-slate-300">
              Martingale: OFF (Locked)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onResetAutomaticRecoveryDefaults}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-[11px] text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Recovery Defaults</span>
            </button>
            <button
              type="button"
              aria-label="Enable Automatic Recovery Toggle"
              onClick={() => onUpdateAutomaticRecovery('enabled', !automaticRecovery.enabled)}
              className={`px-3 py-1 rounded border text-xs font-semibold cursor-pointer transition-colors ${
                automaticRecovery.enabled
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-300 hover:text-white'
              }`}
            >
              Auto Recovery: {automaticRecovery.enabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {(marginMode === 'NETTING' || marginMode === 'EXCHANGE') && (
          <div className="rounded border border-rose-500/50 bg-rose-950/60 px-3 py-2 text-xs text-rose-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>
              <strong>Recovery Basket Incompatible ({marginMode} Account):</strong> Opening opposite trades on the same instrument closes/nets the original trade on {marginMode} accounts. Automatic Recovery stays blocked automatically.
            </span>
          </div>
        )}

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Operates <strong>separately from Immediate Hedge Management</strong>. When an original position hits your configurable loss trigger, this system opens{' '}
          <strong>{RECOVERY_MIN_TRADES_PER_BATCH}–{RECOVERY_MAX_TRADES_PER_BATCH} opposite-direction recovery trades</strong> on the same symbol (Martingale stays strictly{' '}
          <strong>OFF</strong>), allows up to <strong>{automaticRecovery.maxBatches}</strong> recovery batches, and immediately closes <strong>ALL</strong> trades in the basket once combined net profit reaches your target or hits your max basket-loss limit.
        </p>

        {/* Core Trigger, Trades per Batch, Lots, and Batches */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Loss Trigger Mode</span>
            <select
              aria-label="Recovery Loss Trigger Mode"
              value={automaticRecovery.lossTriggerMode}
              onChange={(e) =>
                onUpdateAutomaticRecovery('lossTriggerMode', e.target.value as RecoveryLossTriggerMode)
              }
              className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-1.5 text-white focus:outline-none focus:border-amber-400"
            >
              {VALID_RECOVERY_TRIGGER_MODES.map((m) => (
                <option key={m} value={m}>
                  {m === 'LOSS_AMOUNT'
                    ? `Loss Amount (${accountCurrency})`
                    : 'Adverse Price Move (Pips)'}
                </option>
              ))}
            </select>
          </label>

          {automaticRecovery.lossTriggerMode === 'LOSS_AMOUNT' ? (
            <label className="flex flex-col gap-1">
              <span className="text-slate-300 font-medium">
                Trigger Loss Amount ({accountCurrency})
              </span>
              <input
                aria-label="Recovery Trigger Loss Amount"
                type="number"
                min={0.5}
                step="0.5"
                value={automaticRecovery.triggerLossAmount}
                onChange={(e) =>
                  onUpdateAutomaticRecovery('triggerLossAmount', numValue(e.target.value, 10))
                }
                className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                  automaticRecoveryValidationErrors.triggerLossAmount
                    ? 'border-rose-500'
                    : 'border-[#2f3d54] focus:border-amber-400'
                }`}
              />
              {automaticRecoveryValidationErrors.triggerLossAmount && (
                <span className="text-[10px] text-rose-400">
                  {automaticRecoveryValidationErrors.triggerLossAmount}
                </span>
              )}
            </label>
          ) : (
            <label className="flex flex-col gap-1">
              <span className="text-slate-300 font-medium">Trigger Adverse Move (pips)</span>
              <input
                aria-label="Recovery Trigger Adverse Pips"
                type="number"
                min={1}
                step={0.5}
                value={automaticRecovery.triggerAdversePips}
                onChange={(e) =>
                  onUpdateAutomaticRecovery('triggerAdversePips', numValue(e.target.value, 15))
                }
                className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                  automaticRecoveryValidationErrors.triggerAdversePips
                    ? 'border-rose-500'
                    : 'border-[#2f3d54] focus:border-amber-400'
                }`}
              />
              {automaticRecoveryValidationErrors.triggerAdversePips && (
                <span className="text-[10px] text-rose-400">
                  {automaticRecoveryValidationErrors.triggerAdversePips}
                </span>
              )}
            </label>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Recovery Trades Per Batch ({RECOVERY_MIN_TRADES_PER_BATCH}–{RECOVERY_MAX_TRADES_PER_BATCH})
            </span>
            <select
              aria-label="Recovery Trades Per Batch"
              value={automaticRecovery.tradesPerBatch}
              onChange={(e) =>
                onUpdateAutomaticRecovery('tradesPerBatch', Number(e.target.value))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                automaticRecoveryValidationErrors.tradesPerBatch
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            >
              {Array.from(
                { length: RECOVERY_MAX_TRADES_PER_BATCH - RECOVERY_MIN_TRADES_PER_BATCH + 1 },
                (_, idx) => RECOVERY_MIN_TRADES_PER_BATCH + idx
              ).map((count) => (
                <option key={`rec-count-${count}`} value={count}>
                  {count} Opposite Trades{count === 5 ? ' (Default)' : ''}
                </option>
              ))}
            </select>
            {automaticRecoveryValidationErrors.tradesPerBatch && (
              <span className="text-[10px] text-rose-400">
                {automaticRecoveryValidationErrors.tradesPerBatch}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Max Recovery Batches ({RECOVERY_MIN_BATCHES}–{RECOVERY_MAX_BATCHES_CAP})
            </span>
            <input
              aria-label="Recovery Max Batches"
              type="number"
              min={RECOVERY_MIN_BATCHES}
              max={RECOVERY_MAX_BATCHES_CAP}
              step={1}
              value={automaticRecovery.maxBatches}
              onChange={(e) =>
                onUpdateAutomaticRecovery('maxBatches', Math.trunc(numValue(e.target.value, 3)))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                automaticRecoveryValidationErrors.maxBatches
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {automaticRecoveryValidationErrors.maxBatches && (
              <span className="text-[10px] text-rose-400">
                {automaticRecoveryValidationErrors.maxBatches}
              </span>
            )}
          </label>

          {/* Adjustable Lot Sizing (Default: Match Original Trade Lots) */}
          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Recovery Lot Size Mode</span>
            <select
              aria-label="Recovery Lot Sizing Mode"
              value={automaticRecovery.lotSizingMode}
              onChange={(e) =>
                onUpdateAutomaticRecovery('lotSizingMode', e.target.value as RecoveryLotSizingMode)
              }
              className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-1.5 text-white focus:outline-none focus:border-amber-400"
            >
              {VALID_RECOVERY_LOT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m === 'MATCH_ORIGINAL'
                    ? 'Match Original Trade Lots (Default)'
                    : 'Custom Fixed Recovery Lot Size'}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">
              Custom Recovery Lots{' '}
              {automaticRecovery.lotSizingMode === 'MATCH_ORIGINAL' ? '(Using Original Lots)' : ''}
            </span>
            <input
              aria-label="Recovery Fixed Lot Size"
              type="number"
              min={0.01}
              max={100}
              step={0.01}
              disabled={automaticRecovery.lotSizingMode === 'MATCH_ORIGINAL'}
              value={automaticRecovery.fixedRecoveryLots}
              onChange={(e) =>
                onUpdateAutomaticRecovery('fixedRecoveryLots', numValue(e.target.value, 0.01))
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 font-mono-num focus:outline-none ${
                automaticRecovery.lotSizingMode === 'MATCH_ORIGINAL'
                  ? 'border-[#253145] text-slate-500 cursor-not-allowed'
                  : automaticRecoveryValidationErrors.fixedRecoveryLots
                  ? 'border-rose-500 text-white'
                  : 'border-[#2f3d54] text-white focus:border-amber-400'
              }`}
            />
            {automaticRecoveryValidationErrors.fixedRecoveryLots && (
              <span className="text-[10px] text-rose-400">
                {automaticRecoveryValidationErrors.fixedRecoveryLots}
              </span>
            )}
          </label>

          {automaticRecovery.lossTriggerMode === 'LOSS_AMOUNT' ? (
            <label className="flex flex-col gap-1">
              <span className="text-slate-300 font-medium">
                Extra Loss Step Between Batches ({accountCurrency})
              </span>
              <input
                aria-label="Recovery Batch Loss Step Amount"
                type="number"
                min={0.5}
                step="0.5"
                value={automaticRecovery.batchStepLossAmount}
                onChange={(e) =>
                  onUpdateAutomaticRecovery('batchStepLossAmount', numValue(e.target.value, 10))
                }
                className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                  automaticRecoveryValidationErrors.batchStepLossAmount
                    ? 'border-rose-500'
                    : 'border-[#2f3d54] focus:border-amber-400'
                }`}
              />
              {automaticRecoveryValidationErrors.batchStepLossAmount && (
                <span className="text-[10px] text-rose-400">
                  {automaticRecoveryValidationErrors.batchStepLossAmount}
                </span>
              )}
            </label>
          ) : (
            <label className="flex flex-col gap-1">
              <span className="text-slate-300 font-medium">
                Extra Pip Step Between Batches (pips)
              </span>
              <input
                aria-label="Recovery Batch Pip Step"
                type="number"
                min={1}
                step={0.5}
                value={automaticRecovery.batchStepPips}
                onChange={(e) =>
                  onUpdateAutomaticRecovery('batchStepPips', numValue(e.target.value, 15))
                }
                className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                  automaticRecoveryValidationErrors.batchStepPips
                    ? 'border-rose-500'
                    : 'border-[#2f3d54] focus:border-amber-400'
                }`}
              />
              {automaticRecoveryValidationErrors.batchStepPips && (
                <span className="text-[10px] text-rose-400">
                  {automaticRecoveryValidationErrors.batchStepPips}
                </span>
              )}
            </label>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Max Total Open Positions</span>
            <input
              aria-label="Recovery Max Total Open Positions"
              type="number"
              min={3}
              max={200}
              step={1}
              value={automaticRecovery.maxTotalOpenPositions}
              onChange={(e) =>
                onUpdateAutomaticRecovery(
                  'maxTotalOpenPositions',
                  Math.trunc(numValue(e.target.value, 25))
                )
              }
              className={`bg-[#0e141e] border rounded px-3 py-1.5 text-white font-mono-num focus:outline-none ${
                automaticRecoveryValidationErrors.maxTotalOpenPositions
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {automaticRecoveryValidationErrors.maxTotalOpenPositions && (
              <span className="text-[10px] text-rose-400">
                {automaticRecoveryValidationErrors.maxTotalOpenPositions}
              </span>
            )}
          </label>
        </div>

        {/* Basket Profit Target, Max Basket-Loss Limit & Guardrails */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-[#2c2b26] text-xs">
          <div className="bg-[#0e141e]/75 border border-[#253145] rounded p-2.5 flex flex-col gap-1.5">
            <span className="text-slate-300 font-medium">
              Combined Basket Profit Target ({accountCurrency})
            </span>
            <div className="flex items-center gap-2">
              <input
                aria-label="Recovery Basket Profit Target"
                type="number"
                min={0.1}
                step="0.5"
                value={automaticRecovery.basketProfitTarget}
                onChange={(e) =>
                  onUpdateAutomaticRecovery('basketProfitTarget', numValue(e.target.value, 5))
                }
                className={`w-28 bg-[#0e141e] border rounded px-2.5 py-1 text-white font-mono-num focus:outline-none ${
                  automaticRecoveryValidationErrors.basketProfitTarget
                    ? 'border-rose-500'
                    : 'border-[#2f3d54] focus:border-amber-400'
                }`}
              />
              <div className="flex flex-wrap gap-1">
                {[1, 2, 5, 10, 25].map((preset) => (
                  <button
                    key={`rec-target-${preset}`}
                    type="button"
                    onClick={() => onUpdateAutomaticRecovery('basketProfitTarget', preset)}
                    className={`px-2 py-0.5 rounded border text-[10px] font-mono-num font-semibold cursor-pointer ${
                      automaticRecovery.basketProfitTarget === preset
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                        : 'bg-[#151d2b] border-[#32425c] text-slate-300 hover:text-white'
                    }`}
                  >
                    ${preset}
                  </button>
                ))}
              </div>
            </div>
            {automaticRecoveryValidationErrors.basketProfitTarget ? (
              <span className="text-[10px] text-rose-400">
                {automaticRecoveryValidationErrors.basketProfitTarget}
              </span>
            ) : (
              <span className="text-[10px] text-slate-400">
                Closes ALL winning &amp; losing trades in the basket once net P&amp;L reaches +{automaticRecovery.basketProfitTarget.toFixed(2)} {accountCurrency}.
              </span>
            )}
          </div>

          <div className="bg-[#0e141e]/75 border border-[#253145] rounded p-2.5 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-300 font-medium">
                Max Basket-Loss Limit ({accountCurrency})
              </span>
              <button
                type="button"
                aria-label="Recovery Max Basket Loss Toggle"
                onClick={() =>
                  onUpdateAutomaticRecovery(
                    'enableMaxBasketLoss',
                    !automaticRecovery.enableMaxBasketLoss
                  )
                }
                className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                  automaticRecovery.enableMaxBasketLoss
                    ? 'bg-rose-500/20 border-rose-400/60 text-rose-200'
                    : 'bg-[#151d2b] border-[#32425c] text-slate-400'
                }`}
              >
                {automaticRecovery.enableMaxBasketLoss ? 'ON' : 'OFF'}
              </button>
            </div>
            <input
              aria-label="Recovery Max Basket Loss Amount"
              type="number"
              min={1}
              step="1"
              disabled={!automaticRecovery.enableMaxBasketLoss}
              value={automaticRecovery.maxBasketLoss}
              onChange={(e) =>
                onUpdateAutomaticRecovery('maxBasketLoss', numValue(e.target.value, 100))
              }
              className={`bg-[#0e141e] border rounded px-2.5 py-1 text-white font-mono-num focus:outline-none ${
                !automaticRecovery.enableMaxBasketLoss
                  ? 'border-[#253145] text-slate-500 cursor-not-allowed'
                  : automaticRecoveryValidationErrors.maxBasketLoss
                  ? 'border-rose-500'
                  : 'border-[#2f3d54] focus:border-amber-400'
              }`}
            />
            {automaticRecoveryValidationErrors.maxBasketLoss ? (
              <span className="text-[10px] text-rose-400">
                {automaticRecoveryValidationErrors.maxBasketLoss}
              </span>
            ) : (
              <span className="text-[10px] text-slate-400">
                Closes ALL positions in the recovery basket if combined drawdown hits -{automaticRecovery.maxBasketLoss.toFixed(2)} {accountCurrency}.
              </span>
            )}
          </div>

          <div className="bg-[#0e141e]/75 border border-[#253145] rounded p-2.5 grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-slate-300 font-medium">Max Spread (Pts)</span>
              <input
                aria-label="Recovery Max Spread Points"
                type="number"
                min={1}
                max={50000}
                step={1}
                value={automaticRecovery.maxSpreadPoints}
                onChange={(e) =>
                  onUpdateAutomaticRecovery(
                    'maxSpreadPoints',
                    Math.trunc(numValue(e.target.value, 30))
                  )
                }
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-2 py-1 text-white font-mono-num focus:outline-none focus:border-amber-400"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-slate-300 font-medium">Min Free Margin</span>
              <input
                aria-label="Recovery Min Free Margin"
                type="number"
                min={0}
                step="1"
                value={automaticRecovery.minFreeMargin}
                onChange={(e) =>
                  onUpdateAutomaticRecovery('minFreeMargin', numValue(e.target.value, 50))
                }
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-2 py-1 text-white font-mono-num focus:outline-none focus:border-amber-400"
              />
            </label>

            <label className="flex flex-col gap-1 col-span-2">
              <span className="text-slate-300 font-medium">Original Trade Scope &amp; Orphan Handling</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  aria-label="Recovery Include Manual Trades Toggle"
                  onClick={() =>
                    onUpdateAutomaticRecovery(
                      'includeManualTrades',
                      !automaticRecovery.includeManualTrades
                    )
                  }
                  className={`px-2 py-1 rounded border text-[10px] font-semibold cursor-pointer ${
                    automaticRecovery.includeManualTrades
                      ? 'bg-amber-500/20 border-amber-400/60 text-amber-200'
                      : 'bg-[#151d2b] border-[#32425c] text-slate-300'
                  }`}
                >
                  {automaticRecovery.includeManualTrades ? 'AUTO + MANUAL' : 'AUTO Trades Only'}
                </button>
                <select
                  aria-label="Recovery Orphan Handling"
                  value={automaticRecovery.orphanAction}
                  onChange={(e) =>
                    onUpdateAutomaticRecovery(
                      'orphanAction',
                      e.target.value as RecoveryOrphanAction
                    )
                  }
                  className="bg-[#0e141e] border border-[#2f3d54] rounded px-1.5 py-1 text-[10px] text-white focus:outline-none focus:border-amber-400"
                >
                  {VALID_RECOVERY_ORPHAN_ACTIONS.map((act) => (
                    <option key={act} value={act}>
                      {act === 'CLOSE_IMMEDIATELY' ? 'Close Orphan Legs' : 'Keep Until Target'}
                    </option>
                  ))}
                </select>
              </div>
            </label>
          </div>
        </div>
      </div>

      {/* Configurable EA Strategy: Trend-Pullback Confluence with Session & Spread Filter */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2.5">
            <Zap className="w-4 h-4 text-yellow-400" />
            <h2 className="text-sm font-semibold text-white">
              Trend-Pullback Confluence EA Strategy (Session &amp; Spread Filter)
            </h2>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                isTrendPullbackSelected
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-400'
              }`}
            >
              {isTrendPullbackSelected
                ? 'Active Strategy'
                : `Standby (Using ${settings.strategy})`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onApplyTrendPullbackEaPreset}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-[11px] font-semibold text-amber-200 cursor-pointer"
            >
              <Zap className="w-3 h-3" />
              <span>Apply EA Preset (0.01 Lots · Max 2 Trades)</span>
            </button>
            <button
              type="button"
              onClick={onResetTrendPullbackDefaults}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-[11px] text-slate-200 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Strategy Defaults</span>
            </button>
          </div>
        </div>

        <p className="text-[11px] text-slate-400 leading-relaxed">
          Evaluates closed candles strictly (<code className="text-slate-200">bar [1]</code> vs{' '}
          <code className="text-slate-200">bar [2]</code>). BUY requires{' '}
          <code className="text-emerald-300">Close[1] &gt; EMA200[1]</code>,{' '}
          <code className="text-emerald-300">RSI[2] &lt; {trendPullback.rsiBuyMax}</code>, and{' '}
          <code className="text-emerald-300">MACD_Main[1] &gt; MACD_Signal[1]</code> crossing from{' '}
          <code className="text-emerald-300">&lt;=</code> on bar [2]. SELL mirrors below EMA200 with{' '}
          <code className="text-rose-300">RSI[2] &gt; {trendPullback.rsiSellMin}</code>. Uses Nearest Pivot + ATR Buffer SL &amp; Pivot-Snapped Reward:Risk TP.
        </p>

        {/* Session & Spread Filter Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">
                Broker Session Filter (Server Time)
              </span>
              <button
                type="button"
                aria-label="Trend-Pullback Session Filter Toggle"
                onClick={() =>
                  onUpdateTrendPullback('enableSessionFilter', !trendPullback.enableSessionFilter)
                }
                className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  trendPullback.enableSessionFilter
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800 border-slate-600 text-slate-400'
                }`}
              >
                {trendPullback.enableSessionFilter ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">StartHour (0–23)</span>
                <input
                  aria-label="Session Start Hour"
                  type="number"
                  min={0}
                  max={23}
                  step={1}
                  disabled={!trendPullback.enableSessionFilter}
                  value={trendPullback.startHour}
                  onChange={(e) =>
                    onUpdateTrendPullback('startHour', numValue(e.target.value, 9))
                  }
                  className={tpInputClass('startHour')}
                />
                {trendPullbackValidationErrors.startHour && (
                  <span className="text-[10px] text-rose-400">
                    {trendPullbackValidationErrors.startHour}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-400">EndHour (1–24)</span>
                <input
                  aria-label="Session End Hour"
                  type="number"
                  min={1}
                  max={24}
                  step={1}
                  disabled={!trendPullback.enableSessionFilter}
                  value={trendPullback.endHour}
                  onChange={(e) =>
                    onUpdateTrendPullback('endHour', numValue(e.target.value, 18))
                  }
                  className={tpInputClass('endHour')}
                />
                {trendPullbackValidationErrors.endHour && (
                  <span className="text-[10px] text-rose-400">
                    {trendPullbackValidationErrors.endHour}
                  </span>
                )}
              </label>
            </div>
            <span className="text-[10px] text-slate-400">
              {trendPullback.enableSessionFilter
                ? `Restricted to ${String(trendPullback.startHour).padStart(2, '0')}:00–${String(trendPullback.endHour).padStart(2, '0')}:00 MT5 broker server time.`
                : 'Unrestricted (Default): allows entries whenever the market is open and closed candles qualify (no session-hour restriction).'}
            </span>
          </div>

          <div className="bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">
                Spread Guardrail (MaxSpreadPoints)
              </span>
              <button
                type="button"
                aria-label="Trend-Pullback Spread Filter Toggle"
                onClick={() =>
                  onUpdateTrendPullback('enableSpreadFilter', !trendPullback.enableSpreadFilter)
                }
                className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  trendPullback.enableSpreadFilter
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800 border-slate-600 text-slate-400'
                }`}
              >
                {trendPullback.enableSpreadFilter ? 'ON' : 'OFF'}
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">MaxSpreadPoints (Points)</span>
              <input
                aria-label="Max Spread Points"
                type="number"
                min={1}
                max={5000}
                step={1}
                disabled={!trendPullback.enableSpreadFilter}
                value={trendPullback.maxSpreadPoints}
                onChange={(e) =>
                  onUpdateTrendPullback('maxSpreadPoints', numValue(e.target.value, 25))
                }
                className={tpInputClass('maxSpreadPoints')}
              />
              {trendPullbackValidationErrors.maxSpreadPoints && (
                <span className="text-[10px] text-rose-400">
                  {trendPullbackValidationErrors.maxSpreadPoints}
                </span>
              )}
            </label>
            <span className="text-[10px] text-slate-400">
              Blocks Forex/Gold entries whenever live MT5 spread exceeds {trendPullback.maxSpreadPoints} points ({(trendPullback.maxSpreadPoints / 10).toFixed(1)} pips on 5-digit pairs). Crypto pairs scale proportionally by spot price (~0.15% at 25 pts).
            </span>
          </div>
        </div>

        {/* Indicator Parameters (PRICE_CLOSE, Closed Bar 1 vs Bar 2) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs pt-2 border-t border-[#253145]">
          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Entry Timeframe</span>
            <select
              aria-label="Trend-Pullback Entry Timeframe"
              value={trendPullback.entryTimeframe}
              onChange={(e) =>
                onUpdateTrendPullback('entryTimeframe', e.target.value as StrategyTimeframe)
              }
              className={tpInputClass('entryTimeframe')}
            >
              {VALID_STRATEGY_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Pivot Timeframe</span>
            <select
              aria-label="Trend-Pullback Pivot Timeframe"
              value={trendPullback.pivotTimeframe}
              onChange={(e) =>
                onUpdateTrendPullback('pivotTimeframe', e.target.value as PivotTimeframe)
              }
              className={tpInputClass('pivotTimeframe')}
            >
              {VALID_PIVOT_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Trend EMA Period</span>
            <input
              aria-label="Trend-Pullback EMA Period"
              type="number"
              min={2}
              max={500}
              step={1}
              value={trendPullback.emaPeriod}
              onChange={(e) =>
                onUpdateTrendPullback('emaPeriod', numValue(e.target.value, 200))
              }
              className={tpInputClass('emaPeriod')}
            />
            {trendPullbackValidationErrors.emaPeriod && (
              <span className="text-[10px] text-rose-400">
                {trendPullbackValidationErrors.emaPeriod}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">RSI Period (Bar 2)</span>
            <input
              aria-label="Trend-Pullback RSI Period"
              type="number"
              min={2}
              max={100}
              step={1}
              value={trendPullback.rsiPeriod}
              onChange={(e) =>
                onUpdateTrendPullback('rsiPeriod', numValue(e.target.value, 14))
              }
              className={tpInputClass('rsiPeriod')}
            />
            {trendPullbackValidationErrors.rsiPeriod && (
              <span className="text-[10px] text-rose-400">
                {trendPullbackValidationErrors.rsiPeriod}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">RSI BUY Max (&lt;)</span>
            <input
              aria-label="Trend-Pullback RSI BUY Max"
              type="number"
              min={1}
              max={99}
              step={0.5}
              value={trendPullback.rsiBuyMax}
              onChange={(e) =>
                onUpdateTrendPullback('rsiBuyMax', numValue(e.target.value, 45))
              }
              className={tpInputClass('rsiBuyMax')}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">RSI SELL Min (&gt;)</span>
            <input
              aria-label="Trend-Pullback RSI SELL Min"
              type="number"
              min={1}
              max={99}
              step={0.5}
              value={trendPullback.rsiSellMin}
              onChange={(e) =>
                onUpdateTrendPullback('rsiSellMin', numValue(e.target.value, 55))
              }
              className={tpInputClass('rsiSellMin')}
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">MACD Fast / Slow / Signal</span>
            <div className="grid grid-cols-3 gap-1.5">
              <input
                aria-label="MACD Fast Period"
                type="number"
                min={2}
                max={100}
                step={1}
                value={trendPullback.macdFastPeriod}
                onChange={(e) =>
                  onUpdateTrendPullback('macdFastPeriod', numValue(e.target.value, 12))
                }
                className={tpInputClass('macdFastPeriod')}
              />
              <input
                aria-label="MACD Slow Period"
                type="number"
                min={3}
                max={200}
                step={1}
                value={trendPullback.macdSlowPeriod}
                onChange={(e) =>
                  onUpdateTrendPullback('macdSlowPeriod', numValue(e.target.value, 26))
                }
                className={tpInputClass('macdSlowPeriod')}
              />
              <input
                aria-label="MACD Signal Period"
                type="number"
                min={2}
                max={100}
                step={1}
                value={trendPullback.macdSignalPeriod}
                onChange={(e) =>
                  onUpdateTrendPullback('macdSignalPeriod', numValue(e.target.value, 9))
                }
                className={tpInputClass('macdSignalPeriod')}
              />
            </div>
            {trendPullbackValidationErrors.macdSlowPeriod && (
              <span className="text-[10px] text-rose-400">
                {trendPullbackValidationErrors.macdSlowPeriod}
              </span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Lot Sizing Mode &amp; Volume</span>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                aria-label="Trend-Pullback Lot Mode"
                value={trendPullback.lotSizingMode}
                onChange={(e) =>
                  onUpdateTrendPullback('lotSizingMode', e.target.value as TrendPullbackLotMode)
                }
                className={tpInputClass('lotSizingMode')}
              >
                {VALID_LOT_SIZING_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m === 'FIXED_LOTS' ? 'Fixed Lots' : 'Risk %'}
                  </option>
                ))}
              </select>
              {trendPullback.lotSizingMode === 'FIXED_LOTS' ? (
                <input
                  aria-label="Trend-Pullback Fixed Lots"
                  type="number"
                  min={0.01}
                  max={100}
                  step={0.01}
                  value={trendPullback.fixedLots}
                  onChange={(e) =>
                    onUpdateTrendPullback('fixedLots', numValue(e.target.value, 0.01))
                  }
                  className={tpInputClass('fixedLots')}
                />
              ) : (
                <input
                  aria-label="Trend-Pullback Risk Pct"
                  type="number"
                  min={0.1}
                  max={10}
                  step={0.1}
                  value={trendPullback.riskPerTradePct}
                  onChange={(e) =>
                    onUpdateTrendPullback('riskPerTradePct', numValue(e.target.value, 1.0))
                  }
                  className={tpInputClass('riskPerTradePct')}
                />
              )}
            </div>
          </label>
        </div>

        {/* Pivot Stop-Loss & Take-Profit Methods */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#253145] text-xs">
          <div className="bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-2.5">
            <span className="font-semibold text-slate-200">Stop-Loss Method &amp; Value</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Method</span>
                <select
                  aria-label="Trend-Pullback Stop-Loss Method"
                  value={trendPullback.stopLossMethod}
                  onChange={(e) =>
                    onUpdateTrendPullback('stopLossMethod', e.target.value as StopLossMethod)
                  }
                  className={tpInputClass('stopLossMethod')}
                >
                  {VALID_STOP_LOSS_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {SL_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>

              {trendPullback.stopLossMethod === 'FIXED_PIPS' ? (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Fixed Stop-Loss (pips)</span>
                  <input
                    aria-label="Trend-Pullback Fixed Stop-Loss Pips"
                    type="number"
                    min={1}
                    max={5000}
                    step={1}
                    value={trendPullback.fixedStopLossPips}
                    onChange={(e) =>
                      onUpdateTrendPullback('fixedStopLossPips', numValue(e.target.value, 25))
                    }
                    className={tpInputClass('fixedStopLossPips')}
                  />
                </label>
              ) : trendPullback.stopLossMethod === 'ATR_MULTIPLIER' ? (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Stop-Loss ATR Multiplier</span>
                  <input
                    aria-label="Trend-Pullback SL ATR Multiplier"
                    type="number"
                    min={0.3}
                    max={10}
                    step={0.1}
                    value={trendPullback.slAtrMultiplier}
                    onChange={(e) =>
                      onUpdateTrendPullback('slAtrMultiplier', numValue(e.target.value, 1.5))
                    }
                    className={tpInputClass('slAtrMultiplier')}
                  />
                </label>
              ) : (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Stop-Loss ATR Buffer</span>
                  <input
                    aria-label="Trend-Pullback SL ATR Buffer"
                    type="number"
                    min={0}
                    max={5}
                    step={0.05}
                    value={trendPullback.slAtrBuffer}
                    onChange={(e) =>
                      onUpdateTrendPullback('slAtrBuffer', numValue(e.target.value, 0.25))
                    }
                    className={tpInputClass('slAtrBuffer')}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-2.5">
            <span className="font-semibold text-slate-200">Take-Profit Method &amp; Value</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Method</span>
                <select
                  aria-label="Trend-Pullback Take-Profit Method"
                  value={trendPullback.takeProfitMethod}
                  onChange={(e) =>
                    onUpdateTrendPullback('takeProfitMethod', e.target.value as TakeProfitMethod)
                  }
                  className={tpInputClass('takeProfitMethod')}
                >
                  {VALID_TAKE_PROFIT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {TP_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>

              {trendPullback.takeProfitMethod === 'FIXED_PIPS' ? (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Fixed Take-Profit (pips)</span>
                  <input
                    aria-label="Trend-Pullback Fixed Take-Profit Pips"
                    type="number"
                    min={1}
                    max={10000}
                    step={1}
                    value={trendPullback.fixedTakeProfitPips}
                    onChange={(e) =>
                      onUpdateTrendPullback('fixedTakeProfitPips', numValue(e.target.value, 50))
                    }
                    className={tpInputClass('fixedTakeProfitPips')}
                  />
                </label>
              ) : (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Target Reward:Risk Ratio</span>
                  <input
                    aria-label="Trend-Pullback Target Reward Risk Ratio"
                    type="number"
                    min={0.5}
                    max={10}
                    step={0.1}
                    value={trendPullback.rewardRiskRatio}
                    onChange={(e) =>
                      onUpdateTrendPullback('rewardRiskRatio', numValue(e.target.value, 2.0))
                    }
                    className={tpInputClass('rewardRiskRatio')}
                  />
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Direction Permissions & Approved Symbols */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#253145] text-xs">
          <div className="flex flex-col gap-2">
            <span className="font-semibold text-slate-200">BUY &amp; SELL Permissions</span>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                aria-label="Trend-Pullback Allow BUY Signals"
                onClick={() => onUpdateTrendPullback('allowBuy', !trendPullback.allowBuy)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded border font-semibold cursor-pointer ${
                  trendPullback.allowBuy
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>Allow BUY Signals ({trendPullback.allowBuy ? 'ON' : 'OFF'})</span>
              </button>

              <button
                type="button"
                aria-label="Trend-Pullback Allow SELL Signals"
                onClick={() => onUpdateTrendPullback('allowSell', !trendPullback.allowSell)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded border font-semibold cursor-pointer ${
                  trendPullback.allowSell
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                    : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>Allow SELL Signals ({trendPullback.allowSell ? 'ON' : 'OFF'})</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">
                EA Trading Symbols ({approvedMarkets.filter((m) => trendPullback.tradingSymbols.some((s) => symbolsMatchCanonical(s, m.symbol))).length} of {APPROVED_INSTRUMENT_BASES.length} selected)
              </span>
              {trendPullbackValidationErrors.tradingSymbols && (
                <span className="text-[10px] text-rose-400">
                  {trendPullbackValidationErrors.tradingSymbols}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {approvedMarkets.map((m) => {
                const selected = trendPullback.tradingSymbols.some((s) =>
                  symbolsMatchCanonical(s, m.symbol)
                );
                return (
                  <button
                    key={`tp-${m.base}`}
                    type="button"
                    title={!m.tradable ? m.detail : undefined}
                    onClick={() => toggleTrendPullbackSymbol(m.symbol)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono-num border cursor-pointer transition-colors ${
                      selected
                        ? m.tradable
                          ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                          : m.foundOnBroker
                          ? 'bg-amber-950/35 border-amber-500/50 text-amber-200'
                          : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                        : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500'
                    }`}
                  >
                    {m.symbol}{!m.tradable ? ` (${m.shortLabel})` : ''}
                  </button>
                );
              })}
            </div>
            {nonTradableDiagnostics.length > 0 && (
              <div className="rounded bg-[#0e141e] border border-[#2c3a52] px-2.5 py-1.5 text-[11px] text-slate-300 space-y-0.5">
                {nonTradableDiagnostics.map((m) => (
                  <div key={`diag-tp-${m.base}`} className="flex items-start gap-1.5">
                    <span className="font-mono-num font-semibold text-white shrink-0">{m.symbol}:</span>
                    <span className="text-slate-300">{m.detail}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fully Configurable Chart-Based Strategy: Pivot Engulfing (Separate & Independently Selectable) */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2.5">
            <ChartIcon className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">
              Pivot Engulfing Chart Strategy (Configurable Parameters)
            </h2>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${
                isPivotStrategySelected
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#0e141e] border-[#32425c] text-slate-400'
              }`}
            >
              {isPivotStrategySelected
                ? 'Active Strategy'
                : `Standby (Using ${settings.strategy})`}
            </span>
          </div>

          <button
            type="button"
            onClick={onResetPivotDefaults}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-[11px] text-slate-200 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Strategy Defaults</span>
          </button>
        </div>

        <p className="text-[11px] text-slate-400">
          Changing these parameters updates the Pivot Engulfing strategy immediately without altering the existing Confluence / EMA Cross / Breakout / Scalping strategies or placing any trades.
        </p>

        {/* Timeframes & Core Indicators */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Entry Timeframe</span>
            <select
              aria-label="Entry Timeframe"
              value={pivotEngulfing.entryTimeframe}
              onChange={(e) =>
                onUpdatePivotEngulfing('entryTimeframe', e.target.value as StrategyTimeframe)
              }
              className={inputClass('entryTimeframe')}
            >
              {VALID_STRATEGY_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
            {pivotValidationErrors.entryTimeframe && (
              <span className="text-[10px] text-rose-400">{pivotValidationErrors.entryTimeframe}</span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Trend Confirmation Timeframe</span>
            <select
              aria-label="Trend Confirmation Timeframe"
              value={pivotEngulfing.trendTimeframe}
              onChange={(e) =>
                onUpdatePivotEngulfing('trendTimeframe', e.target.value as StrategyTimeframe)
              }
              className={inputClass('trendTimeframe')}
            >
              {VALID_STRATEGY_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
            {pivotValidationErrors.trendTimeframe && (
              <span className="text-[10px] text-rose-400">{pivotValidationErrors.trendTimeframe}</span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Pivot Calculation Timeframe</span>
            <select
              aria-label="Pivot Calculation Timeframe"
              value={pivotEngulfing.pivotTimeframe}
              onChange={(e) =>
                onUpdatePivotEngulfing('pivotTimeframe', e.target.value as PivotTimeframe)
              }
              className={inputClass('pivotTimeframe')}
            >
              {VALID_PIVOT_TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
            {pivotValidationErrors.pivotTimeframe && (
              <span className="text-[10px] text-rose-400">{pivotValidationErrors.pivotTimeframe}</span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">Risk Percentage (%)</span>
            <input
              aria-label="Risk Percentage"
              type="number"
              min={0.1}
              max={10}
              step={0.1}
              value={pivotEngulfing.riskPerTradePct}
              onChange={(e) =>
                onUpdatePivotEngulfing('riskPerTradePct', numValue(e.target.value, 0))
              }
              className={inputClass('riskPerTradePct')}
            />
            {pivotValidationErrors.riskPerTradePct && (
              <span className="text-[10px] text-rose-400">{pivotValidationErrors.riskPerTradePct}</span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">EMA Fast Period</span>
            <input
              aria-label="EMA Fast Period"
              type="number"
              min={2}
              max={200}
              step={1}
              value={pivotEngulfing.fastEmaPeriod}
              onChange={(e) =>
                onUpdatePivotEngulfing('fastEmaPeriod', numValue(e.target.value, 0))
              }
              className={inputClass('fastEmaPeriod')}
            />
            {pivotValidationErrors.fastEmaPeriod && (
              <span className="text-[10px] text-rose-400">{pivotValidationErrors.fastEmaPeriod}</span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">EMA Slow Period</span>
            <input
              aria-label="EMA Slow Period"
              type="number"
              min={3}
              max={400}
              step={1}
              value={pivotEngulfing.slowEmaPeriod}
              onChange={(e) =>
                onUpdatePivotEngulfing('slowEmaPeriod', numValue(e.target.value, 0))
              }
              className={inputClass('slowEmaPeriod')}
            />
            {pivotValidationErrors.slowEmaPeriod && (
              <span className="text-[10px] text-rose-400">{pivotValidationErrors.slowEmaPeriod}</span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">SMA Period</span>
            <input
              aria-label="SMA Period"
              type="number"
              min={5}
              max={400}
              step={1}
              value={pivotEngulfing.smaTrendPeriod}
              onChange={(e) =>
                onUpdatePivotEngulfing('smaTrendPeriod', numValue(e.target.value, 0))
              }
              className={inputClass('smaTrendPeriod')}
            />
            {pivotValidationErrors.smaTrendPeriod && (
              <span className="text-[10px] text-rose-400">{pivotValidationErrors.smaTrendPeriod}</span>
            )}
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300 font-medium">SMA Slope Lookback</span>
            <input
              aria-label="SMA Slope Lookback"
              type="number"
              min={1}
              max={50}
              step={1}
              value={pivotEngulfing.smaSlopeLookback}
              onChange={(e) =>
                onUpdatePivotEngulfing('smaSlopeLookback', numValue(e.target.value, 0))
              }
              className={inputClass('smaSlopeLookback')}
            />
            {pivotValidationErrors.smaSlopeLookback && (
              <span className="text-[10px] text-rose-400">{pivotValidationErrors.smaSlopeLookback}</span>
            )}
          </label>
        </div>

        {/* Confirmation Rules: Volume & Engulfing */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#253145]">
          <div className="bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Volume Confirmation</span>
              <button
                type="button"
                aria-label="Volume Confirmation Toggle"
                onClick={() =>
                  onUpdatePivotEngulfing(
                    'enableVolumeConfirmation',
                    !pivotEngulfing.enableVolumeConfirmation
                  )
                }
                className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  pivotEngulfing.enableVolumeConfirmation
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800 border-slate-600 text-slate-400'
                }`}
              >
                {pivotEngulfing.enableVolumeConfirmation ? 'Enabled' : 'Disabled'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Volume SMA Period</span>
                <input
                  aria-label="Volume SMA Period"
                  type="number"
                  min={3}
                  max={200}
                  step={1}
                  disabled={!pivotEngulfing.enableVolumeConfirmation}
                  value={pivotEngulfing.volumeSmaPeriod}
                  onChange={(e) =>
                    onUpdatePivotEngulfing('volumeSmaPeriod', numValue(e.target.value, 0))
                  }
                  className={inputClass('volumeSmaPeriod')}
                />
                {pivotValidationErrors.volumeSmaPeriod && (
                  <span className="text-[10px] text-rose-400">
                    {pivotValidationErrors.volumeSmaPeriod}
                  </span>
                )}
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Min Volume Ratio (x)</span>
                <input
                  aria-label="Min Volume Ratio"
                  type="number"
                  min={0.1}
                  max={10}
                  step={0.05}
                  disabled={!pivotEngulfing.enableVolumeConfirmation}
                  value={pivotEngulfing.minVolumeRatio}
                  onChange={(e) =>
                    onUpdatePivotEngulfing('minVolumeRatio', numValue(e.target.value, 0))
                  }
                  className={inputClass('minVolumeRatio')}
                />
                {pivotValidationErrors.minVolumeRatio && (
                  <span className="text-[10px] text-rose-400">
                    {pivotValidationErrors.minVolumeRatio}
                  </span>
                )}
              </label>
            </div>
          </div>

          <div className="bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">Engulfing Candle Confirmation</span>
              <button
                type="button"
                aria-label="Engulfing Candle Confirmation Toggle"
                onClick={() =>
                  onUpdatePivotEngulfing(
                    'requireEngulfingConfirmation',
                    !pivotEngulfing.requireEngulfingConfirmation
                  )
                }
                className={`px-2.5 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  pivotEngulfing.requireEngulfingConfirmation
                    ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-800 border-slate-600 text-slate-400'
                }`}
              >
                {pivotEngulfing.requireEngulfingConfirmation ? 'Engulfing Required' : 'Breakout Candle'}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Min Engulf Ratio</span>
                <input
                  aria-label="Min Engulf Ratio"
                  type="number"
                  min={0.5}
                  max={5}
                  step={0.05}
                  disabled={!pivotEngulfing.requireEngulfingConfirmation}
                  value={pivotEngulfing.minEngulfBodyRatio}
                  onChange={(e) =>
                    onUpdatePivotEngulfing('minEngulfBodyRatio', numValue(e.target.value, 0))
                  }
                  className={inputClass('minEngulfBodyRatio')}
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Min Body/Range</span>
                <input
                  aria-label="Min Body/Range"
                  type="number"
                  min={0.1}
                  max={0.95}
                  step={0.05}
                  value={pivotEngulfing.minBodyToRangeRatio}
                  onChange={(e) =>
                    onUpdatePivotEngulfing('minBodyToRangeRatio', numValue(e.target.value, 0))
                  }
                  className={inputClass('minBodyToRangeRatio')}
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Min Range (ATR)</span>
                <input
                  aria-label="Min Range ATR"
                  type="number"
                  min={0.1}
                  max={5}
                  step={0.05}
                  value={pivotEngulfing.minCandleRangeAtr}
                  onChange={(e) =>
                    onUpdatePivotEngulfing('minCandleRangeAtr', numValue(e.target.value, 0))
                  }
                  className={inputClass('minCandleRangeAtr')}
                />
              </label>
            </div>
          </div>
        </div>

        {/* Stop-Loss & Take-Profit Methods + Values */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#253145] text-xs">
          <div className="bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-2.5">
            <span className="font-semibold text-slate-200">Stop-Loss Method &amp; Value</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Method</span>
                <select
                  aria-label="Stop-Loss Method"
                  value={pivotEngulfing.stopLossMethod}
                  onChange={(e) =>
                    onUpdatePivotEngulfing('stopLossMethod', e.target.value as StopLossMethod)
                  }
                  className={inputClass('stopLossMethod')}
                >
                  {VALID_STOP_LOSS_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {SL_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>

              {pivotEngulfing.stopLossMethod === 'FIXED_PIPS' ? (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Fixed Stop-Loss (pips)</span>
                  <input
                    aria-label="Fixed Stop-Loss Pips"
                    type="number"
                    min={1}
                    max={5000}
                    step={1}
                    value={pivotEngulfing.fixedStopLossPips}
                    onChange={(e) =>
                      onUpdatePivotEngulfing('fixedStopLossPips', numValue(e.target.value, 0))
                    }
                    className={inputClass('fixedStopLossPips')}
                  />
                </label>
              ) : pivotEngulfing.stopLossMethod === 'ATR_MULTIPLIER' ? (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Stop-Loss ATR Multiplier</span>
                  <input
                    aria-label="Stop-Loss ATR Multiplier"
                    type="number"
                    min={0.3}
                    max={10}
                    step={0.1}
                    value={pivotEngulfing.slAtrMultiplier}
                    onChange={(e) =>
                      onUpdatePivotEngulfing('slAtrMultiplier', numValue(e.target.value, 0))
                    }
                    className={inputClass('slAtrMultiplier')}
                  />
                </label>
              ) : (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Stop-Loss ATR Buffer</span>
                  <input
                    aria-label="Stop-Loss ATR Buffer"
                    type="number"
                    min={0}
                    max={5}
                    step={0.05}
                    value={pivotEngulfing.slAtrBuffer}
                    onChange={(e) =>
                      onUpdatePivotEngulfing('slAtrBuffer', numValue(e.target.value, 0))
                    }
                    className={inputClass('slAtrBuffer')}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="bg-[#0e141e]/70 border border-[#253145] rounded p-3 flex flex-col gap-2.5">
            <span className="font-semibold text-slate-200">Take-Profit Method &amp; Value</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Method</span>
                <select
                  aria-label="Take-Profit Method"
                  value={pivotEngulfing.takeProfitMethod}
                  onChange={(e) =>
                    onUpdatePivotEngulfing('takeProfitMethod', e.target.value as TakeProfitMethod)
                  }
                  className={inputClass('takeProfitMethod')}
                >
                  {VALID_TAKE_PROFIT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {TP_METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </label>

              {pivotEngulfing.takeProfitMethod === 'FIXED_PIPS' ? (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Fixed Take-Profit (pips)</span>
                  <input
                    aria-label="Fixed Take-Profit Pips"
                    type="number"
                    min={1}
                    max={10000}
                    step={1}
                    value={pivotEngulfing.fixedTakeProfitPips}
                    onChange={(e) =>
                      onUpdatePivotEngulfing('fixedTakeProfitPips', numValue(e.target.value, 0))
                    }
                    className={inputClass('fixedTakeProfitPips')}
                  />
                </label>
              ) : (
                <label className="flex flex-col gap-1">
                  <span className="text-slate-400">Target Reward:Risk Ratio</span>
                  <input
                    aria-label="Target Reward Risk Ratio"
                    type="number"
                    min={0.5}
                    max={10}
                    step={0.1}
                    value={pivotEngulfing.rewardRiskRatio}
                    onChange={(e) =>
                      onUpdatePivotEngulfing('rewardRiskRatio', numValue(e.target.value, 0))
                    }
                    className={inputClass('rewardRiskRatio')}
                  />
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Direction Permissions & Trading Symbols */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[#253145] text-xs">
          <div className="flex flex-col gap-2">
            <span className="font-semibold text-slate-200">BUY &amp; SELL Permissions</span>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                aria-label="Allow BUY Signals"
                onClick={() => onUpdatePivotEngulfing('allowBuy', !pivotEngulfing.allowBuy)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded border font-semibold cursor-pointer ${
                  pivotEngulfing.allowBuy
                    ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                    : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>Allow BUY Signals ({pivotEngulfing.allowBuy ? 'ON' : 'OFF'})</span>
              </button>

              <button
                type="button"
                aria-label="Allow SELL Signals"
                onClick={() => onUpdatePivotEngulfing('allowSell', !pivotEngulfing.allowSell)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded border font-semibold cursor-pointer ${
                  pivotEngulfing.allowSell
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                    : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>Allow SELL Signals ({pivotEngulfing.allowSell ? 'ON' : 'OFF'})</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">
                Strategy Trading Symbols ({approvedMarkets.filter((m) => pivotEngulfing.tradingSymbols.some((s) => symbolsMatchCanonical(s, m.symbol))).length} of {APPROVED_INSTRUMENT_BASES.length} selected)
              </span>
              {pivotValidationErrors.tradingSymbols && (
                <span className="text-[10px] text-rose-400">
                  {pivotValidationErrors.tradingSymbols}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {approvedMarkets.map((m) => {
                const selected = pivotEngulfing.tradingSymbols.some((s) =>
                  symbolsMatchCanonical(s, m.symbol)
                );
                return (
                  <button
                    key={m.base}
                    type="button"
                    title={!m.tradable ? m.detail : undefined}
                    onClick={() => togglePivotTradingSymbol(m.symbol)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono-num border cursor-pointer transition-colors ${
                      selected
                        ? m.tradable
                          ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                          : m.foundOnBroker
                          ? 'bg-amber-950/35 border-amber-500/50 text-amber-200'
                          : 'bg-rose-950/40 border-rose-500/50 text-rose-200'
                        : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500'
                    }`}
                  >
                    {m.symbol}{!m.tradable ? ` (${m.shortLabel})` : ''}
                  </button>
                );
              })}
            </div>
            <span className="text-[10px] text-slate-400">
              Restricted to the {APPROVED_INSTRUMENT_BASES.length} approved instruments (EURUSD, USDJPY, GBPUSD, AUDUSD, USDCAD, XAUUSD, BTCUSD, ETHUSD). Broker suffixes resolve automatically.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
