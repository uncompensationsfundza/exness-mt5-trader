import { RecoveryBasket } from '../types/trading';
import { getApiUrl } from './apiConfig';

const FALLBACK_KEY = 'exness_mt5_trader_recovery_baskets_v1';

export async function loadPersistedRecoveryBasketsClient(): Promise<RecoveryBasket[]> {
  try {
    const res = await fetch(getApiUrl('/api/recovery-baskets'), {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
      const json = (await res.json()) as { baskets?: RecoveryBasket[] };
      if (Array.isArray(json.baskets)) {
        try {
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(json.baskets));
          }
        } catch {
          // ignore storage quota errors
        }
        return json.baskets;
      }
    }
  } catch {
    // Fallback to browser cache when Express server is unavailable
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(FALLBACK_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as RecoveryBasket[];
      }
    }
  } catch {
    // ignore malformed storage
  }
  return [];
}

export async function savePersistedRecoveryBasketsClient(
  baskets: RecoveryBasket[]
): Promise<void> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(FALLBACK_KEY, JSON.stringify(baskets));
    }
  } catch {
    // ignore quota error
  }

  try {
    await fetch(getApiUrl('/api/recovery-baskets'), {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ baskets }),
    });
  } catch {
    // ignore network failure in static preview
  }
}
