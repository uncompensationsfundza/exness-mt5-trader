import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompareArrows,
  Layers,
  ShieldAlert,
  Sliders,
  XCircle,
} from 'lucide-react';
import {
  AccountMarginMode,
  HedgeBasket,
  HedgeStatusState,
  ImmediateHedgeConfig,
  MarketSymbol,
} from '../types/trading';
import {
  formatHedgeStatusLabel,
  isHedgingSupportedAccount,
} from '../services/immediateHedgeManager';

interface HedgeMonitorPanelProps {
  config: ImmediateHedgeConfig;
  baskets: HedgeBasket[];
  markets: MarketSymbol[];
  accountCurrency?: string;
  marginMode?: AccountMarginMode;
  accountBlockedReason?: string | null;
  compact?: boolean;
  onCloseBasket: (basketId: string) => void;
  onOpenSettings?: () => void;
}

function statusBadgeClasses(status: HedgeStatusState): string {
  switch (status) {
    case 'MONITORING_ORIGINAL':
      return 'bg-sky-500/15 border-sky-500/40 text-sky-300';
    case 'ADVERSE_DETECTED':
      return 'bg-amber-500/20 border-amber-400/50 text-amber-200';
    case 'HEDGE_SUBMITTED':
      return 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200';
    case 'HEDGE_CONFIRMED':
    case 'BASKET_ACTIVE':
      return 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300';
    case 'HEDGE_REJECTED':
      return 'bg-rose-500/20 border-rose-400/50 text-rose-300';
    case 'BASKET_CLOSED':
      return 'bg-slate-700/40 border-slate-600/50 text-slate-300';
  }
}

