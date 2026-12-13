const REMOTE_SERVER_STORAGE_KEY = 'mt5_trader_remote_server_url_v1';

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export function getRemoteServerUrl(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    return normalizeServerUrl(window.localStorage.getItem(REMOTE_SERVER_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function setRemoteServerUrl(url: string): string {
  const normalized = normalizeServerUrl(url);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (normalized) {
        window.localStorage.setItem(REMOTE_SERVER_STORAGE_KEY, normalized);
      } else {
        window.localStorage.removeItem(REMOTE_SERVER_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  if (typeof win.Capacitor?.isNativePlatform === 'function') {
    return win.Capacitor.isNativePlatform();
  }
  return window.location.protocol === 'capacitor:';
}

export function getApiUrl(path: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const remoteBase = getRemoteServerUrl();
  if (remoteBase) {
    return `${remoteBase}${cleanPath}`;
  }
  return cleanPath;
}
