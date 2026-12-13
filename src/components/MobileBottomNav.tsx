import React, { useState } from 'react';
import {
  BarChart2,
  FileText,
  Home,
  Info,
  MoreHorizontal,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { NavTab } from '../types/trading';

interface MobileBottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenMobileApp: () => void;
  activeRecoveryCount: number;
  openTradeCount: number;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onSelectTab,
  onOpenMobileApp,
  activeRecoveryCount,
  openTradeCount,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);

  const primaryTabs: {
    id: NavTab;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'dashboard', label: 'Home', Icon: Home },
    { id: 'strategies', label: 'Strategies', Icon: BarChart2 },
    {
      id: 'recovery',
      label: 'Recovery',
      Icon: RefreshCw,
      badge: activeRecoveryCount > 0 ? activeRecoveryCount : openTradeCount,
    },
    { id: 'risk-control', label: 'Risk', Icon: ShieldCheck },
  ];

  const isSecondaryActive =
    activeTab === 'settings' || activeTab === 'logs' || activeTab === 'about';

  return (
    <>
      {drawerOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full bg-[#0e172a] border-t border-[#243554] rounded-t-3xl p-4 pb-6 flex flex-col gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-slate-600 rounded-full mx-auto mb-1" />
            <div className="flex items-center justify-between px-1 pb-2 border-b border-[#1d2b44]">
              <span className="text-sm font-semibold text-white">Terminal Menu</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-[#18253f]"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                onOpenMobileApp();
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-sky-500/15 border border-sky-400/40 text-sky-200 flex items-center gap-3 text-sm font-medium"
            >
              <Smartphone className="w-5 h-5 text-sky-400 shrink-0" />
              <span>Mobile App &amp; Android APK</span>
            </button>

            {[
              { id: 'settings' as NavTab, label: 'Settings & Broker Paths', Icon: Settings },
              { id: 'logs' as NavTab, label: 'Execution Logs', Icon: FileText },
              { id: 'about' as NavTab, label: 'About MT5 Multi-Broker', Icon: Info },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSelectTab(id);
                  setDrawerOpen(false);
                }}
                className={`w-full min-h-[48px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors ${
                  activeTab === id
                    ? 'bg-[#1d75e8] text-white'
                    : 'bg-[#131f36] text-slate-200 hover:bg-[#1a2947]'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile Terminal Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[60px] pb-[env(safe-area-inset-bottom)] bg-[#0a1222]/95 backdrop-blur-md border-t border-[#1e2d48] grid grid-cols-5 items-center px-1"
      >
        {primaryTabs.map(({ id, label, Icon, badge }) => {
          const isActive =
            activeTab === id || (id === 'recovery' && activeTab === 'open-trades');
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-1 rounded-lg transition-colors ${
                isActive ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                {label}
              </span>
              {typeof badge === 'number' && badge > 0 && (
                <span className="absolute top-1 right-3 text-[9px] font-mono-num font-bold text-emerald-400">
                  {badge}
                </span>
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-1 rounded-lg transition-colors ${
            isSecondaryActive ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
            More
          </span>
        </button>
      </nav>
    </>
  );
};
