import React from 'react';
import { Activity, Cpu, Shield, Zap } from 'lucide-react';
import { ExnessMark } from './ExnessLogo';

export const AboutView: React.FC = () => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-5 flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <ExnessMark className="w-11 h-8" />
          <div>
            <h2 className="text-lg font-bold text-white italic">Exness MT5 Trader</h2>
            <p className="text-xs text-slate-400">Smart • Automatic • Profitable</p>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-300">
          Exness MT5 Trader combines multi-symbol confluence scanning across 60 Exness instruments with
          instant manual BUY / SELL order execution, live EMA 200 trend filtering, and automated
          stop-loss / take-profit risk management.
        </p>
        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#253145] text-xs">
          <div>
            <div className="text-slate-400">Account Mode</div>
            <div className="text-white font-semibold mt-0.5">MT5 Demo &amp; Live Bridge</div>
          </div>
          <div>
            <div className="text-slate-400">Default Leverage</div>
            <div className="text-white font-mono-num font-semibold mt-0.5">1:200</div>
          </div>
          <div>
            <div className="text-slate-400">Scanned Markets</div>
            <div className="text-white font-mono-num font-semibold mt-0.5">60 Symbols</div>
          </div>
          <div>
            <div className="text-slate-400">Chart Engine</div>
            <div className="text-white font-semibold mt-0.5">HTML5 High-DPI + EMA 200</div>
          </div>
        </div>
      </div>

      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-5 flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-white border-b border-[#253145] pb-2">
          Core Terminal Capabilities
        </h3>
        <div className="flex items-start gap-3 text-xs">
          <Zap className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">One-Click Manual Buy &amp; Sell</div>
            <p className="text-slate-400 mt-0.5">
              Execute immediate market orders at live Bid/Ask prices with automatic SL/TP pips applied from Quick Settings.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 text-xs">
          <Cpu className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">9-Point Confluence Scanner</div>
            <p className="text-slate-400 mt-0.5">
              Monitors trend alignment, EMA 200 slope, volume confirmation, and volatility across Forex, Metals, and Crypto.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 text-xs">
          <Shield className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">Emergency Stop Protection</div>
            <p className="text-slate-400 mt-0.5">
              Halts automated trading instantly and liquidates active exposure with a single click.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 text-xs">
          <Activity className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">Real-Time Margin &amp; Equity Tracking</div>
            <p className="text-slate-400 mt-0.5">
              Live floating profit/loss updates Account Equity and Free Margin continuously on every price tick.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
