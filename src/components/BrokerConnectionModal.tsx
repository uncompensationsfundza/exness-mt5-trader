import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Link2,
  Monitor,
  RefreshCw,
  Server,
  Shield,
  X,
} from 'lucide-react';
import { AccountInfo, BridgeStatus, MT5TerminalInfo } from '../types/trading';

interface BrokerConnectionModalProps {
  open: boolean;
  onClose: () => void;
  isLiveConnected: boolean;
  bridgeStatus: BridgeStatus | null;
  liveAccount: AccountInfo | null;
  bridgeConnecting: boolean;
  bridgeError: string | null;
  configuredTerminalPath: string;
  terminals: MT5TerminalInfo[];
  loadingTerminals: boolean;
  onRefreshTerminals: () => Promise<void>;
  onSelectTerminal: (path: string) => Promise<void>;
  onBrowseTerminal: () => Promise<string | null>;
  onConnectBridge: () => Promise<void>;
  onUseSimulation: () => void;
}

export const BrokerConnectionModal: React.FC<BrokerConnectionModalProps> = ({
  open,
  onClose,
  isLiveConnected,
  bridgeStatus,
  liveAccount,
  bridgeConnecting,
  bridgeError,
  configuredTerminalPath,
  terminals,
  loadingTerminals,
  onRefreshTerminals,
  onSelectTerminal,
  onBrowseTerminal,
  onConnectBridge,
  onUseSimulation,
}) => {
  const [manualPath, setManualPath] = useState<string>(configuredTerminalPath);
  const [switchingPath, setSwitchingPath] = useState<string | null>(null);
  const [browseNotice, setBrowseNotice] = useState<string | null>(null);

  useEffect(() => {
    setManualPath(configuredTerminalPath);
  }, [configuredTerminalPath, open]);

  if (!open) return null;

  const activePath = bridgeStatus?.terminalPath || configuredTerminalPath;
  const connectedCompany = liveAccount?.company || bridgeStatus?.company || '';
  const connectedServer = liveAccount?.server || bridgeStatus?.server || '';
  const marginMode = liveAccount?.marginMode || bridgeStatus?.marginMode || 'UNKNOWN';

  const handleApplyPath = async (targetPath: string) => {
    setBrowseNotice(null);
    setSwitchingPath(targetPath || '__auto__');
    try {
      await onSelectTerminal(targetPath);
    } finally {
      setSwitchingPath(null);
    }
  };

  const handleBrowse = async () => {
    setBrowseNotice(null);
    const chosen = await onBrowseTerminal();
    if (chosen) {
      setManualPath(chosen);
      await handleApplyPath(chosen);
    } else if (chosen === null) {
      setBrowseNotice(
        'Native file dialog is only available on Windows desktop; enter your terminal64.exe path directly if running remotely.'
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-4">
      <div className="w-full max-w-2xl bg-[#161e2b] border border-[#30405a] rounded-xl shadow-2xl p-4 sm:p-5 flex flex-col gap-4 max-h-[calc(100dvh-1.5rem)] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-[#253145] pb-2.5">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-white">
              Universal MT5 Broker Connection &amp; Terminal Selector
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Connection Wizard"
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Connected Broker Summary */}
        <div
          className={`rounded-md border p-3 text-xs flex flex-col gap-2 ${
            isLiveConnected
              ? 'bg-emerald-950/35 border-emerald-500/40 text-emerald-100'
              : 'bg-[#0d131d] border-[#253145] text-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              {isLiveConnected ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Connected to MetaTrader 5 Terminal</span>
                </>
              ) : (
                <>
                  <Server className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    {bridgeStatus?.bridgeRunning
                      ? 'Bridge Active — Waiting for Logged-In MT5 Terminal'
                      : 'Local Bridge on 127.0.0.1:18765'}
                  </span>
                </>
              )}
            </div>
            {isLiveConnected && (
              <span className="font-mono-num text-[11px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/40 text-emerald-200">
                {bridgeStatus?.accountMode || 'DEMO'} · {marginMode}
              </span>
            )}
          </div>

          {isLiveConnected ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] font-mono-num pt-1 border-t border-emerald-500/20">
              <div>
                Broker: <span className="text-white font-semibold">{connectedCompany || 'MT5 Broker'}</span>
              </div>
              <div>
                Server: <span className="text-white font-semibold">{connectedServer || 'Connected'}</span>
              </div>
              {liveAccount && (
                <>
                  <div>
                    Account: <span className="text-white font-semibold">{liveAccount.login}</span>
                  </div>
                  <div>
                    Currency / Leverage:{' '}
                    <span className="text-white font-semibold">
                      {liveAccount.currency} · 1:{liveAccount.leverage}
                    </span>
                  </div>
                </>
              )}
              {activePath && (
                <div className="sm:col-span-2 truncate text-slate-300">
                  Terminal: <span className="text-slate-100">{activePath}</span>
                </div>
              )}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Compatible with any MetaTrader 5 broker terminal installed on Windows (Exness, IC Markets,
              Pepperstone, XM, Tickmill, MetaQuotes, and others). A running MT5 terminal signed into a valid
              broker account with <strong>Algo Trading</strong> enabled is required for live execution.
            </p>
          )}
        </div>

        {/* Discovered MT5 Terminals */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Monitor className="w-3.5 h-3.5 text-sky-400" />
              <span>Detected MT5 Terminals ({terminals.length})</span>
            </div>
            <button
              type="button"
              onClick={() => void onRefreshTerminals()}
              disabled={loadingTerminals}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#222d3f] hover:bg-[#2d3b52] border border-[#3a4a66] text-[11px] text-slate-200 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${loadingTerminals ? 'animate-spin' : ''}`} />
              <span>Scan Computer</span>
            </button>
          </div>

          {terminals.length === 0 ? (
            <div className="p-3 rounded bg-[#0d131d] border border-[#253145] text-[11px] text-slate-400">
              No MetaTrader 5 <code className="text-slate-200">terminal64.exe</code> installations were auto-detected yet. Use{' '}
              <strong>Browse...</strong> below to select your broker&apos;s MT5 executable manually, or launch MT5 first.
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
              {terminals.map((term) => {
                const isSelected =
                  activePath.trim().toLowerCase() === term.path.trim().toLowerCase();
                const isBusy = switchingPath === term.path;
                return (
                  <div
                    key={term.path}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded border text-xs ${
                      isSelected
                        ? 'bg-emerald-950/30 border-emerald-500/50'
                        : 'bg-[#0d131d] border-[#253145]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-white truncate">{term.name}</div>
                      <div className="text-[11px] font-mono-num text-slate-400 truncate">
                        {term.path}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy || bridgeConnecting}
                      onClick={() => void handleApplyPath(term.path)}
                      className={`px-3 py-1 rounded text-[11px] font-semibold shrink-0 cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-emerald-600/30 border border-emerald-400/50 text-emerald-200'
                          : 'bg-sky-600 hover:bg-sky-500 text-white'
                      }`}
                    >
                      {isBusy ? 'Switching...' : isSelected ? 'Active' : 'Use Terminal'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Manual Terminal Path + Browse */}
        <div className="flex flex-col gap-1.5 text-xs">
          <label className="text-slate-200 font-medium">
            Custom MetaTrader 5 Path (<code className="text-amber-300">terminal64.exe</code>)
          </label>
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <input
              type="text"
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              placeholder="Auto-detect running MT5 (or paste C:\Program Files\...\terminal64.exe)"
              aria-label="Custom MT5 terminal executable path"
              className="flex-1 min-w-0 bg-[#0d131d] border border-[#2f3d54] rounded px-3 py-2 text-xs font-mono-num text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              onClick={() => void handleBrowse()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-[#222d3f] hover:bg-[#2d3b52] border border-[#3a4a66] text-xs font-medium text-slate-200 cursor-pointer shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-300" />
              <span>Browse...</span>
            </button>
            <button
              type="button"
              disabled={switchingPath !== null || bridgeConnecting}
              onClick={() => void handleApplyPath(manualPath.trim())}
              className="px-3.5 py-2 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs cursor-pointer shrink-0 disabled:opacity-60"
            >
              Apply
            </button>
          </div>
          {manualPath && (
            <button
              type="button"
              onClick={() => {
                setManualPath('');
                void handleApplyPath('');
              }}
              className="self-start text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Reset to automatic terminal detection
            </button>
          )}
          {browseNotice && (
            <p className="text-[11px] text-amber-300">{browseNotice}</p>
          )}
        </div>

        {/* Security & Broker Compatibility Note */}
        <div className="p-2.5 rounded bg-[#0d131d] border border-[#253145] text-[11px] text-slate-300 flex items-start gap-2">
          <Shield className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
          <span>
            Broker passwords are never stored or transmitted by this app. Communication runs locally via{' '}
            <code className="text-emerald-300">127.0.0.1:18765</code> using your protected per-user token,
            supporting any account currency, balance, DEMO/REAL mode, and Hedging or Netting accounts.
          </span>
        </div>

        {bridgeError && (
          <div className="p-2.5 rounded bg-rose-950/70 border border-rose-500/40 text-rose-200 text-[11px] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{bridgeError}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#253145] text-xs">
          <button
            type="button"
            onClick={() => {
              onUseSimulation();
              onClose();
            }}
            className="px-3 py-1.5 rounded bg-[#222d3f] hover:bg-[#2d3b52] text-slate-200 font-medium cursor-pointer"
          >
            Use Preview Simulation
          </button>
          <button
            type="button"
            disabled={bridgeConnecting}
            onClick={() => void onConnectBridge()}
            className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-60"
          >
            {bridgeConnecting ? 'Connecting...' : 'Connect to MT5 Terminal'}
          </button>
        </div>
      </div>
    </div>
  );
};