export const HedgeMonitorPanel: React.FC<HedgeMonitorPanelProps> = ({
  config,
  baskets,
  markets,
  accountCurrency = 'USD',
  marginMode,
  accountBlockedReason,
  compact = false,
  onCloseBasket,
  onOpenSettings,
}) => {
  const modeSupport = isHedgingSupportedAccount(marginMode);
  const activeBaskets = baskets.filter((b) => b.status !== 'BASKET_CLOSED');
  const recentClosed = baskets
    .filter((b) => b.status === 'BASKET_CLOSED')
    .slice(0, compact ? 2 : 5);
  const displayedBaskets = [...activeBaskets, ...recentClosed];

  const primaryBasket = activeBaskets[0] ?? displayedBaskets[0] ?? null;
  const effectiveBlockedReason =
    accountBlockedReason || (!modeSupport.supported ? modeSupport.reason ?? null : null);

  const formatPx = (sym: string, val: number) => {
    if (!Number.isFinite(val) || val <= 0) return '—';
    const m = markets.find((x) => x.symbol.toLowerCase() === sym.toLowerCase());
    const dec = m ? m.decimals : sym.toUpperCase().includes('JPY') ? 3 : 2;
    return val.toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
    });
  };

  return (
    <section className="bg-gradient-to-b from-[#1a2230] to-[#131a25] border border-[#2a364b] rounded-md p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col gap-2.5">
      {/* Header + Immediate Hedge Status Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#253145]">
        <div className="flex flex-wrap items-center gap-2">
          <GitCompareArrows className="w-4 h-4 text-sky-400 shrink-0" />
          <h2 className="text-[13px] font-semibold text-white">
            Hedge Management &amp; Basket Monitor
          </h2>
          <span
            className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
              !modeSupport.supported
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                : config.enabled
                ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                : 'bg-slate-800 border-slate-600 text-slate-400'
            }`}
          >
            {!modeSupport.supported
              ? `UNSUPPORTED (${marginMode})`
              : config.enabled
              ? `ACTIVE · ${config.observationSeconds}s Obs · ${(config.hedgeRatio * 100).toFixed(0)}% Ratio`
              : 'OFF'}
          </span>

          {primaryBasket && (
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadgeClasses(
                primaryBasket.status
              )}`}
            >
              {formatHedgeStatusLabel(primaryBasket.status)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-slate-400 font-mono-num">
            Active Baskets: <strong className="text-white">{activeBaskets.length}</strong>
          </span>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#222d3f] hover:bg-[#2d3b52] border border-[#3a4a66] text-[11px] font-medium text-slate-200 cursor-pointer transition-colors"
            >
              <Sliders className="w-3 h-3 text-sky-400" />
              <span>Configure Hedge</span>
            </button>
          )}
        </div>
      </div>

      {/* Account Mode / Safety Warning */}
      {effectiveBlockedReason && (
        <div className="rounded border border-rose-500/45 bg-rose-950/35 px-2.5 py-2 flex items-start gap-2 text-[11px] text-rose-200">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{effectiveBlockedReason}</span>
        </div>
      )}

      {/* Baskets List / Table */}
      {displayedBaskets.length === 0 ? (
        <div className="py-3 text-center text-xs text-slate-400">
          {config.enabled
            ? 'Monitoring bot-managed AUTO positions for adverse moves after the observation period (manual & external EA trades are excluded).'
            : 'Immediate Opposite-Trade Hedge is currently OFF. Enable it in Settings → Immediate Hedge Management to protect new or active bot positions.'}
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[210px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#253145] text-slate-400 font-medium text-[11px]">
                <th className="py-1.5 px-2">Instrument / Status</th>
                <th className="py-1.5 px-2">Original Leg</th>
                <th className="py-1.5 px-2">Hedge Leg(s)</th>
                <th className="py-1.5 px-2 text-right">Ratio</th>
                <th className="py-1.5 px-2 text-right">Orig P&amp;L</th>
                <th className="py-1.5 px-2 text-right">Hedge P&amp;L</th>
                <th className="py-1.5 px-2 text-right">Net Basket P&amp;L</th>
                <th className="py-1.5 px-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f293a] font-mono-num">
              {displayedBaskets.map((basket) => {
                const openHedges = basket.hedges.filter((h) => h.isOpen);
                const hedgePnl = basket.hedges.reduce((s, h) => s + h.floatingProfit, 0);
                const latestHedge = basket.hedges[basket.hedges.length - 1] ?? null;
                const hasOpenLeg = basket.originalOpen || openHedges.length > 0;

                return (
                  <tr key={basket.basketId} className="hover:bg-[#1d2638]/60 align-top">
                    <td className="py-2 px-2 font-sans">
                      <div className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="font-semibold text-white">{basket.symbol}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${statusBadgeClasses(
                            basket.status
                          )}`}
                        >
                          {formatHedgeStatusLabel(basket.status)}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                        {basket.rejectionReason ? (
                          <span className="text-rose-300 inline-flex items-center gap-1">
                            <XCircle className="w-3 h-3 shrink-0" />
                            {basket.rejectionReason}
                          </span>
                        ) : (
                          <span>
                            {basket.statusDetail}
                            {basket.triggerPips > 0 && basket.status !== 'BASKET_CLOSED'
                              ? ` · Adverse: ${basket.adverseMovePips.toFixed(1)}/${basket.triggerPips} pips`
                              : ''}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-2 px-2 text-[11px]">
                      <div className="flex items-center gap-1">
                        <span
                          className={`font-sans font-bold ${
                            basket.originalSide === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {basket.originalSide}
                        </span>
                        <span className="text-slate-300">#{basket.originalTicket}</span>
                        {!basket.originalOpen && (
                          <span className="text-[9px] text-slate-500 font-sans">(Closed)</span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {basket.originalLots.toFixed(2)} @ {formatPx(basket.symbol, basket.originalEntryPrice)}
                      </div>
                    </td>

                    <td className="py-2 px-2 text-[11px]">
                      {latestHedge ? (
                        <div>
                          <div className="flex items-center gap-1">
                            <span
                              className={`font-sans font-bold ${
                                latestHedge.side === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {latestHedge.side}
                            </span>
                            <span className="text-slate-300">#{latestHedge.ticket}</span>
                            {latestHedge.partialFill && (
                              <span className="text-[9px] text-amber-300 font-sans">
                                (Partial {latestHedge.filledLots}/{latestHedge.requestedLots})
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {latestHedge.filledLots.toFixed(2)} @{' '}
                            {formatPx(basket.symbol, latestHedge.entryPrice)}
                            {basket.hedges.length > 1 ? ` (+${basket.hedges.length - 1} more)` : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500 font-sans text-[10px]">
                          {basket.status === 'HEDGE_REJECTED'
                            ? 'Not opened'
                            : 'No hedge triggered'}
                        </span>
                      )}
                    </td>

                    <td className="py-2 px-2 text-right text-slate-200 text-[11px]">
                      {basket.currentHedgeRatio > 0 ? `${basket.currentHedgeRatio.toFixed(2)}x` : '—'}
                    </td>

                    <td
                      className={`py-2 px-2 text-right text-[11px] font-semibold ${
                        basket.originalFloatingProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {basket.originalFloatingProfit >= 0 ? '+' : ''}
                      {basket.originalFloatingProfit.toFixed(2)}
                    </td>

                    <td
                      className={`py-2 px-2 text-right text-[11px] font-semibold ${
                        !latestHedge
                          ? 'text-slate-500'
                          : hedgePnl >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {latestHedge
                        ? `${hedgePnl >= 0 ? '+' : ''}${hedgePnl.toFixed(2)}`
                        : '—'}
                    </td>

                    <td
                      className={`py-2 px-2 text-right text-[11px] font-bold ${
                        basket.combinedNetPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      <div>
                        {basket.combinedNetPnL >= 0 ? '+' : ''}
                        {basket.combinedNetPnL.toFixed(2)} {accountCurrency}
                      </div>
                      <div className="text-[9px] text-slate-400 font-normal">
                        Target: +{config.basketNetProfitTarget.toFixed(2)}
                      </div>
                    </td>

                    <td className="py-2 px-2 text-right">
                      {hasOpenLeg ? (
                        <button
                          type="button"
                          onClick={() => onCloseBasket(basket.basketId)}
                          className="px-2 py-1 rounded bg-[#232e42] hover:bg-rose-600/80 border border-[#36455e] text-[10px] font-sans font-semibold text-slate-200 hover:text-white cursor-pointer transition-colors whitespace-nowrap"
                        >
                          Close Basket
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-sans">
                          {basket.status === 'BASKET_CLOSED' ? (
                            <CheckCircle2 className="w-3 h-3 text-slate-500" />
                          ) : (
                            <AlertTriangle className="w-3 h-3 text-amber-400" />
                          )}
                          Closed
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
