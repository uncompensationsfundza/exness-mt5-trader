import React from 'react';
import { ArrowDownRight, ArrowUpRight, Briefcase, History, X } from 'lucide-react';
import {
  AccountMarginMode,
  AutomaticRecoveryConfig,
  ClosedTrade,
  DataSourceMode,
  HedgeBasket,
  ImmediateHedgeConfig,
  MarketSymbol,
  OpenTrade,
  OrderSide,
  RecoveryBasket,
} from '../types/trading';
import { HedgeMonitorPanel } from './HedgeMonitorPanel';
import { RecoveryMonitorPanel } from './RecoveryMonitorPanel';
import { isHedgeOrderComment } from '../services/immediateHedgeManager';
import { isRecoveryOrderComment } from '../services/automaticRecoveryManager';

interface OpenTradesViewProps {
  dataSourceMode: DataSourceMode;
  accountCurrency?: string;
  marginMode?: AccountMarginMode;
  immediateHedge?: ImmediateHedgeConfig;
  hedgeBaskets?: HedgeBasket[];
  hedgeAccountBlockedReason?: string | null;
  onCloseHedgeBasket?: (basketId: string) => void;
  onOpenHedgeSettings?: () => void;
  automaticRecovery?: AutomaticRecoveryConfig;
  recoveryBaskets?: RecoveryBasket[];
  recoveryAccountBlockedReason?: string | null;
  onCloseRecoveryBasket?: (basketId: string) => void;
  onOpenRecoverySettings?: () => void;
  openTrades: OpenTrade[];
  closedTrades: ClosedTrade[];
  markets: MarketSymbol[];
  selectedSymbol: string;
  onSelectSymbol: (sym: string) => void;
  manualLots: number;
  onChangeLots: (lots: number) => void;
  onManualTrade: (side: OrderSide) => void;
  onCloseTrade: (id: number) => void;
  onCloseAllTrades: () => void;
}

