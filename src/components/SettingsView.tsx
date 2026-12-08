import React, { useState } from 'react';
import {
  AlertCircle,
  CandlestickChart as ChartIcon,
  Check,
  CheckCircle2,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Wrench,
} from 'lucide-react';
import {
  MarketSymbol,
  PivotEngulfingConfig,
  PivotTimeframe,
  StopLossMethod,
  StrategyTimeframe,
  TakeProfitMethod,
  Timeframe,
  TradingMode,
  TradingSettings,
  TradingStrategy,
} from '../types/trading';
import {
  VALID_PIVOT_TIMEFRAMES,
  VALID_STOP_LOSS_METHODS,
  VALID_STRATEGY_TIMEFRAMES,
  VALID_TAKE_PROFIT_METHODS,
} from '../services/pivotEngulfingStrategy';

interface SettingsViewProps {
  settings: TradingSettings;
  pivotEngulfing: PivotEngulfingConfig;
  pivotValidationErrors: Record<string, string>;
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
  onResetPivotDefaults: () => void;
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
  onResetPivotDefaults,
  onChangeManualLots,
  onSelectSymbol,
  onToggleScanner,
  onToggleMarketEnabled,
  onRequestAccountMode,
  onSaveSettings,
  onResetDefaults,
}) => {
  const [customSymbolInput, setCustomSymbolInput] = useState('');
  const savedTimeText = formatSavedTime(lastSavedAt);
  const validationErrorList = Object.values(pivotValidationErrors);
  const hasValidationErrors = validationErrorList.length > 0;
  const isPivotStrategySelected = settings.strategy === 'Pivot Engulfing';

  const availableSymbolNames = Array.from(
    new Set([...markets.map((m) => m.symbol), ...pivotEngulfing.tradingSymbols])
  );

  const togglePivotTradingSymbol = (sym: string) => {
    const exists = pivotEngulfing.tradingSymbols.some(
      (s) => s.toLowerCase() === sym.toLowerCase()
    );
    const next = exists
      ? pivotEngulfing.tradingSymbols.filter((s) => s.toLowerCase() !== sym.toLowerCase())
      : [...pivotEngulfing.tradingSymbols, sym];
    onUpdatePivotEngulfing('tradingSymbols', next);
  };

  const handleAddCustomSymbol = () => {
    const clean = customSymbolInput.trim();
    if (!clean || clean.length > 32) return;
    if (!pivotEngulfing.tradingSymbols.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      onUpdatePivotEngulfing('tradingSymbols', [...pivotEngulfing.tradingSymbols, clean]);
    }
    setCustomSymbolInput('');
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

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Take Profit (pips)</span>
              <select
                value={settings.takeProfitPips}
                onChange={(e) => onUpdateSettings('takeProfitPips', Number(e.target.value))}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white font-mono-num focus:outline-none focus:border-amber-400"
              >
                {[15, 25, 40, 50, 75, 100].map((p) => (
                  <option key={p} value={p}>{p} pips</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Stop Loss (pips)</span>
              <select
                value={settings.stopLossPips}
                onChange={(e) => onUpdateSettings('stopLossPips', Number(e.target.value))}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white font-mono-num focus:outline-none focus:border-amber-400"
              >
                {[15, 25, 40, 50, 75, 100].map((p) => (
                  <option key={p} value={p}>{p} pips</option>
                ))}
              </select>
            </label>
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
              <span className="text-slate-300 font-medium">Allowed Symbols</span>
              <select
                value={settings.symbolScope}
                onChange={(e) => onUpdateSettings('symbolScope', e.target.value)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white focus:outline-none focus:border-amber-400"
              >
                <option value="All Exness Markets">All Exness Markets</option>
                <option value="Forex & Gold Only">Forex &amp; Gold Only</option>
                <option value="Crypto Pairs Only">Crypto Pairs Only</option>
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
                {markets.map((m) => (
                  <option key={m.symbol} value={m.symbol}>
                    {m.symbol}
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
            <span className="text-xs font-medium text-slate-300">Enabled Scanner Markets</span>
            <div className="flex flex-wrap gap-1.5">
              {markets.slice(0, 12).map((m) => {
                const enabled = m.enabled !== false;
                return (
                  <button
                    key={m.symbol}
                    type="button"
                    onClick={() => onToggleMarketEnabled(m.symbol)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono-num border cursor-pointer transition-colors ${
                      enabled
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500'
                    }`}
                  >
                    {m.symbol}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-auto flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded px-3 py-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              Settings auto-save after changes and persist locally across restarts. Auto Trade always starts OFF for safety.
            </span>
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
                Strategy Trading Symbols ({pivotEngulfing.tradingSymbols.length} selected)
              </span>
              {pivotValidationErrors.tradingSymbols && (
                <span className="text-[10px] text-rose-400">
                  {pivotValidationErrors.tradingSymbols}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {availableSymbolNames.slice(0, 16).map((sym) => {
                const selected = pivotEngulfing.tradingSymbols.some(
                  (s) => s.toLowerCase() === sym.toLowerCase()
                );
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => togglePivotTradingSymbol(sym)}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono-num border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                        : 'bg-[#0e141e] border-[#2e3a4f] text-slate-500'
                    }`}
                  >
                    {sym}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5 mt-1">
              <input
                type="text"
                aria-label="Add strategy trading symbol"
                placeholder="Add Exness symbol (e.g. XAUUSDm)"
                value={customSymbolInput}
                onChange={(e) => setCustomSymbolInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomSymbol();
                  }
                }}
                className="flex-1 bg-[#0e141e] border border-[#2f3d54] rounded px-2.5 py-1 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={handleAddCustomSymbol}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-xs text-slate-200 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
