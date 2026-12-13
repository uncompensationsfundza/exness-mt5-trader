import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Server,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  getApiUrl,
  getRemoteServerUrl,
  isCapacitorNative,
  setRemoteServerUrl,
} from '../services/apiConfig';
import { UniversalBotMark } from './ExnessLogo';

interface MobileInfoResponse {
  ok: boolean;
  apkAvailable: boolean;
  apkFilename: string;
  apkSizeBytes: number;
  apkDownloadUrl: string | null;
  androidProjectReady: boolean;
  lanUrls: string[];
  host: string;
  port: number;
}

interface MobileAppModalProps {
  open: boolean;
  onClose: () => void;
  onRemoteServerUpdated?: () => void;
}

export const MobileAppModal: React.FC<MobileAppModalProps> = ({
  open,
  onClose,
  onRemoteServerUpdated,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [mobileInfo, setMobileInfo] = useState<MobileInfoResponse | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [remoteUrlInput, setRemoteUrlInput] = useState<string>(() => getRemoteServerUrl());
  const [remoteTestMessage, setRemoteTestMessage] = useState<string>('');
  const [testingRemote, setTestingRemote] = useState(false);
  const [installingPwa, setInstallingPwa] = useState(false);

  const isNativeAndroid = isCapacitorNative();

  const currentOrigin =
    typeof window !== 'undefined' && window.location.protocol.startsWith('http')
      ? window.location.origin
      : '';
  const shareUrl =
    mobileInfo?.lanUrls && mobileInfo.lanUrls.length > 0 && currentOrigin.includes('127.0.0.1')
      ? mobileInfo.lanUrls[0]
      : currentOrigin || getRemoteServerUrl() || 'https://github.com';

  useEffect(() => {
    if (!open) return;
    setRemoteUrlInput(getRemoteServerUrl());
    setRemoteTestMessage('');
    let active = true;
    const loadInfo = async () => {
      setLoadingInfo(true);
      try {
        const res = await fetch(getApiUrl('/api/mobile/info'), {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (res.ok && active) {
          const json = (await res.json()) as MobileInfoResponse;
          setMobileInfo(json);
        }
      } catch {
        // Static or offline preview without Express backend
      } finally {
        if (active) setLoadingInfo(false);
      }
    };
    void loadInfo();
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !shareUrl) return;
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 180,
      margin: 1,
      color: { dark: '#0B1322', light: '#F8FAFC' },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  if (!open) return null;

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleInstallPwa = async () => {
    setInstallingPwa(true);
    try {
      await install();
    } finally {
      setInstallingPwa(false);
    }
  };

  const handleSaveAndTestRemote = async () => {
    const saved = setRemoteServerUrl(remoteUrlInput);
    setRemoteUrlInput(saved);
    if (!saved) {
      setRemoteTestMessage('Cleared remote server URL. Using same-host or offline preview.');
      onRemoteServerUpdated?.();
      return;
    }

    setTestingRemote(true);
    setRemoteTestMessage('');
    try {
      const res = await fetch(`${saved}/health`, { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; port?: number };
      if (res.ok && json.ok) {
        setRemoteTestMessage(`Connected to desktop bridge server at ${saved}`);
        onRemoteServerUpdated?.();
      } else {
        setRemoteTestMessage(`Saved ${saved}, but /health returned HTTP ${res.status}.`);
      }
    } catch (err) {
      setRemoteTestMessage(
        `Saved ${saved}. Could not reach /health yet (${
          err instanceof Error ? err.message : 'network error'
        }). Ensure PC firewall & MOBILE_LAN_ACCESS=1 allow port 3000.`
      );
    } finally {
      setTestingRemote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-gradient-to-b from-[#131d32] to-[#0b1322] border border-[#283956] rounded-2xl shadow-2xl p-4 sm:p-5 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#1e2d48] pb-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <UniversalBotMark className="w-10 h-10 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-bold text-white truncate">
                Mobile Phone &amp; Android APK
              </h2>
              <p className="text-xs text-slate-400">
                Install on Android / iPhone or download the native Android APK package
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-[#1b2944] cursor-pointer shrink-0"
            aria-label="Close mobile download modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Option 1: Native Android APK */}
          <div className="bg-[#0e172a] border border-[#233350] rounded-xl p-4 flex flex-col justify-between gap-3">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                  <Smartphone className="w-4 h-4 text-emerald-400" />
                  Android APK Installer
                </span>
                <span className="text-[11px] font-mono-num text-emerald-300">
                  com.mt5multibroker.trader
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Install directly on any Android phone using{' '}
                <code className="text-amber-300">MT5-Multi-Broker-Trader-1.0.0.apk</code>. Built with
                Capacitor Android and the universal MT5 terminal interface.
              </p>

              {mobileInfo?.apkAvailable ? (
                <div className="text-[11px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2">
                  APK ready on this server ({(mobileInfo.apkSizeBytes / (1024 * 1024)).toFixed(2)} MB).
                </div>
              ) : (
                <div className="text-[11px] text-slate-300 bg-[#0a111f] border border-[#1f2e48] rounded-lg px-3 py-2.5 leading-relaxed">
                  {loadingInfo ? (
                    'Checking local APK build status...'
                  ) : (
                    <>
                      Native Android project &amp; GitHub Actions{' '}
                      <strong className="text-white">Build Android APK</strong> workflow are ready.
                      Run <code className="text-sky-300">npm run android:apk</code> or download{' '}
                      <code className="text-amber-300">MT5-Multi-Broker-Trader-1.0.0.apk</code> from
                      GitHub Actions artifacts after pushing.
                    </>
                  )}
                </div>
              )}
            </div>

            {mobileInfo?.apkAvailable && mobileInfo.apkDownloadUrl ? (
              <a
                href={getApiUrl(mobileInfo.apkDownloadUrl)}
                download="MT5-Multi-Broker-Trader-1.0.0.apk"
                className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-gradient-to-b from-[#1ad167] to-[#0ea84b] hover:brightness-110 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md transition-all"
              >
                <Download className="w-4 h-4" />
                <span>Download APK (.apk)</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  setLoadingInfo(true);
                  try {
                    const res = await fetch(getApiUrl('/api/mobile/info'), { cache: 'no-store' });
                    if (res.ok) setMobileInfo((await res.json()) as MobileInfoResponse);
                  } catch {
                    // ignore
                  } finally {
                    setLoadingInfo(false);
                  }
                }}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-[#16233b] hover:bg-[#1e3050] border border-[#2c4268] text-slate-100 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${loadingInfo ? 'animate-spin' : ''}`} />
                <span>Check Server for Built APK</span>
              </button>
            )}
          </div>

          {/* Option 2: Direct Mobile Phone Install (PWA + QR Code) */}
          <div className="bg-[#0e172a] border border-[#233350] rounded-xl p-4 flex flex-col justify-between gap-3">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                  <ExternalLink className="w-4 h-4 text-sky-400" />
                  Instant Mobile Install (PWA)
                </span>
                <span className="text-[11px] text-sky-300">Android &amp; iOS</span>
              </div>

              <div className="flex items-center gap-3">
                {qrDataUrl && (
                  <div className="p-1.5 bg-white rounded-lg shrink-0">
                    <img
                      src={qrDataUrl}
                      alt="Scan QR code on your phone to open MT5 Multi-Broker Trader"
                      className="w-24 h-24 block"
                    />
                  </div>
                )}
                <div className="flex flex-col gap-1.5 text-xs text-slate-300 min-w-0">
                  <p className="leading-snug">
                    Scan with your phone camera or open the link below to install directly onto your
                    home screen without an app store.
                  </p>
                  {isIOS && (
                    <p className="text-[11px] text-amber-300 leading-snug">
                      iPhone/iPad Safari: Tap <strong>Share</strong> then{' '}
                      <strong>Add to Home Screen</strong>.
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 bg-[#09101d] border border-[#1f2e48] rounded-lg px-2.5 py-1.5">
                <span className="text-[11px] font-mono-num text-slate-300 truncate flex-1">
                  {shareUrl}
                </span>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="p-1.5 rounded hover:bg-[#18253f] text-sky-300 cursor-pointer shrink-0"
                  title="Copy mobile app link"
                >
                  {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {isInstalled || isNativeAndroid ? (
              <div className="min-h-[44px] w-full px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold text-xs flex items-center justify-center gap-2">
                <Check className="w-4 h-4" />
                <span>{isNativeAndroid ? 'Running Native Android App' : 'Installed as Mobile App'}</span>
              </div>
            ) : isInstallable ? (
              <button
                type="button"
                disabled={installingPwa}
                onClick={() => void handleInstallPwa()}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#1d75e8] to-[#1355b8] hover:brightness-110 text-white font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-md"
              >
                <Download className="w-4 h-4" />
                <span>{installingPwa ? 'Installing...' : 'Install Mobile App Now'}</span>
              </button>
            ) : (
              <div className="text-[11px] text-slate-400 text-center py-1">
                Open this URL in Android Chrome or iOS Safari to install to Home Screen.
              </div>
            )}
          </div>
        </div>

        {/* Remote Windows MT5 Bridge Configuration for Mobile Phone / APK */}
        <div className="bg-[#0e172a] border border-[#233350] rounded-xl p-4 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-white">
              <Server className="w-4 h-4 text-amber-400" />
              <span>Remote Windows MT5 Bridge URL (For Live Trading from Phone/APK)</span>
            </div>
            {mobileInfo?.lanUrls && mobileInfo.lanUrls.length > 0 && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-num text-sky-300">
                <Wifi className="w-3.5 h-3.5" />
                PC LAN: {mobileInfo.lanUrls[0]}
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            MetaTrader 5 runs on Windows. On your Android APK or phone, keep blank for offline
            Simulated Preview, or enter your Windows trading PC URL (e.g.{' '}
            <code className="text-slate-200">http://192.168.1.50:3000</code> with{' '}
            <code className="text-slate-200">MOBILE_LAN_ACCESS=1</code>).
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={remoteUrlInput}
              onChange={(e) => setRemoteUrlInput(e.target.value)}
              placeholder="http://192.168.1.50:3000"
              className="flex-1 min-h-[44px] bg-[#080f1c] border border-[#283956] rounded-lg px-3 py-2 text-xs font-mono-num text-white focus:outline-none focus:border-sky-400"
            />
            <button
              type="button"
              disabled={testingRemote}
              onClick={() => void handleSaveAndTestRemote()}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[#1d75e8] hover:bg-[#1966cc] text-white text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {testingRemote ? 'Testing...' : 'Save & Test Connection'}
            </button>
          </div>
          {remoteTestMessage && (
            <div className="text-[11px] text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-1.5">
              {remoteTestMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
