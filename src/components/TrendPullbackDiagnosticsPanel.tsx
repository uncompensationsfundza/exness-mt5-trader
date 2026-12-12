import React from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import {
  TrendPullbackConfig,
  MarketSymbol,
  OpenTrade,
} from '../types/trading';
import {
  buildTrendPullbackDiagnostics,
  formatBrokerServerTime,
  formatBrokerUtcOffsetLabel,
  TrendPullbackDiagnosticCode,
} from '../services/trendPullbackStrategy';

interface TrendPullbackDiagnosticsPanelProps {
  markets: MarketSymbol[];
  config: TrendPullbackConfig;
  openTrades: OpenTrade[];
  maxOpenTrades: number;
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  bridgeServerTimeSec?: number;
  bridgeUtcOffsetSec?: number;
  accountBalance: number;
  fallbackLots: number;
  onDisableSessionRestriction?: () => void;
}

function statusBadgeStyle(code: TrendPullbackDiagnosticCode): string {
  switch (code) {
    case 'SIGNAL READY':
      return 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300';
    case 'WAITING FOR CANDLES':
    case 'WAITING FOR QUOTE':
      return 'bg-amber-500/20 border-amber-400/50 text-amber-200';
    case 'SPREAD BLOCKED':
    case 'OUTSIDE SESSION':
    case 'EMA FILTER FAILED':
    case 'RSI FILTER FAILED':
    case 'COST / STRUCTURE FILTER':
    case 'MARKETWATCH FAILED':
      return 'bg-rose-500/15 border-rose-400/50 text-rose-300';
    case 'MAX TRADES REACHED':
    case 'POSITION ALREADY OPEN':
      return 'bg-sky-500/15 border-sky-400/50 text-sky-300';
    case 'UNAVAILABLE':
    case 'MARKET CLOSED':
    case 'TRADING DISABLED':
    case 'DISABLED':
      return 'bg-slate-700/50 border-slate-500/50 text-slate-300';
    case 'NO MACD CROSSOVER':
    default:
      return 'bg-amber-500/10 border-amber-500/35 text-amber-200';
  }
}

