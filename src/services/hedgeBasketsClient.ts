import { HedgeBasket } from '../types/trading';
import { getApiUrl } from './apiConfig';

const FALLBACK_BASKETS_STORAGE_KEY = 'exness_mt5_trader_hedge_baskets_v1';

function readBrowserBaskets(): HedgeBasket[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(FALLBACK_BASKETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HedgeBasket[]) : [];
  } catch {
    return [];
  }
}

function writeBrowserBaskets(baskets: HedgeBasket[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FALLBACK_BASKETS_STORAGE_KEY, JSON.stringify(baskets));
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function loadPersistedHedgeBasketsClient(): Promise<HedgeBasket[]> {
  try {
    const res = await fetch(getApiUrl('/api/hedge-baskets'), {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const json = (await res.json()) as { ok?: boolean; baskets?: HedgeBasket[] };
      if (Array.isArray(json.baskets)) {
        writeBrowserBaskets(json.baskets);
        return json.baskets;
      }
    }
  } catch {
    // Fallback to browser cache in static Vite preview
  }
  return readBrowserBaskets();
}

export async function savePersistedHedgeBasketsClient(baskets: HedgeBasket[]): Promise<void> {
  writeBrowserBaskets(baskets);
  try {
    await fetch(getApiUrl('/api/hedge-baskets'), {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ baskets }),
    });
  } catch {
    // Best effort desktop persistence; browser fallback already updated
  }
}
