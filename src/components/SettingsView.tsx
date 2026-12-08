import React from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Wrench,
} from 'lucide-react';
import {
  MarketSymbol,
  Timeframe,
  TradingMode,
  TradingSettings,
  TradingStrategy,
} from '../types/trading';

interface SettingsViewProps {
  settings: TradingSettings;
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
  onChangeManualLots: (lots: number) => void;
  onSelectSymbol: (symbol: string) => void;
  onToggleScanner: (enabled: boolean) => void;
  onToggleMarketEnabled: (symbol: string) => void;
  onRequestAccountMode: (mode: 'DEMO' | 'REAL') => void;
  onSaveSettings: () => void;
  onResetDefaults: () => void;
}

function formatSavedTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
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
  onChangeManualLots,
  onSelectSymbol,
  onToggleScanner,
  onToggleMarketEnabled,
  onRequestAccountMode,
  onSaveSettings,
  onResetDefaults,
}) => {
  const savedTimeText = formatSavedTime(lastSavedAt);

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
            disabled={!hasUnsavedChanges || isSaving}
            className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded text-xs font-semibold border transition-colors ${
              !hasUnsavedChanges || isSaving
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
        {/* Risk & Execution Parameters */}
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
                value={settings.strategy}
                onChange={(e) => onUpdateSettings('strategy', e.target.value as TradingStrategy)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white focus:outline-none focus:border-amber-400"
              >
                <option value="Confluence">Confluence</option>
                <option value="EMA Cross">EMA Cross</option>
                <option value="Breakout">Breakout</option>
                <option value="Scalping">Scalping</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-slate-300 font-medium">Chart Timeframe</span>
              <select
                value={settings.timeframe}
                onChange={(e) => onUpdateSettings('timeframe', e.target.value as Timeframe)}
                className="bg-[#0e141e] border border-[#2f3d54] rounded px-3 py-2 text-white focus:outline-none focus:border-amber-400"
              >
                {(['M1', 'M5', 'M15', 'M30', 'H1', 'H4'] as Timeframe[]).map((tf) => (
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

        {/* Filters & Guardrails */}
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
    </div>
  );
};

