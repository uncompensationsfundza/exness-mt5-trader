import {
  EquityKillSwitchConfig,
  FastProfitProtectionConfig,
  PivotEngulfingConfig,
  TradingSettings,
  TrendPullbackConfig,
} from '../types/trading';

export interface PersistedSettingsPayload {
  version?: 1;
  updatedAt?: string;
  unrestrictedMarketHoursMigrated?: boolean;
  settings: TradingSettings;
  manualLots: number;
  selectedSymbol: string;
  scannerEnabled: boolean;
  disabledSymbols: string[];
  preferredAccountMode: 'DEMO' | 'REAL';
  pivotEngulfing?: PivotEngulfingConfig;
  trendPullback?: TrendPullbackConfig;
  equityKillSwitch?: EquityKillSwitchConfig;
  fastProfitProtection?: FastProfitProtectionConfig;
}

export interface LoadSettingsResponse {
  ok: boolean;
  exists: boolean;
  restoredFromBackup: boolean;
  usedDefaults: boolean;
  migrated?: boolean;
  warnings: string[];
  settingsPath?: string;
  data: PersistedSettingsPayload;
}

export interface SaveSettingsResponse {
  ok: boolean;
  savedAt: string;
  settingsPath?: string;
  data: PersistedSettingsPayload;
}

const FALLBACK_STORAGE_KEY = 'exness_mt5_trader_settings_v1';

function readBrowserFallback(): PersistedSettingsPayload | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedSettingsPayload;
    if (parsed && typeof parsed === 'object' && parsed.settings) {
      return parsed;
    }
  } catch {
    // ignore malformed localStorage
  }
  return null;
}

function writeBrowserFallback(payload: PersistedSettingsPayload): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function loadPersistedSettings(): Promise<LoadSettingsResponse | null> {
  try {
    const res = await fetch('/api/settings', {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const json = (await res.json()) as LoadSettingsResponse;
      if (json.exists && json.data) {
        writeBrowserFallback(json.data);
      }
      return json;
    }
  } catch {
    // Express settings server unreachable (e.g., static Vite preview)
  }

  const fallback = readBrowserFallback();
  if (fallback) {
    let migrated = false;
    let normalizedFallback = fallback;
    if (fallback.unrestrictedMarketHoursMigrated !== true && fallback.trendPullback) {
      migrated = true;
      normalizedFallback = {
        ...fallback,
        unrestrictedMarketHoursMigrated: true,
        trendPullback: {
          ...fallback.trendPullback,
          enableSessionFilter: false,
        },
      };
      writeBrowserFallback(normalizedFallback);
    }
    return {
      ok: true,
      exists: true,
      restoredFromBackup: false,
      usedDefaults: false,
      migrated,
      warnings: ['Loaded from browser cache because desktop server was unreachable'],
      data: normalizedFallback,
    };
  }
  return null;
}

export async function savePersistedSettings(
  payload: PersistedSettingsPayload
): Promise<SaveSettingsResponse> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (res.status === 404) {
      // Static Vite-only preview fallback without Express server
      const savedAt = new Date().toISOString();
      const cached: PersistedSettingsPayload = { ...payload, version: 1, updatedAt: savedAt };
      writeBrowserFallback(cached);
      return { ok: true, savedAt, data: cached };
    }
    throw new Error(`Unexpected settings server response (HTTP ${res.status})`);
  }

  const json = (await res.json()) as SaveSettingsResponse & { error?: string };
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Failed to save settings (HTTP ${res.status})`);
  }

  if (json.data) {
    writeBrowserFallback(json.data);
  }
  return json;
}

export function flushPersistedSettingsOnUnload(payload: PersistedSettingsPayload): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
      navigator.sendBeacon('/api/settings', blob);
    } else if (typeof fetch === 'function') {
      void fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      });
    }
    writeBrowserFallback(payload);
  } catch {
    // Best-effort unload flush
  }
}

export function buildSettingsSnapshotKey(payload: Omit<PersistedSettingsPayload, 'version' | 'updatedAt'>): string {
  return JSON.stringify({
    settings: payload.settings,
    manualLots: Number(payload.manualLots.toFixed(2)),
    selectedSymbol: payload.selectedSymbol,
    scannerEnabled: payload.scannerEnabled,
    disabledSymbols: [...payload.disabledSymbols].sort(),
    preferredAccountMode: payload.preferredAccountMode,
    pivotEngulfing: payload.pivotEngulfing
      ? {
          ...payload.pivotEngulfing,
          tradingSymbols: [...payload.pivotEngulfing.tradingSymbols].sort(),
        }
      : undefined,
    trendPullback: payload.trendPullback
      ? {
          ...payload.trendPullback,
          tradingSymbols: [...payload.trendPullback.tradingSymbols].sort(),
        }
      : undefined,
    equityKillSwitch: payload.equityKillSwitch ?? undefined,
    fastProfitProtection: payload.fastProfitProtection ?? undefined,
  });
}