export const TrendPullbackDiagnosticsPanel: React.FC<TrendPullbackDiagnosticsPanelProps> = ({
  markets,
  config,
  openTrades,
  maxOpenTrades,
  selectedSymbol,
  onSelectSymbol,
  bridgeServerTimeSec,
  bridgeUtcOffsetSec,
  accountBalance,
  fallbackLots,
  onDisableSessionRestriction,
}) => {
  const diagnostics = buildTrendPullbackDiagnostics({
    markets,
    config,
    openTrades,
    maxOpenTrades,
    bridgeServerTimeSec,
    accountBalance,
    fallbackLots,
  });

  const readyCount = diagnostics.filter((d) => d.indicatorsReady).length;
  const serverClockDisplay =
    bridgeServerTimeSec && bridgeServerTimeSec > 1_000_000_000
      ? `${formatBrokerServerTime(bridgeServerTimeSec, true)} (${formatBrokerUtcOffsetLabel(bridgeUtcOffsetSec)})`
      : diagnostics.find((d) => d.serverTimeFormatted !== '--:--')?.serverTimeFormatted ?? '--:--';

  return (
    <section
      aria-label="Trend-Pullback Live Symbol Diagnostics"
      className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col gap-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#253145]">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-sky-400" />
          <h2 className="text-[13px] font-semibold text-white">
            Trend-Pullback Live Scanner Diagnostics ({readyCount}/{diagnostics.length} Ready)
          </h2>
          <span className="text-[10px] font-mono-num px-2 py-0.5 rounded bg-[#0d131d] border border-[#2b3950] text-slate-300">
            {config.entryTimeframe} · EMA{config.emaPeriod} · RSI{config.rsiPeriod} · MACD({config.macdFastPeriod},{config.macdSlowPeriod},{config.macdSignalPeriod}) · FX/Gold MaxSpread {config.maxSpreadPoints}pts
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0d131d] border border-[#2b3950] font-mono-num text-slate-200">
            <Clock className="w-3 h-3 text-sky-400" />
            Broker Time: {serverClockDisplay}
          </span>
          {config.enableSessionFilter ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/50 text-amber-200 font-semibold">
              <AlertTriangle className="w-3 h-3" />
              Session Filter ON ({String(config.startHour).padStart(2, '0')}:00–{String(config.endHour).padStart(2, '0')}:00)
              {onDisableSessionRestriction && (
                <button
                  type="button"
                  onClick={onDisableSessionRestriction}
                  className="ml-1 underline hover:text-white cursor-pointer"
                >
                  Allow All Market Hours
                </button>
              )}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold">
              <CheckCircle2 className="w-3 h-3" />
              Market Hours: Unrestricted (Open–Close)
            </span>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-[11px]">
          <thead>
            <tr className="text-slate-300 font-medium border-b border-[#253145]">
              <th className="py-1.5 px-2">MT5 Symbol</th>
              <th className="py-1.5 px-2">Candles</th>
              <th className="py-1.5 px-2">Session</th>
              <th className="py-1.5 px-2">Spread</th>
              <th className="py-1.5 px-2">EMA200[1]</th>
              <th className="py-1.5 px-2">RSI14[2]</th>
              <th className="py-1.5 px-2">MACD (1 vs 2)</th>
              <th className="py-1.5 px-2">Position Gate</th>
              <th className="py-1.5 px-2">Status &amp; Reason</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1f293a] font-mono-num">
            {diagnostics.map((d) => {
              const isSelected = d.resolvedSymbol === selectedSymbol;
              return (
                <tr
                  key={d.base}
                  className={`transition-colors ${
                    isSelected ? 'bg-[#223047]/80' : 'hover:bg-[#1a2435]/70'
                  }`}
                >
                  <td className="py-1.5 px-2 font-sans">
                    <button
                      type="button"
                      disabled={d.statusCode === 'UNAVAILABLE'}
                      onClick={() => {
                        if (d.statusCode !== 'UNAVAILABLE') {
                          onSelectSymbol(d.resolvedSymbol);
                        }
                      }}
                      className={`text-left font-semibold ${
                        d.statusCode === 'UNAVAILABLE'
                          ? 'text-rose-400 cursor-not-allowed'
                          : isSelected
                          ? 'text-amber-300 cursor-pointer'
                          : 'text-white hover:text-amber-200 cursor-pointer'
                      }`}
                    >
                      {d.resolvedSymbol}
                    </button>
                    {d.resolvedSymbol !== d.base && (
                      <div className="text-[10px] text-slate-400">{d.base}</div>
                    )}
                  </td>

                  <td className="py-1.5 px-2 whitespace-nowrap">
                    <span
                      className={
                        d.indicatorsReady ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'
                      }
                    >
                      {d.candleCount}/{d.requiredCandles}
                    </span>
                    <div className="text-[10px] font-sans text-slate-400">
                      {d.indicatorsReady ? 'Ready' : 'Warming'}
                    </div>
                  </td>

                  <td className="py-1.5 px-2 whitespace-nowrap">
                    <div className="text-slate-200">{d.serverTimeFormatted}</div>
                    <div
                      className={`text-[10px] font-sans ${
                        d.sessionStatus === 'OUTSIDE SESSION'
                          ? 'text-rose-300'
                          : 'text-emerald-300'
                      }`}
                    >
                      {d.sessionStatus}
                    </div>
                  </td>

                  <td className="py-1.5 px-2 whitespace-nowrap">
                    <span className={d.spreadOk ? 'text-slate-200' : 'text-rose-400 font-bold'}>
                      {d.spreadPoints} / {d.maxSpreadPoints}
                    </span>
                    <div className={`text-[10px] font-sans ${d.spreadOk ? 'text-emerald-300' : 'text-rose-400'}`}>
                      {d.spreadOk ? 'OK' : 'BLOCKED'}
                    </div>
                  </td>

                  <td className="py-1.5 px-2 whitespace-nowrap">
                    {d.close1 !== null && d.ema200_1 !== null ? (
                      <>
                        <div className="text-slate-200">
                          {d.close1.toFixed(d.decimals)} / {d.ema200_1.toFixed(d.decimals)}
                        </div>
                        <div
                          className={`text-[10px] font-sans font-semibold ${
                            d.emaStatus === 'ABOVE EMA200'
                              ? 'text-emerald-400'
                              : d.emaStatus === 'BELOW EMA200'
                              ? 'text-rose-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {d.emaStatus}
                        </div>
                      </>
                    ) : (
                      <span className="text-slate-500 font-sans">Warming</span>
                    )}
                  </td>

                  <td className="py-1.5 px-2 whitespace-nowrap">
                    {d.rsi2 !== null ? (
                      <>
                        <div className="text-slate-100">{d.rsi2.toFixed(1)}</div>
                        <div
                          className={`text-[10px] font-sans ${
                            d.rsi2 < config.rsiBuyMax
                              ? 'text-emerald-300'
                              : d.rsi2 > config.rsiSellMin
                              ? 'text-rose-300'
                              : 'text-slate-400'
                          }`}
                        >
                          {d.rsi2 < config.rsiBuyMax
                            ? `< ${config.rsiBuyMax} BUY`
                            : d.rsi2 > config.rsiSellMin
                            ? `> ${config.rsiSellMin} SELL`
                            : 'Neutral'}
                        </div>
                      </>
                    ) : (
                      <span className="text-slate-500 font-sans">Warming</span>
                    )}
                  </td>

                  <td className="py-1.5 px-2 whitespace-nowrap">
                    {d.macdMain1 !== null && d.macdSignal1 !== null ? (
                      <>
                        <div
                          className={`font-sans font-semibold ${
                            d.macdStatus === 'BULL CROSS'
                              ? 'text-emerald-400'
                              : d.macdStatus === 'BEAR CROSS'
                              ? 'text-rose-400'
                              : 'text-slate-300'
                          }`}
                        >
                          {d.macdStatus}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {(d.macdMain1 - d.macdSignal1) >= 0 ? '+' : ''}
                          {(d.macdMain1 - d.macdSignal1).toFixed(d.decimals)}
                        </div>
                      </>
                    ) : (
                      <span className="text-slate-500 font-sans">Warming</span>
                    )}
                  </td>

                  <td className="py-1.5 px-2 whitespace-nowrap font-sans">
                    <span
                      className={
                        d.openPositionCount > 0 || d.positionRestriction.startsWith('Max')
                          ? 'text-sky-300 font-semibold'
                          : 'text-slate-400'
                      }
                    >
                      {d.positionRestriction}
                    </span>
                  </td>

                  <td className="py-1.5 px-2 font-sans">
                    <span
                      className={`inline-block text-[10px] font-bold px-1.5 py-0.5 rounded border ${statusBadgeStyle(
                        d.statusCode
                      )}`}
                    >
                      {d.statusCode}
                    </span>
                    <div className="text-[10px] text-slate-300 mt-0.5 max-w-[290px] truncate" title={d.reason}>
                      {d.reason}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
