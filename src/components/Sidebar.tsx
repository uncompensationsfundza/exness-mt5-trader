import React from 'react';
import { Briefcase, FileText, Home, Info, Settings } from 'lucide-react';
import { NavTab } from '../types/trading';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  openTradeCount: number;
}

const NAV_ITEMS: { id: NavTab; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', Icon: Home },
  { id: 'open-trades', label: 'Open Trades', Icon: Briefcase },
  { id: 'settings', label: 'Settings', Icon: Settings },
  { id: 'logs', label: 'Logs', Icon: FileText },
  { id: 'about', label: 'About', Icon: Info },
];

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, onSelectTab, openTradeCount }) => {
  return (
    <aside className="w-[82px] shrink-0 bg-gradient-to-b from-[#171f2d] to-[#111722] border-r border-[#253145] flex flex-col items-center py-2.5 select-none">
      <nav className="w-full flex flex-col gap-1 px-1.5" aria-label="Primary Terminal Navigation">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`relative w-full flex flex-col items-center justify-center gap-1.5 py-3 px-1 rounded-md text-[11px] font-medium transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 ${
                isActive
                  ? 'bg-gradient-to-b from-[#333c4b] to-[#232b38] text-amber-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_2px_6px_rgba(0,0,0,0.4)] border border-[#4a5568]/60'
                  : 'text-slate-300 hover:text-white hover:bg-[#1e2736]/80 border border-transparent'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-amber-400"
                />
              )}
              <div className="relative">
                <Icon
                  className={`w-5 h-5 ${
                    isActive ? 'text-amber-400' : 'text-slate-300'
                  }`}
                />
                {id === 'open-trades' && openTradeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-emerald-500 text-[10px] font-bold text-slate-950 flex items-center justify-center font-mono-num">
                    {openTradeCount}
                  </span>
                )}
              </div>
              <span className="whitespace-nowrap leading-none">{label}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
};
