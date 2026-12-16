import React from 'react';
import {
  Activity,
  Bot,
  CandlestickChart,
  Home,
  Menu,
} from 'lucide-react';
import { NavTab } from '../types/trading';

interface MobileBottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  openTradeCount: number;
  derivRunning?: boolean;
}

const MENU_SUBTABS: readonly NavTab[] = ['strategies', 'open-trades', 'settings', 'logs', 'about'];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onSelectTab,
  openTradeCount,
  derivRunning = false,
}) => {
  const primaryTabs: {
    id: NavTab;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    badge?: number;
    runningBadge?: boolean;
  }[] = [
    { id: 'home', label: 'Home', Icon: Home },
    { id: 'dashboard', label: 'Dashboard', Icon: Activity },
    { id: 'bot-builder', label: 'Bot Builder', Icon: Bot, runningBadge: derivRunning },
    { id: 'chart', label: 'Chart', Icon: CandlestickChart },
    {
      id: 'menu',
      label: 'Menu',
      Icon: Menu,
      badge: openTradeCount > 0 ? openTradeCount : undefined,
    },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[60px] pb-[env(safe-area-inset-bottom)] bg-[#0a1222]/95 backdrop-blur-md border-t border-[#1e2d48] grid grid-cols-5 items-center px-1"
    >
      {primaryTabs.map(({ id, label, Icon, badge, runningBadge }) => {
        const isActive =
          activeTab === id || (id === 'menu' && MENU_SUBTABS.includes(activeTab));
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectTab(id)}
            className={`relative min-h-[44px] flex flex-col items-center justify-center gap-1 rounded-lg transition-colors ${
              isActive
                ? id === 'bot-builder'
                  ? 'text-[#ff444f]'
                  : 'text-sky-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Icon className="w-5 h-5" />
            <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
              {label}
            </span>
            {typeof badge === 'number' && badge > 0 && (
              <span className="absolute top-1 right-2.5 text-[9px] font-mono-num font-bold text-emerald-400">
                {badge}
              </span>
            )}
            {runningBadge && (
              <span className="absolute top-1 right-2 w-2 h-2 rounded-full bg-emerald-400" />
            )}
          </button>
        );
      })}
    </nav>
  );
};
