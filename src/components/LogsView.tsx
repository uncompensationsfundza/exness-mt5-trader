import React, { useState } from 'react';
import { FileText, Search, Trash2 } from 'lucide-react';
import { ActivityLogItem, LogLevel } from '../types/trading';

interface LogsViewProps {
  logs: ActivityLogItem[];
  onClearLogs: () => void;
}

export const LogsView: React.FC<LogsViewProps> = ({ logs, onClearLogs }) => {
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | LogLevel>('all');

  const filtered = logs.filter((item) => {
    const matchesLevel = levelFilter === 'all' || item.level === levelFilter;
    const matchesQuery =
      query.trim() === '' ||
      item.message.toLowerCase().includes(query.toLowerCase()) ||
      item.timestamp.includes(query);
    return matchesLevel && matchesQuery;
  });

  return (
    <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md overflow-hidden flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#253145] bg-[#1b2433]">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-slate-200" />
          <h2 className="text-sm font-semibold text-white">Trading Activity Audit Log ({filtered.length})</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter logs..."
              className="bg-[#0e141e] border border-[#2f3d54] rounded pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          <div className="flex items-center bg-[#0e141e] border border-[#2f3d54] rounded p-0.5 text-[11px]">
            {(['all', 'success', 'info', 'warning', 'error'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`px-2 py-1 rounded capitalize cursor-pointer transition-colors ${
                  levelFilter === lvl ? 'bg-[#253247] text-white font-semibold' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#232e42] hover:bg-rose-950/70 border border-[#384863] text-xs font-medium text-slate-200 cursor-pointer transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Log</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#1e2738]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No activity log entries match your current filter.
          </div>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="flex items-center gap-3 px-4 py-2.5 text-xs hover:bg-[#1a2232]/70">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  item.level === 'success'
                    ? 'bg-emerald-500'
                    : item.level === 'warning'
                    ? 'bg-amber-400'
                    : item.level === 'error'
                    ? 'bg-rose-500'
                    : 'bg-sky-500'
                }`}
              />
              <span className="font-mono-num text-slate-400 whitespace-nowrap">{item.timestamp}</span>
              <span className="text-slate-200">{item.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
