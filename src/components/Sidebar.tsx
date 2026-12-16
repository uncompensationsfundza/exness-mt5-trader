import React from 'react';
import {
  Activity,
  Bot,
  CandlestickChart,
  Home,
  Menu,
  Smartphone,
} from 'lucide-react';
import { NavTab } from '../types/trading';
import { UniversalBotMark } from './ExnessLogo';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenMobileApp: () => void;
  openTradeCount: number;
  derivRunning?: boolean;
}

const MENU_SUBTABS: readonly NavTab[] = ['strategies', 'open-trades', 'settings', 'logs', 'about'];

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'dashboard', label: 'Dashboard', Icon: Activity },
  { id: 'bot-builder', label: 'Bot Builder', Icon: Bot },
  { id: 'chart', label: 'Chart', Icon: CandlestickChart },
  { id: 'menu', label: 'Menu', Icon: Menu },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  onOpenMobileApp,
  openTradeCount,
  derivRunning = false,
}) => {
  return (
    <aside className="hidden md:flex w-[192px] shrink-0 bg-gradient-to-b from-[#0d1628] via-[#0b1322] to-[#080e1a] border-r border-[#1d2b44] flex-col select-none">
      {/* Multi-Broker & Deriv Brand Lockup */}
      <div className="px-4 pt-4 pb-4 flex flex-col items-center justify-center border-b border-[#19253b]/80">
        <UniversalBotMark className="w-13 h-13 drop-shadow-[0_6px_16px_rgba(251,191,36,0.18)]" />
        <span className="mt-2 text-[17px] font-bold tracking-tight text-white leading-tight whitespace-nowrap">
          MT5 <span className="text-amber-300">Trader</span>
        </span>
        <span className="mt-0.5 text-[11px] font-medium tracking-wide text-sky-300/85 whitespace-nowrap">
          MT5 &amp; Deriv Bot
        </span>
      </div>

      <nav className="flex-1 flex flex-col gap-1.5 px-2.5 py-4" aria-label="Primary Navigation">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive =
            activeTab === id || (id === 'menu' && MENU_SUBTABS.includes(activeTab));
          const badgeCount = id === 'menu' ? openTradeCount : 0;

          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg text-[13px] font-medium transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                isActive
                  ? id === 'bot-builder'
                    ? 'bg-[#ff444f] text-white shadow-[0_4px_14px_rgba(255,68,79,0.35)]'
                    : 'bg-gradient-to-r from-[#1d75e8] to-[#1355b8] text-white shadow-[0_4px_14px_rgba(24,108,224,0.42),inset_0_1px_0_rgba(255,255,255,0.22)]'
                  : 'text-slate-300 hover:text-white hover:bg-[#152036]/90'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${
                    isActive ? 'text-white' : 'text-slate-300'
                  }`}
                />
                <span className="truncate">{label}</span>
              </span>

              {id === 'bot-builder' && derivRunning && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                  On
                </span>
              )}

              {badgeCount > 0 && (
                <span
                  className={`text-[11px] font-mono-num font-semibold shrink-0 ${
                    isActive ? 'text-sky-100' : 'text-emerald-400'
                  }`}
                >
                  {badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Mobile & Android APK Trigger */}
      <div className="p-2.5 border-t border-[#19253b]/80">
        <button
          type="button"
          onClick={onOpenMobileApp}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg bg-[#111d33] hover:bg-[#172745] border border-[#243657] text-xs font-medium text-sky-200 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Smartphone className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="truncate">Mobile &amp; APK</span>
        </button>
      </div>
    </aside>
  );
};
