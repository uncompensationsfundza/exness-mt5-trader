import React from 'react';
import { Check, RotateCcw, ShieldCheck, Sliders, Wrench } from 'lucide-react';
import { Timeframe, TradingMode, TradingSettings, TradingStrategy } from '../types/trading';

interface SettingsViewProps {
  settings: TradingSettings;
  onUpdateSettings: <K extends keyof TradingSettings>(key: K, value: TradingSettings[K]) => void;
  onResetDefaults: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onResetDefaults,
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Risk & Execution Parameters */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-4 flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Strategy &amp; Risk Configuration</h2>
          </div>
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#232e42] hover:bg-[#2d3b54] border border-[#3a4a66] text-xs text-slate-200 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Defaults</span>
          </button>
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

          <label className="flex flex-col gap-1.5 sm:col-span-2">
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
        </div>

        <div className="mt-auto flex items-center gap-2 text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 rounded px-3 py-2">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>All Quick Settings changes sync instantaneously with manual and automated execution.</span>
        </div>
      </div>
    </div>
  );
};
