import React from 'react';
import {
  Activity,
  Bot,
  CandlestickChart as ChartIcon,
  FolderOpen,
  Info,
  ScrollText,
  Settings,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { PrimaryOrMenuTab } from './HomeView';

interface MenuViewProps {
  mt5OpenCount: number;
  mt5HistoryCount: number;
  mt5LogsCount: number;
  selectedStrategyName: string;
  onNavigate: (tab: PrimaryOrMenuTab) => void;
  onOpenMobileModal: () => void;
  onOpenBrokerModal: () => void;
}

export const MenuView: React.FC<MenuViewProps> = ({
  mt5OpenCount,
  mt5HistoryCount,
  mt5LogsCount,
  selectedStrategyName,
  onNavigate,
  onOpenMobileModal,
  onOpenBrokerModal,
}) => {
  const items: Array<{
    title: string;
    subtitle: string;
    badge?: string;
    icon: React.ComponentType<{ className?: string }>;
    action: () => void;
  }> = [
    {
      title: 'MT5 Strategy Rules & Diagnostics',
      subtitle: `Active MT5 strategy: ${selectedStrategyName}`,
      icon: Activity,
      action: () => onNavigate('strategies'),
    },
    {
      title: 'Open Trades & History',
      subtitle: 'Inspect active MT5 tickets, manual BUY/SELL bar, and closed trades',
      badge: `${mt5OpenCount} open · ${mt5HistoryCount} closed`,
      icon: FolderOpen,
      action: () => onNavigate('open-trades'),
    },
    {
      title: 'MT5 Broker & Strategy Settings',
      subtitle: 'Terminal path discovery, lot sizing, SL/TP pips, session filters',
      icon: Settings,
      action: () => onNavigate('settings'),
    },
    {
      title: 'MT5 Bridge Connection Wizard',
      subtitle: 'Verify Python MT5 bridge, auto-detected terminals, and Demo/Real mode',
      icon: Terminal,
      action: onOpenBrokerModal,
    },
    {
      title: 'Execution Logs',
      subtitle: 'Audit MT5 orders, signal evaluations, and system events',
      badge: `${mt5LogsCount} entries`,
      icon: ScrollText,
      action: () => onNavigate('logs'),
    },
    {
      title: 'Mobile App & Android APK',
      subtitle: 'LAN QR pairing and Capacitor Android installation guide',
      icon: Smartphone,
      action: onOpenMobileModal,
    },
    {
      title: 'Deriv Bot Builder',
      subtitle: 'Configure Accumulators and Options strategies on Volatility Indices',
      icon: Bot,
      action: () => onNavigate('bot-builder'),
    },
    {
      title: 'Live Market Chart',
      subtitle: 'Interactive candlestick & Volatility Index tick view',
      icon: ChartIcon,
      action: () => onNavigate('chart'),
    },
    {
      title: 'About & System Diagnostics',
      subtitle: 'Runtime versions, desktop server status, and documentation',
      icon: Info,
      action: () => onNavigate('about'),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#101722] border border-[#223047] px-5 py-4">
        <h2 className="text-lg font-bold text-white">Tools &amp; Workspace Menu</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Access all MT5 execution screens, settings, diagnostics, and mobile pairing tools.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.title}
              type="button"
              onClick={item.action}
              className="text-left rounded-xl bg-[#111927] hover:bg-[#162133] border border-[#243247] hover:border-[#364b6b] p-4 flex items-start gap-3.5 transition-colors cursor-pointer"
            >
              <div className="w-10 h-10 rounded-lg bg-[#192436] border border-[#2c3c56] flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5 text-amber-400" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white truncate">{item.title}</span>
                </div>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">{item.subtitle}</p>
                {item.badge && (
                  <span className="inline-block mt-2 text-[11px] font-mono-num text-slate-300 bg-[#0b1018] border border-[#26344a] rounded px-2 py-0.5">
                    {item.badge}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
