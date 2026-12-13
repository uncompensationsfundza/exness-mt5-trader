import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  RefreshCw,
  ShieldAlert,
  Sliders,
  XCircle,
} from 'lucide-react';
import {
  AccountMarginMode,
  AutomaticRecoveryConfig,
  MarketSymbol,
  RecoveryBasket,
  RecoveryStatusState,
} from '../types/trading';
import { isHedgingSupportedAccount } from '../services/immediateHedgeManager';
import { formatRecoveryStatusLabel } from '../services/automaticRecoveryManager';

interface RecoveryMonitorPanelProps {
  config: AutomaticRecoveryConfig;
  baskets: RecoveryBasket[];
  markets: MarketSymbol[];
  accountCurrency?: string;
  marginMode?: AccountMarginMode;
  accountBlockedReason?: string | null;
  compact?: boolean;
  onCloseBasket: (basketId: string) => void;
  onOpenSettings?: () => void;
}

function statusBadgeClasses(status: RecoveryStatusState): string {
  switch (status) {
    case 'MONITORING_ORIGINAL':
      return 'bg-amber-500/15 border-amber-500/40 text-amber-300';
    case 'LOSS_TRIGGER_REACHED':
      return 'bg-orange-500/20 border-orange-400/50 text-orange-200';
    case 'RECOVERY_SUBMITTED':
      return 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200';
    case 'RECOVERY_ACTIVE':
      return 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300';
    case 'RECOVERY_REJECTED':
      return 'bg-rose-500/20 border-rose-400/50 text-rose-300';
    case 'RECOVERY_CLOSED':
      return 'bg-slate-700/40 border-slate-600/50 text-slate-300';
  }
}

