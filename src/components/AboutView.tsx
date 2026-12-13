import React from 'react';
import { Activity, Cpu, Globe, Shield, Zap } from 'lucide-react';
import { UniversalBotMark } from './ExnessLogo';

export const AboutView: React.FC = () => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-5 flex flex-col gap-4">
        <div className="flex items-center gap-3.5">
          <UniversalBotMark className="w-13 h-13 shrink-0 drop-shadow-[0_4px_12px_rgba(251,191,36,0.16)]" />
          <div>
            <h2 className="text-lg font-bold text-white">MT5 Multi-Broker Trader</h2>
            <p className="text-xs text-slate-400">Universal · Automatic · Multi-Broker</p>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-300">
          MT5 Multi-Broker Trader connects to your installed Windows MetaTrader 5 terminal across
          brokers such as Exness, IC Markets, Pepperstone, XM, Tickmill, and any standard MT5 provider.
          It automatically discovers broker symbol suffixes, account currency, leverage, and Hedging/Netting mode.
        </p>
        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#253145] text-xs">
          <div>
            <div className="text-slate-400">Supported Accounts</div>
            <div className="text-white font-semibold mt-0.5">Demo &amp; Real · Hedging / Netting</div>
          </div>
          <div>
            <div className="text-slate-400">Account Currencies</div>
            <div className="text-white font-mono-num font-semibold mt-0.5">USD · EUR · GBP · JPY · Any</div>
          </div>
          <div>
            <div className="text-slate-400">Approved Markets</div>
            <div className="text-white font-mono-num font-semibold mt-0.5">
              EURUSD · USDJPY · GBPUSD · AUDUSD · USDCAD · XAUUSD · BTCUSD · ETHUSD
            </div>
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
          <Globe className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">Universal MT5 Terminal Discovery</div>
            <p className="text-slate-400 mt-0.5">
              Auto-detects installed MT5 broker terminals on Windows 10/11 or lets you browse and select any terminal64.exe path directly.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 text-xs">
          <Zap className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">Flexible Equity Goal &amp; Risk Controls</div>
            <p className="text-slate-400 mt-0.5">
              Update, raise, lower, or reset profit targets anytime—including after reaching a goal—with selectable pause or bot-position close actions and a separate Emergency Equity Stop floor.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 text-xs">
          <Cpu className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">Trend-Pullback Confluence &amp; Diagnostics</div>
            <p className="text-slate-400 mt-0.5">
              Evaluates closed candles across all 8 approved pairs with live per-symbol readiness, broker tick values, and Broker Server Time telemetry.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 text-xs">
          <Shield className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">Requirements Notice</div>
            <p className="text-slate-400 mt-0.5">
              A compatible MetaTrader 5 terminal, valid broker login, and enabled Algo Trading are required for live execution. Simulated Preview remains available offline.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3 text-xs">
          <Activity className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-slate-100">Real-Time Equity &amp; Profit Protection</div>
            <p className="text-slate-400 mt-0.5">
              Quick Take Profit, Trailing Stop, and Break-Even rules honor each broker&apos;s tick values, volume bounds, filling modes, and stops levels automatically.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
