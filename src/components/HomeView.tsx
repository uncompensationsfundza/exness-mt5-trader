import React from 'react';
import {
  Activity,
  ArrowRight,
  Bot,
  CandlestickChart as ChartIcon,
  FolderOpen,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { DerivAccountInfo, DerivBotConfig, DerivSessionState } from '../types/deriv';
import { getDerivStrategyTemplate } from '../services/derivStrategies';

export type PrimaryOrMenuTab =
  | 'home'
  | 'dashboard'
  | 'bot-builder'
  | 'chart'
  | 'menu'
  | 'strategies'
  | 'open-trades'
  | 'settings'
  | 'logs'
  | 'about';

interface HomeViewProps {
  mt5Connected: boolean;
  mt5AccountLabel: string;
  mt5Balance: number;
  mt5Equity: number;
  mt5Currency: string;
  mt5OpenCount: number;
  mt5BotRunning: boolean;
  derivConfig: DerivBotConfig;
  derivAccount: DerivAccountInfo;
  derivOpenCount: number;
  derivRunning: boolean;
  derivSession: DerivSessionState;
  onNavigate: (tab: PrimaryOrMenuTab) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  mt5Connected,
  mt5AccountLabel,
  mt5Balance,
  mt5Equity,
  mt5Currency,
  mt5OpenCount,
  mt5BotRunning,
  derivConfig,
  derivAccount,
  derivOpenCount,
  derivRunning,
  derivSession,
  onNavigate,
}) => {
  const derivTemplate = getDerivStrategyTemplate(derivConfig.strategyId);

  return (
    <div className="space-y-6">
      {/* Workspace Overview Header */}
      <div className="rounded-xl bg-[#101722] border border-[#223047] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">
            Trading Workspace Home
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            Run Deriv Volatility Indices strategies independently via official Deriv API in Bot Builder or manage live Exness MT5 automation from Dashboard.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('bot-builder')}
            className="inline-flex items-center gap-2 px-4 h-11 rounded-lg bg-[#ff444f] hover:bg-[#e63944] text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            <Bot className="w-4 h-4" />
            <span>Open Bot Builder</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="inline-flex items-center gap-2 px-4 h-11 rounded-lg bg-[#182336] hover:bg-[#22314a] border border-[#2c3c56] text-sm font-semibold text-white transition-colors cursor-pointer"
          >
            <Activity className="w-4 h-4 text-amber-400" />
            <span>Open MT5 Dashboard</span>
          </button>
        </div>
      </div>

      {/* Two Independent Engines Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Deriv Bot Builder Card */}
        <div className="rounded-xl bg-[#111927] border border-[#243247] p-5 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#ff444f]/15 border border-[#ff444f]/30 flex items-center justify-center">
                  <Bot className="w-5 h-5 text-[#ff444f]" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Deriv Live Bot Engine</h3>
                  <p className="text-xs text-slate-400">
                    {derivAccount.authorized
                      ? `${derivAccount.isVirtual ? 'Demo' : 'Real'} · ${derivAccount.loginid} · ${derivTemplate.name}`
                      : `Not connected · 13 Quick Strategies`}
                  </p>
                </div>
              </div>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded border ${
                  derivRunning
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                    : derivAccount.authorized
                    ? 'bg-sky-950/60 border-sky-500/40 text-sky-200'
                    : 'bg-[#0b1018] border-[#26344a] text-slate-300'
                }`}
              >
                {derivRunning
                  ? 'Bot Running'
                  : derivAccount.authorized
                  ? `${derivAccount.isVirtual ? 'Demo' : 'Real'} Connected`
                  : `${derivConfig.accountMode} Disconnected`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <div className="rounded-lg bg-[#0b1018] border border-[#212e42] p-3">
                <div className="text-[11px] text-slate-400">Deriv Balance</div>
                <div className="text-xs font-bold text-white font-mono-num mt-0.5">
                  {derivAccount.authorized && derivAccount.balance !== null
                    ? `${derivAccount.currency} ${derivAccount.balance.toFixed(2)}`
                    : 'Not connected'}
                </div>
              </div>
              <div className="rounded-lg bg-[#0b1018] border border-[#212e42] p-3">
                <div className="text-[11px] text-slate-400">Open Contracts</div>
                <div className="text-xs font-bold text-white font-mono-num mt-0.5">
                  {derivOpenCount}
                </div>
              </div>
              <div className="rounded-lg bg-[#0b1018] border border-[#212e42] p-3">
                <div className="text-[11px] text-slate-400">Asset</div>
                <div className="text-xs font-bold text-white font-mono-num mt-0.5">
                  {derivConfig.symbol}
                </div>
              </div>
              <div className="rounded-lg bg-[#0b1018] border border-[#212e42] p-3">
                <div className="text-[11px] text-slate-400">Session P&amp;L</div>
                <div
                  className={`text-xs font-bold font-mono-num mt-0.5 ${
                    derivSession.sessionProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {derivSession.sessionProfit >= 0 ? '+' : '-'}$
                  {Math.abs(derivSession.sessionProfit).toFixed(2)}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#1e2b3e]">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Demo default enforced · Encrypted server vault</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('bot-builder')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#ff444f] hover:text-rose-300 cursor-pointer"
            >
              <span>Configure &amp; Trade</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* MT5 Trading Bridge Card */}
        <div className="rounded-xl bg-[#111927] border border-[#243247] p-5 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                  <Activity className="w-5 h-5 text-amber-400" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Exness MT5 Terminal</h3>
                  <p className="text-xs text-slate-400">{mt5AccountLabel}</p>
                </div>
              </div>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded border ${
                  mt5Connected
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#0b1018] border-[#26344a] text-slate-300'
                }`}
              >
                {mt5Connected ? (mt5BotRunning ? 'MT5 Live & Auto' : 'MT5 Connected') : 'MT5 Simulation'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 pt-1">
              <div className="rounded-lg bg-[#0b1018] border border-[#212e42] p-3">
                <div className="text-[11px] text-slate-400">Balance</div>
                <div className="text-xs font-bold text-white font-mono-num mt-0.5">
                  {mt5Balance.toFixed(2)} {mt5Currency}
                </div>
              </div>
              <div className="rounded-lg bg-[#0b1018] border border-[#212e42] p-3">
                <div className="text-[11px] text-slate-400">Equity</div>
                <div className="text-xs font-bold text-emerald-400 font-mono-num mt-0.5">
                  {mt5Equity.toFixed(2)} {mt5Currency}
                </div>
              </div>
              <div className="rounded-lg bg-[#0b1018] border border-[#212e42] p-3">
                <div className="text-[11px] text-slate-400">Open Trades</div>
                <div className="text-xs font-bold text-white font-mono-num mt-0.5">
                  {mt5OpenCount}
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#1e2b3e]">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('chart')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <ChartIcon className="w-3.5 h-3.5" />
                <span>Chart</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('open-trades')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Trades</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              <span>MT5 Terminal</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