export const RecoveryMonitorPanel: React.FC<RecoveryMonitorPanelProps> = ({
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
  const activeBaskets = baskets.filter((b) => b.status !== 'RECOVERY_CLOSED');
  const recentClosed = baskets
    .filter((b) => b.status === 'RECOVERY_CLOSED')
    .slice(0, compact ? 2 : 5);
  const displayedBaskets = [...activeBaskets, ...recentClosed];

  const primaryBasket = activeBaskets[0] ?? displayedBaskets[0] ?? null;
  const effectiveBlockedReason =
    accountBlockedReason ||
    (!modeSupport.supported
      ? `Automatic Recovery Trade System is disabled on ${marginMode} accounts because opposite trades net/close the original position instead of forming a recovery basket.`
      : null);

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
    <section className="bg-gradient-to-b from-[#1c212d] to-[#131823] border border-[#3a3628] rounded-md p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#2c2b26]">
        <div className="flex flex-wrap items-center gap-2">
          <RefreshCw className="w-4 h-4 text-amber-400 shrink-0" />
          <h2 className="text-[13px] font-semibold text-white">
            Automatic Recovery Trade System
          </h2>
          <span
            className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
              !modeSupport.supported
                ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                : config.enabled
                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                : 'bg-slate-800 border-slate-600 text-slate-400'
            }`}
          >
            {!modeSupport.supported
              ? `UNSUPPORTED (${marginMode})`
              : config.enabled
              ? `ACTIVE · ${config.tradesPerBatch} Trades/Batch · Max ${config.maxBatches} Batches`
              : 'OFF'}
          </span>

          <span className="px-2 py-0.5 rounded border bg-[#0e141e] border-slate-600/70 text-[10px] font-semibold text-slate-300">
            Martingale: OFF
          </span>

          {primaryBasket && (
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${statusBadgeClasses(
                primaryBasket.status
              )}`}
            >
              {formatRecoveryStatusLabel(primaryBasket.status)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <span className="text-slate-400 font-mono-num">
            Active Recovery Baskets: <strong className="text-white">{activeBaskets.length}</strong>
          </span>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#222d3f] hover:bg-[#2d3b52] border border-[#3a4a66] text-[11px] font-medium text-slate-200 cursor-pointer transition-colors"
            >
              <Sliders className="w-3 h-3 text-amber-400" />
              <span>Configure Recovery</span>
            </button>
          )}
        </div>
      </div>

      {effectiveBlockedReason && (
        <div className="rounded border border-rose-500/45 bg-rose-950/35 px-2.5 py-2 flex items-start gap-2 text-[11px] text-rose-200">
          <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{effectiveBlockedReason}</span>
        </div>
      )}

      {displayedBaskets.length === 0 ? (
        <div className="py-3 text-center text-xs text-slate-400">
          {config.enabled
            ? `Monitoring eligible original trades for ${
                config.lossTriggerMode === 'LOSS_AMOUNT'
                  ? `-${config.triggerLossAmount.toFixed(2)} ${accountCurrency} loss`
                  : `${config.triggerAdversePips} pips adverse move`
              } to open ${config.tradesPerBatch} opposite recovery trades per batch (up to ${config.maxBatches} batches, Martingale OFF).`
            : 'Automatic Recovery Trade System is currently OFF. Enable it in Settings → Automatic Recovery Trade System.'}
        </div>
      ) : (
        <div className="overflow-x-auto max-h-[210px] overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#253145] text-slate-400 font-medium text-[11px]">
                <th className="py-1.5 px-2">Instrument / Status</th>
                <th className="py-1.5 px-2">Original Trade</th>
                <th className="py-1.5 px-2">Recovery Batches &amp; Legs</th>
                <th className="py-1.5 px-2 text-right">Orig P&amp;L</th>
                <th className="py-1.5 px-2 text-right">Recovery P&amp;L</th>
                <th className="py-1.5 px-2 text-right">Net Basket P&amp;L</th>
                <th className="py-1.5 px-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f293a] font-mono-num">
              {displayedBaskets.map((basket) => {
                const openLegs = basket.legs.filter((l) => l.isOpen);
                const recoveryPnl = basket.legs.reduce((s, l) => s + l.floatingProfit, 0);
                const openRecLots = openLegs.reduce((s, l) => s + l.filledLots, 0);
                const hasOpenLeg = basket.originalOpen || openLegs.length > 0;
                const oppSide = basket.originalSide === 'BUY' ? 'SELL' : 'BUY';

                return (
                  <tr key={basket.basketId} className="hover:bg-[#1d2638]/60 align-top">
                    <td className="py-2 px-2 font-sans">
                      <div className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span className="font-semibold text-white">{basket.symbol}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${statusBadgeClasses(
                            basket.status
                          )}`}
                        >
                          {formatRecoveryStatusLabel(basket.status)}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                        {basket.rejectionReason ? (
                          <span className="text-rose-300 inline-flex items-center gap-1">
                            <XCircle className="w-3 h-3 shrink-0" />
                            {basket.rejectionReason}
                          </span>
                        ) : (
                          <span>{basket.statusDetail}</span>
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
                      {basket.legs.length > 0 ? (
                        <div>
                          <div className="flex items-center gap-1">
                            <span
                              className={`font-sans font-bold ${
                                oppSide === 'BUY' ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {oppSide}
                            </span>
                            <span className="text-slate-200">
                              Batch {basket.batchesOpened}/{config.maxBatches}
                            </span>
                            <span className="text-slate-400">
                              ({openLegs.length}/{basket.legs.length} legs open)
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Open Vol: {openRecLots.toFixed(2)} lots
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-500 font-sans text-[10px]">
                          {basket.status === 'RECOVERY_REJECTED'
                            ? 'Not opened'
                            : 'Waiting for loss trigger'}
                        </span>
                      )}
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
                        basket.legs.length === 0
                          ? 'text-slate-500'
                          : recoveryPnl >= 0
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                      }`}
                    >
                      {basket.legs.length > 0
                        ? `${recoveryPnl >= 0 ? '+' : ''}${recoveryPnl.toFixed(2)}`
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
                        Target: +{config.basketProfitTarget.toFixed(2)}
                        {config.enableMaxBasketLoss
                          ? ` · Stop: -${config.maxBasketLoss.toFixed(2)}`
                          : ''}
                      </div>
                    </td>

                    <td className="py-2 px-2 text-right">
                      {hasOpenLeg ? (
                        <button
                          type="button"
                          onClick={() => onCloseBasket(basket.basketId)}
                          className="px-2 py-1 rounded bg-[#232e42] hover:bg-rose-600/80 border border-[#36455e] text-[10px] font-sans font-semibold text-slate-200 hover:text-white cursor-pointer transition-colors whitespace-nowrap"
                        >
                          Close All Basket
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-sans">
                          {basket.status === 'RECOVERY_CLOSED' ? (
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