export const OpenTradesView: React.FC<OpenTradesViewProps> = ({
  dataSourceMode,
  accountCurrency = 'USD',
  marginMode,
  immediateHedge,
  hedgeBaskets = [],
  hedgeAccountBlockedReason = null,
  onCloseHedgeBasket,
  onOpenHedgeSettings,
  automaticRecovery,
  recoveryBaskets = [],
  recoveryAccountBlockedReason = null,
  onCloseRecoveryBasket,
  onOpenRecoverySettings,
  openTrades,
  closedTrades,
  markets,
  selectedSymbol,
  onSelectSymbol,
  manualLots,
  onChangeLots,
  onManualTrade,
  onCloseTrade,
  onCloseAllTrades,
}) => {
  const activeMarket = markets.find((m) => m.symbol === selectedSymbol) ?? markets[0];
  const totalFloating = openTrades.reduce((acc, t) => acc + t.profit, 0);
  const totalClosed = closedTrades.reduce((acc, t) => acc + t.profit, 0);

  const formatPrice = (sym: string, val: number) => {
    const m = markets.find((x) => x.symbol === sym);
    const d = m ? m.decimals : 2;
    return val.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };

  return (
    <div className="flex flex-col gap-3 h-full">
      {/* Quick Manual Order Bar */}
      <div className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">
              Position Manager ({dataSourceMode === 'LIVE_MT5' ? 'Live MT5' : 'Simulation'}
              {marginMode && marginMode !== 'UNKNOWN' ? ` · ${marginMode}` : ''})
            </h2>
          </div>
          {activeMarket && (
            <select
              value={selectedSymbol}
              onChange={(e) => onSelectSymbol(e.target.value)}
              className="bg-[#0e141e] border border-[#2f3d54] rounded px-2.5 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-amber-400"
            >
              {markets.map((m) => (
                <option key={m.symbol} value={m.symbol}>
                  {m.symbol} ({m.displayName})
                </option>
              ))}
            </select>
          )}
          <select
            value={manualLots}
            onChange={(e) => onChangeLots(Number(e.target.value))}
            aria-label="Manual Lot Size"
            className="bg-[#0e141e] border border-[#2f3d54] rounded px-2.5 py-1.5 text-xs font-mono-num text-white focus:outline-none focus:border-amber-400"
          >
            {[0.01, 0.05, 0.10, 0.25, 0.50, 1.00].map((lot) => (
              <option key={lot} value={lot}>
                {lot.toFixed(2)} Lots
              </option>
            ))}
          </select>
        </div>

        {activeMarket && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onManualTrade('BUY')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-gradient-to-b from-[#1ec95c] to-[#139140] hover:brightness-110 border border-emerald-400/50 text-xs font-bold text-white shadow-sm cursor-pointer transition-all whitespace-nowrap"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>BUY {formatPrice(activeMarket.symbol, activeMarket.ask)}</span>
            </button>
            <button
              type="button"
              onClick={() => onManualTrade('SELL')}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-gradient-to-b from-[#ea3c3c] to-[#b51d1d] hover:brightness-110 border border-rose-400/50 text-xs font-bold text-white shadow-sm cursor-pointer transition-all whitespace-nowrap"
            >
              <ArrowDownRight className="w-3.5 h-3.5" />
              <span>SELL {formatPrice(activeMarket.symbol, activeMarket.bid)}</span>
            </button>
            {openTrades.length > 0 && (
              <button
                type="button"
                onClick={onCloseAllTrades}
                className="px-3 py-1.5 rounded bg-[#232d3f] hover:bg-rose-950/70 border border-[#3a4963] hover:border-rose-500/50 text-xs font-semibold text-slate-200 hover:text-rose-200 cursor-pointer transition-colors whitespace-nowrap"
              >
                Close All ({openTrades.length})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Linked Hedge Baskets & Real-Time Hedge Monitor */}
      {immediateHedge && (
        <HedgeMonitorPanel
          config={immediateHedge}
          baskets={hedgeBaskets}
          accountCurrency={accountCurrency}
          marginMode={marginMode}
          accountBlockedReason={hedgeAccountBlockedReason}
          markets={markets}
          onCloseBasket={(basketId) => onCloseHedgeBasket?.(basketId)}
          onOpenSettings={onOpenHedgeSettings}
        />
      )}

      {/* Separate Automatic Recovery Trade System Monitor */}
      {automaticRecovery && (
        <RecoveryMonitorPanel
          config={automaticRecovery}
          baskets={recoveryBaskets}
          accountCurrency={accountCurrency}
          marginMode={marginMode}
          accountBlockedReason={recoveryAccountBlockedReason}
          markets={markets}
          onCloseBasket={(basketId) => onCloseRecoveryBasket?.(basketId)}
          onOpenSettings={onOpenRecoverySettings ?? onOpenHedgeSettings}
        />
      )}

      {/* Open Positions Table */}
      <div className="bg-gradient-to-b from-[#18202d] to-[#121823] border border-[#2a364b] rounded-md overflow-hidden flex-1 flex flex-col min-h-[220px]">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#253145] bg-[#1a2230]">
          <span className="text-sm font-semibold text-white">
            Active Positions ({openTrades.length})
          </span>
          <span className="text-xs font-mono-num text-slate-300">
            Floating P&amp;L:{' '}
            <span className={totalFloating >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
              {totalFloating >= 0 ? '+' : ''}
              {totalFloating.toFixed(2)} {accountCurrency}
            </span>
          </span>
        </div>

        {openTrades.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate-400 text-sm">
            <p className="text-slate-300 font-medium mb-1">No open trades at the moment</p>
            <p className="text-xs text-slate-500">
              Use Manual BUY / SELL above or enable Auto Trade on the Dashboard to open a position.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#253145] text-slate-400 font-medium">
                  <th className="py-2.5 px-3">Ticket</th>
                  <th className="py-2.5 px-3">Symbol</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Source</th>
                  <th className="py-2.5 px-3 text-right">Lots</th>
                  <th className="py-2.5 px-3 text-right">Entry Price</th>
                  <th className="py-2.5 px-3 text-right">Current</th>
                  <th className="py-2.5 px-3 text-right">SL</th>
                  <th className="py-2.5 px-3 text-right">TP</th>
                  <th className="py-2.5 px-3 text-right">Profit</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f293a] font-mono-num">
                {openTrades.map((trade) => {
                  const mkt = markets.find((x) => x.symbol === trade.symbol);
                  const livePx =
                    trade.currentPrice ??
                    (mkt ? (trade.type === 'BUY' ? mkt.bid : mkt.ask) : trade.entryPrice);
                  return (
                    <tr key={trade.id} className="hover:bg-[#1e2838]/70 transition-colors">
                      <td className="py-2.5 px-3 text-slate-400">{trade.id}</td>
                      <td className="py-2.5 px-3 font-sans font-semibold text-white">{trade.symbol}</td>
                      <td className="py-2.5 px-3 font-sans font-bold">
                        <span className={trade.type === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}>
                          {trade.type}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-sans text-slate-400 text-[11px]">
                        {trade.source}
                        {isHedgeOrderComment(trade.comment) && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-400/40 text-[9px] font-semibold text-sky-300">
                            HEDGE
                          </span>
                        )}
                        {isRecoveryOrderComment(trade.comment) && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/40 text-[9px] font-semibold text-amber-300">
                            RECOVERY
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-200">{trade.lots.toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right text-slate-200">
                        {formatPrice(trade.symbol, trade.entryPrice)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-300">
                        {formatPrice(trade.symbol, livePx)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-300">
                        {trade.sl > 0 ? formatPrice(trade.symbol, trade.sl) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-300">
                        {trade.tp > 0 ? formatPrice(trade.symbol, trade.tp) : '—'}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-semibold ${
                          trade.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {trade.profit >= 0 ? '+' : ''}
                        {trade.profit.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onCloseTrade(trade.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#232e42] hover:bg-rose-600/80 border border-[#36455e] text-[11px] font-sans font-medium text-slate-200 hover:text-white cursor-pointer transition-colors"
                        >
                          <X className="w-3 h-3" />
                          <span>Close</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Closed History Table */}
      <div className="bg-gradient-to-b from-[#18202d] to-[#121823] border border-[#2a364b] rounded-md overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2 border-b border-[#253145] bg-[#1a2230]">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-amber-400" />
            <span className="text-sm font-semibold text-white">
              Closed Trade History ({closedTrades.length})
            </span>
          </div>
          <span className="text-xs font-mono-num text-slate-300">
            Realized:{' '}
            <span className={totalClosed >= 0 ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
              {totalClosed >= 0 ? '+' : ''}
              {totalClosed.toFixed(2)} {accountCurrency}
            </span>
          </span>
        </div>

        {closedTrades.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500">
            No closed trades in this session yet.
          </div>
        ) : (
          <div className="overflow-x-auto max-h-[180px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#253145] text-slate-400 font-medium">
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">Symbol</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3 text-right">Lots</th>
                  <th className="py-2 px-3 text-right">Entry</th>
                  <th className="py-2 px-3 text-right">Exit</th>
                  <th className="py-2 px-3">Reason</th>
                  <th className="py-2 px-3 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f293a] font-mono-num">
                {closedTrades.map((t) => (
                  <tr key={`${t.id}-${t.closedAt}`} className="hover:bg-[#1e2838]/60">
                    <td className="py-2 px-3 text-slate-400">{t.id}</td>
                    <td className="py-2 px-3 font-sans font-semibold text-white">{t.symbol}</td>
                    <td className={`py-2 px-3 font-sans font-bold ${t.type === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {t.type}
                    </td>
                    <td className="py-2 px-3 text-right text-slate-300">{t.lots.toFixed(2)}</td>
                    <td className="py-2 px-3 text-right text-slate-300">{formatPrice(t.symbol, t.entryPrice)}</td>
                    <td className="py-2 px-3 text-right text-slate-300">{formatPrice(t.symbol, t.closePrice)}</td>
                    <td className="py-2 px-3 font-sans text-slate-400">{t.closeReason}</td>
                    <td className={`py-2 px-3 text-right font-semibold ${t.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {t.profit >= 0 ? '+' : ''}
                      {t.profit.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
