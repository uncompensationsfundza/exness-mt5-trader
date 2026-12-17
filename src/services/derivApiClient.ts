import {
  DerivAccountMode,
  DerivBotConfig,
  DerivContractCheckResult,
  DerivEngineSnapshot,
  DerivGrowthRate,
  DerivProposalQuote,
  DerivTickPoint,
  DerivTradeType,
  DerivTransportMode,
  DerivVolatilityAsset,
} from '../types/deriv';
import { getApiUrl, isLocalDesktopBackend } from './apiConfig';
import {
  DerivTradingEngineCore,
  DerivTradingEngineCoreOptions,
} from './derivEngineCore';

export const FALLBACK_VOLATILITY_INDEX_ASSETS: DerivVolatilityAsset[] = [
  {
    symbol: '1HZ10V',
    displayName: 'Volatility 10 (1s) Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: true,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: '1HZ15V',
    displayName: 'Volatility 15 (1s) Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: true,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: '1HZ25V',
    displayName: 'Volatility 25 (1s) Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: true,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: '1HZ30V',
    displayName: 'Volatility 30 (1s) Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: true,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: '1HZ50V',
    displayName: 'Volatility 50 (1s) Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: true,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: '1HZ75V',
    displayName: 'Volatility 75 (1s) Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: true,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: '1HZ90V',
    displayName: 'Volatility 90 (1s) Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: true,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: '1HZ100V',
    displayName: 'Volatility 100 (1s) Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: true,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: 'R_10',
    displayName: 'Volatility 10 Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.001,
    isOneSecond: false,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: 'R_25',
    displayName: 'Volatility 25 Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.001,
    isOneSecond: false,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: 'R_50',
    displayName: 'Volatility 50 Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.0001,
    isOneSecond: false,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: 'R_75',
    displayName: 'Volatility 75 Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.0001,
    isOneSecond: false,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
  {
    symbol: 'R_100',
    displayName: 'Volatility 100 Index',
    submarket: 'random_index',
    submarketDisplayName: 'Continuous Indices',
    pipSize: 0.01,
    isOneSecond: false,
    exchangeIsOpen: true,
    isTradingSuspended: false,
    discoveredFromApi: false,
  },
];

export interface DerivActiveSymbolRaw {
  symbol: string;
  display_name?: string;
  market?: string;
  submarket?: string;
  submarket_display_name?: string;
  pip?: number;
  exchange_is_open?: number | boolean;
  is_trading_suspended?: number | boolean;
}

export interface DerivContractsForRaw {
  available?: Array<{
    contract_type?: string;
    contract_category?: string;
    min_contract_duration?: string;
    max_contract_duration?: string;
    min_stake?: number;
    max_stake?: number;
    growth_rate_range?: number[];
  }>;
}

export interface DerivSocketLike {
  send(payload: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
  readyState: number;
}

export type DerivSocketFactory = (url: string) => DerivSocketLike;

export function getDerivWebSocketUrl(appId?: string, host = 'ws.derivws.com'): string {
  const envAppId =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_DERIV_APP_ID;
  const cleanId = String(appId || envAppId || '1089').trim() || '1089';
  return `wss://${host}/websockets/v3?app_id=${encodeURIComponent(cleanId)}&l=EN&brand=deriv`;
}

export function getDerivWebSocketCandidates(
  appId?: string,
  mode: DerivAccountMode = 'DEMO'
): string[] {
  const hosts =
    mode === 'REAL'
      ? ['ws.derivws.com', 'green.derivws.com']
      : ['ws.derivws.com', 'blue.derivws.com'];
  return hosts.map((host) => getDerivWebSocketUrl(appId, host));
}

export function isVolatilityIndexSymbol(raw: DerivActiveSymbolRaw): boolean {
  const sym = String(raw.symbol || '').toUpperCase();
  const display = String(raw.display_name || '').toLowerCase();
  const market = String(raw.market || '').toLowerCase();
  const submarket = String(raw.submarket || '').toLowerCase();

  if (market && market !== 'synthetic_index') return false;
  if (/^(R_\d+|1HZ\d+V)$/.test(sym)) return true;
  if (submarket === 'random_index' && display.includes('volatility')) return true;
  if (display.includes('volatility') && display.includes('index')) return true;
  return false;
}

function extractVolatilitySortWeight(asset: DerivVolatilityAsset): number {
  const numMatch = asset.displayName.match(/(\d+)/) || asset.symbol.match(/(\d+)/);
  const baseNumber = numMatch ? Number(numMatch[1]) : 9999;
  // Group all (1s) Volatility Indices first in ascending numeric order, followed by standard Volatility Indices
  return (asset.isOneSecond ? 0 : 100000) + baseNumber;
}

export function normalizeVolatilityAssets(
  rawSymbols: DerivActiveSymbolRaw[],
  discoveredFromApi = true
): DerivVolatilityAsset[] {
  const seen = new Set<string>();
  const normalized: DerivVolatilityAsset[] = [];

  for (const item of rawSymbols) {
    if (!item || !item.symbol || !isVolatilityIndexSymbol(item)) continue;
    const sym = String(item.symbol).trim();
    if (seen.has(sym)) continue;
    seen.add(sym);

    const displayName = String(item.display_name || sym).trim();
    const isOneSecond =
      sym.toUpperCase().startsWith('1HZ') || displayName.toLowerCase().includes('(1s)');
    normalized.push({
      symbol: sym,
      displayName,
      submarket: String(item.submarket || 'random_index'),
      submarketDisplayName: String(item.submarket_display_name || 'Continuous Indices'),
      pipSize: typeof item.pip === 'number' && item.pip > 0 ? item.pip : 0.01,
      isOneSecond,
      exchangeIsOpen: item.exchange_is_open === undefined ? true : Boolean(item.exchange_is_open),
      isTradingSuspended: Boolean(item.is_trading_suspended),
      discoveredFromApi,
    });
  }

  return normalized.sort((a, b) => extractVolatilitySortWeight(a) - extractVolatilitySortWeight(b));
}

export function evaluateContractsForResponse(params: {
  symbol: string;
  tradeType: DerivTradeType;
  growthRate?: DerivGrowthRate;
  contractsFor: DerivContractsForRaw | null | undefined;
}): DerivContractCheckResult {
  const { symbol, tradeType, growthRate, contractsFor } = params;
  const availableList = Array.isArray(contractsFor?.available) ? contractsFor.available : [];

  const supportedGrowthRatesSet = new Set<number>();
  const supportedOptionTypesSet = new Set<string>();
  let minStake: number | undefined;
  let maxStake: number | undefined;

  for (const contract of availableList) {
    const cType = String(contract.contract_type || '').toUpperCase();
    const cCat = String(contract.contract_category || '').toLowerCase();

    if (typeof contract.min_stake === 'number') {
      minStake = minStake === undefined ? contract.min_stake : Math.min(minStake, contract.min_stake);
    }
    if (typeof contract.max_stake === 'number') {
      maxStake = maxStake === undefined ? contract.max_stake : Math.max(maxStake, contract.max_stake);
    }

    if (cType === 'ACCU' || cCat === 'accumulator') {
      if (Array.isArray(contract.growth_rate_range) && contract.growth_rate_range.length > 0) {
        for (const r of contract.growth_rate_range) {
          if (typeof r === 'number' && Number.isFinite(r)) {
            supportedGrowthRatesSet.add(Number(r.toFixed(2)));
          }
        }
      } else {
        // When API returns ACCU without an explicit range array, standard 1%-5% rates are active
        [0.01, 0.02, 0.03, 0.04, 0.05].forEach((r) => supportedGrowthRatesSet.add(r));
      }
    } else if (cType) {
      supportedOptionTypesSet.add(cType);
    }
  }

  const supportedGrowthRates = Array.from(supportedGrowthRatesSet).sort((a, b) => a - b);
  const supportedOptionTypes = Array.from(supportedOptionTypesSet);

  if (tradeType === 'ACCUMULATORS') {
    const hasAccu = supportedGrowthRates.length > 0;
    const requestedRate = growthRate !== undefined ? Number(growthRate.toFixed(2)) : undefined;
    const rateSupported =
      hasAccu &&
      (requestedRate === undefined ||
        supportedGrowthRates.some((r) => Math.abs(r - requestedRate) < 1e-4));

    return {
      symbol,
      tradeType,
      verified: true,
      available: hasAccu && rateSupported,
      checking: false,
      source: 'DERIV_API',
      supportedGrowthRates,
      supportedOptionTypes,
      minStake,
      maxStake,
      message: !hasAccu
        ? `Accumulators contracts are not available for ${symbol} right now.`
        : !rateSupported
        ? `Growth rate ${(Number(requestedRate) * 100).toFixed(0)}% is not offered on ${symbol}.`
        : `Verified: Accumulators (${supportedGrowthRates.map((r) => `${Math.round(r * 100)}%`).join(', ')}) active on ${symbol}.`,
      checkedAt: Date.now(),
    };
  }

  const hasOptions = supportedOptionTypes.some((type) =>
    ['CALL', 'PUT', 'CALLE', 'PUTE', 'DIGITEVEN', 'DIGITODD', 'DIGITOVER', 'DIGITUNDER'].includes(
      type
    )
  );

  return {
    symbol,
    tradeType,
    verified: true,
    available: hasOptions,
    checking: false,
    source: 'DERIV_API',
    supportedGrowthRates,
    supportedOptionTypes,
    minStake,
    maxStake,
    message: hasOptions
      ? `Verified: Options contracts available on ${symbol}.`
      : `Options contracts are currently unavailable for ${symbol}.`,
    checkedAt: Date.now(),
  };
}

function defaultSocketFactory(url: string): DerivSocketLike {
  if (typeof WebSocket === 'undefined') {
    throw new Error('WebSocket API is unavailable in this environment');
  }
  return new WebSocket(url) as unknown as DerivSocketLike;
}

async function sendSingleDerivRpcRequest<T = any>(
  payload: Record<string, unknown>,
  wsUrl: string,
  timeoutMs: number,
  factory: DerivSocketFactory
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let ws: DerivSocketLike;
    try {
      ws = factory(wsUrl);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    const reqId = Math.floor(Math.random() * 1_000_000_000) + 1;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        ws.close();
      } catch {
        // ignore close failure
      }
      reject(new Error('Deriv API request timed out'));
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener('open', onOpen);
      ws.removeEventListener('message', onMessage);
      ws.removeEventListener('error', onError);
      ws.removeEventListener('close', onClose);
      try {
        ws.close();
      } catch {
        // ignore
      }
    };

    const onOpen = () => {
      try {
        ws.send(JSON.stringify({ ...payload, req_id: reqId }));
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    const onMessage = (event: any) => {
      if (settled) return;
      try {
        const parsed = JSON.parse(String(event?.data ?? '{}'));
        if (parsed.req_id !== undefined && parsed.req_id !== reqId) return;
        settled = true;
        cleanup();
        if (parsed.error) {
          reject(new Error(parsed.error.message || 'Deriv API error'));
        } else {
          resolve(parsed as T);
        }
      } catch (err) {
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error('Invalid Deriv API response'));
      }
    };

    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Unable to connect to Deriv WebSocket API'));
    };

    const onClose = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Deriv WebSocket connection closed before response'));
    };

    ws.addEventListener('open', onOpen);
    ws.addEventListener('message', onMessage);
    ws.addEventListener('error', onError);
    ws.addEventListener('close', onClose);

    if (ws.readyState === 1) {
      onOpen();
    }
  });
}

export async function sendDerivRpcRequest<T = any>(
  payload: Record<string, unknown>,
  options: {
    appId?: string;
    timeoutMs?: number;
    socketFactory?: DerivSocketFactory;
  } = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const factory = options.socketFactory ?? defaultSocketFactory;
  const candidates = options.socketFactory
    ? [getDerivWebSocketUrl(options.appId)]
    : getDerivWebSocketCandidates(options.appId, 'DEMO');

  let lastError: Error = new Error('Unable to connect to Deriv WebSocket API');
  for (const wsUrl of candidates) {
    try {
      return await sendSingleDerivRpcRequest<T>(payload, wsUrl, timeoutMs, factory);
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError;
}

export async function fetchDerivVolatilityAssets(options: {
  appId?: string;
  socketFactory?: DerivSocketFactory;
} = {}): Promise<{
  assets: DerivVolatilityAsset[];
  discoveredFromApi: boolean;
  error?: string;
}> {
  try {
    const response = await sendDerivRpcRequest<{ active_symbols?: DerivActiveSymbolRaw[] }>(
      { active_symbols: 'brief', product_type: 'basic' },
      options
    );
    const normalized = normalizeVolatilityAssets(response.active_symbols ?? [], true);
    if (normalized.length > 0) {
      return { assets: normalized, discoveredFromApi: true };
    }
    return {
      assets: FALLBACK_VOLATILITY_INDEX_ASSETS,
      discoveredFromApi: false,
      error: 'Deriv API returned no Volatility Indices.',
    };
  } catch (err) {
    return {
      assets: FALLBACK_VOLATILITY_INDEX_ASSETS,
      discoveredFromApi: false,
      error: err instanceof Error ? err.message : 'Unable to reach Deriv API',
    };
  }
}

export async function verifyDerivContractAvailability(params: {
  symbol: string;
  tradeType: DerivTradeType;
  growthRate?: DerivGrowthRate;
  appId?: string;
  socketFactory?: DerivSocketFactory;
}): Promise<DerivContractCheckResult> {
  const { symbol, tradeType, growthRate, appId, socketFactory } = params;
  try {
    const response = await sendDerivRpcRequest<{ contracts_for?: DerivContractsForRaw }>(
      {
        contracts_for: symbol,
        currency: 'USD',
        product_type: 'basic',
      },
      { appId, socketFactory }
    );
    return evaluateContractsForResponse({
      symbol,
      tradeType,
      growthRate,
      contractsFor: response.contracts_for,
    });
  } catch (err) {
    return {
      symbol,
      tradeType,
      verified: false,
      available: false,
      checking: false,
      source: 'UNVERIFIED',
      supportedGrowthRates: [],
      supportedOptionTypes: [],
      message:
        err instanceof Error
          ? `Contract verification failed: ${err.message}`
          : 'Unable to verify contract availability on Deriv API',
      checkedAt: Date.now(),
    };
  }
}

export async function fetchDerivTickHistory(
  symbol: string,
  count = 60,
  options: { appId?: string; socketFactory?: DerivSocketFactory } = {}
): Promise<DerivTickPoint[]> {
  const res = await sendDerivRpcRequest<{
    history?: { times?: number[]; prices?: number[] };
  }>(
    {
      ticks_history: symbol,
      count,
      end: 'latest',
      style: 'ticks',
    },
    options
  );
  const times = res.history?.times ?? [];
  const prices = res.history?.prices ?? [];
  const points: DerivTickPoint[] = [];
  for (let i = 0; i < Math.min(times.length, prices.length); i += 1) {
    const price = Number(prices[i]);
    const epoch = Number(times[i]);
    if (Number.isFinite(price) && Number.isFinite(epoch)) {
      points.push({ symbol, epoch, quote: price });
    }
  }
  return points;
}

export function subscribeDerivTicks(params: {
  symbol: string;
  appId?: string;
  onTick: (tick: DerivTickPoint) => void;
  onError?: (err: string) => void;
}): () => void {
  if (typeof WebSocket === 'undefined') {
    return () => undefined;
  }
  let closedByCaller = false;
  let subscriptionId: string | null = null;
  const ws = new WebSocket(getDerivWebSocketUrl(params.appId));

  ws.addEventListener('open', () => {
    if (closedByCaller) return;
    ws.send(JSON.stringify({ ticks: params.symbol, subscribe: 1 }));
  });

  ws.addEventListener('message', (event) => {
    try {
      const data = JSON.parse(String(event.data || '{}'));
      if (data.error) {
        params.onError?.(data.error.message || 'Deriv tick stream error');
        return;
      }
      if (data.tick && typeof data.tick.quote === 'number') {
        if (data.subscription?.id) subscriptionId = String(data.subscription.id);
        params.onTick({
          symbol: String(data.tick.symbol || params.symbol),
          epoch: Number(data.tick.epoch || Math.floor(Date.now() / 1000)),
          quote: Number(data.tick.quote),
        });
      }
    } catch {
      // ignore malformed tick frame
    }
  });

  ws.addEventListener('error', () => {
    if (!closedByCaller) {
      params.onError?.('Deriv tick stream disconnected');
    }
  });

  return () => {
    closedByCaller = true;
    try {
      if (ws.readyState === WebSocket.OPEN && subscriptionId) {
        ws.send(JSON.stringify({ forget: subscriptionId }));
      }
      ws.close();
    } catch {
      // ignore close errors
    }
  };
}

export interface DerivAuthCheckResult {
  authorized: boolean;
  isVirtual: boolean;
  loginid?: string;
  currency?: string;
  balance?: number;
  error?: string;
}

export async function authorizeDerivToken(
  token: string,
  appId?: string
): Promise<DerivAuthCheckResult> {
  const clean = token.trim();
  if (!clean) {
    return { authorized: false, isVirtual: true, error: 'No API token provided' };
  }
  try {
    const res = await sendDerivRpcRequest<{
      authorize?: {
        is_virtual?: number;
        loginid?: string;
        currency?: string;
        balance?: number;
      };
    }>({ authorize: clean }, { appId });

    const auth = res.authorize;
    if (!auth) {
      return { authorized: false, isVirtual: true, error: 'Authorization rejected' };
    }
    return {
      authorized: true,
      isVirtual: Boolean(auth.is_virtual),
      loginid: auth.loginid,
      currency: auth.currency || 'USD',
      balance: typeof auth.balance === 'number' ? auth.balance : undefined,
    };
  } catch (err) {
    return {
      authorized: false,
      isVirtual: true,
      error: err instanceof Error ? err.message : 'Authorization failed',
    };
  }
}

export function canStartDerivExecution(params: {
  accountMode: DerivAccountMode;
  realConfirmed: boolean;
  contractCheck: DerivContractCheckResult | null;
  apiToken?: string;
  accountAuthorized?: boolean;
  connectedMode?: DerivAccountMode;
  connectedIsVirtual?: boolean;
  balance?: number | null;
  stake?: number;
  pendingRecovery?: boolean;
  requiredContractType?: string;
}): { allowed: boolean; reason?: string } {
  const {
    accountMode,
    realConfirmed,
    contractCheck,
    apiToken,
    accountAuthorized,
    connectedMode,
    connectedIsVirtual,
    balance,
    stake,
    pendingRecovery,
    requiredContractType,
  } = params;

  if (accountMode === 'REAL' && !realConfirmed) {
    return {
      allowed: false,
      reason: 'Real trading requires explicit user confirmation. Demo remains active by default.',
    };
  }

  // Support both server-authenticated session checks and pure unit checks
  if (accountAuthorized !== undefined) {
    if (!accountAuthorized) {
      return {
        allowed: false,
        reason:
          accountMode === 'DEMO'
            ? 'Connect your Deriv Demo (VRTC) account API token before running the bot.'
            : 'Connect and authorize your Deriv Real account API token before running.',
      };
    }
    if (connectedMode && connectedMode !== accountMode) {
      return {
        allowed: false,
        reason: `Connected account is ${connectedMode}; reconnect in ${accountMode} mode to proceed.`,
      };
    }
    if (accountMode === 'REAL' && connectedIsVirtual === true) {
      return {
        allowed: false,
        reason: 'Safety block: connected Deriv account is Virtual; REAL trading is prohibited.',
      };
    }
    if (accountMode === 'DEMO' && connectedIsVirtual === false) {
      return {
        allowed: false,
        reason: 'Safety block: connected Deriv account is Real; DEMO mode requires a VRTC Demo account.',
      };
    }
  } else if (accountMode === 'REAL' && !(apiToken && apiToken.trim())) {
    return {
      allowed: false,
      reason: 'A verified Deriv Real API token is required before executing live contracts.',
    };
  }

  if (pendingRecovery) {
    return {
      allowed: false,
      reason: 'Verifying an interrupted purchase with Deriv before allowing new orders.',
    };
  }

  if (!contractCheck || !contractCheck.verified) {
    return {
      allowed: false,
      reason: 'Contract availability must be verified through the Deriv API before running.',
    };
  }
  if (!contractCheck.available) {
    return {
      allowed: false,
      reason: contractCheck.message || 'Selected contract is currently unavailable.',
    };
  }
  if (
    requiredContractType &&
    contractCheck.supportedOptionTypes.length > 0 &&
    requiredContractType !== 'ACCU' &&
    !contractCheck.supportedOptionTypes.includes(requiredContractType)
  ) {
    return {
      allowed: false,
      reason: `${requiredContractType} is not offered on ${contractCheck.symbol} by Deriv.`,
    };
  }
  if (
    typeof balance === 'number' &&
    typeof stake === 'number' &&
    Number.isFinite(stake) &&
    stake > balance
  ) {
    return {
      allowed: false,
      reason: `Insufficient Deriv balance ($${balance.toFixed(2)}) for stake $${stake.toFixed(2)}.`,
    };
  }
  return { allowed: true };
}

async function derivApiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(getApiUrl(path), {
    ...init,
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      `Deriv trading server unreachable at ${path} (HTTP ${res.status}). Start the Express server (npm run dev / npm start).`
    );
  }
  const json = (await res.json()) as T & { ok?: boolean; error?: string };
  if (!res.ok || (json && typeof json === 'object' && 'ok' in json && json.ok === false)) {
    throw new Error(json?.error || `Deriv API server error (HTTP ${res.status})`);
  }
  return json;
}

let browserEngineSingleton: DerivTradingEngineCore | null = null;
let localBackendTransportPreference: DerivTransportMode = 'LOCAL_BACKEND';

export function getBrowserDerivEngine(
  options?: DerivTradingEngineCoreOptions
): DerivTradingEngineCore {
  if (!browserEngineSingleton) {
    browserEngineSingleton = new DerivTradingEngineCore({
      transportMode: 'BROWSER_DIRECT',
      ...options,
    });
  }
  return browserEngineSingleton;
}

export function isLocalBackendAvailable(): boolean {
  return isLocalDesktopBackend();
}

export function getActiveDerivTransportMode(): DerivTransportMode {
  if (!isLocalDesktopBackend()) {
    return 'BROWSER_DIRECT';
  }
  return localBackendTransportPreference;
}

export function setLocalDerivTransportPreference(mode: DerivTransportMode): DerivTransportMode {
  if (!isLocalDesktopBackend()) {
    localBackendTransportPreference = 'BROWSER_DIRECT';
    return 'BROWSER_DIRECT';
  }
  localBackendTransportPreference = mode;
  return localBackendTransportPreference;
}

export function subscribeBrowserDerivSnapshot(
  listener: (snapshot: DerivEngineSnapshot) => void
): () => void {
  return getBrowserDerivEngine().subscribe(listener);
}

export async function fetchDerivEngineStatus(): Promise<DerivEngineSnapshot> {
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    return getBrowserDerivEngine().getSnapshot();
  }
  const res = await derivApiJson<{ ok: true; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/status',
    { method: 'GET' }
  );
  return res.snapshot;
}

export async function connectDerivAccount(params: {
  accountMode: DerivAccountMode;
  appId: string;
  token?: string;
  useStoredToken?: boolean;
  realConfirmed?: boolean;
}): Promise<DerivEngineSnapshot> {
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    return getBrowserDerivEngine().connect(params);
  }
  const res = await derivApiJson<{ ok: true; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/connect',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  return res.snapshot;
}

export async function disconnectDerivAccount(
  params: {
    clearToken?: boolean;
    accountMode?: DerivAccountMode;
  } = {}
): Promise<DerivEngineSnapshot> {
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    return getBrowserDerivEngine().disconnect(params);
  }
  const res = await derivApiJson<{ ok: true; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/disconnect',
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
  return res.snapshot;
}

export async function pushDerivConfigToServer(
  config: DerivBotConfig
): Promise<DerivEngineSnapshot> {
  const safeConfig: DerivBotConfig = { ...config, apiToken: '' };
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    const engine = getBrowserDerivEngine();
    engine.updateConfig(safeConfig);
    return engine.getSnapshot();
  }
  const res = await derivApiJson<{ ok: true; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/config',
    {
      method: 'POST',
      body: JSON.stringify({ config: safeConfig }),
    }
  );
  return res.snapshot;
}

export async function requestDerivProposal(
  config: DerivBotConfig
): Promise<{ quote: DerivProposalQuote; snapshot: DerivEngineSnapshot }> {
  const safeConfig: DerivBotConfig = { ...config, apiToken: '' };
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    const engine = getBrowserDerivEngine();
    const quote = await engine.requestProposal(safeConfig);
    return { quote, snapshot: engine.getSnapshot() };
  }
  return derivApiJson<{ ok: true; quote: DerivProposalQuote; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/proposal',
    {
      method: 'POST',
      body: JSON.stringify({ config: safeConfig }),
    }
  );
}

export async function startDerivBotEngine(
  config: DerivBotConfig
): Promise<DerivEngineSnapshot> {
  const safeConfig: DerivBotConfig = { ...config, apiToken: '' };
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    return getBrowserDerivEngine().startBot(safeConfig);
  }
  const res = await derivApiJson<{ ok: true; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/bot/start',
    {
      method: 'POST',
      body: JSON.stringify({ config: safeConfig }),
    }
  );
  return res.snapshot;
}

export async function stopDerivBotEngine(reason = 'Stopped by user'): Promise<DerivEngineSnapshot> {
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    return getBrowserDerivEngine().stopBot(reason);
  }
  const res = await derivApiJson<{ ok: true; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/bot/stop',
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }
  );
  return res.snapshot;
}

export async function resetDerivBotEngine(): Promise<DerivEngineSnapshot> {
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    return getBrowserDerivEngine().resetSession();
  }
  const res = await derivApiJson<{ ok: true; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/bot/reset',
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
  return res.snapshot;
}

export async function sellDerivContract(contractId: number): Promise<{
  sold: boolean;
  contractId: number;
  soldFor?: number;
  message: string;
  snapshot: DerivEngineSnapshot;
}> {
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    const engine = getBrowserDerivEngine();
    const res = await engine.sellContract(contractId);
    return { ...res, snapshot: engine.getSnapshot() };
  }
  return derivApiJson('/api/deriv/contract/sell', {
    method: 'POST',
    body: JSON.stringify({ contractId }),
  });
}

export async function syncDerivEngine(): Promise<DerivEngineSnapshot> {
  if (getActiveDerivTransportMode() === 'BROWSER_DIRECT') {
    return getBrowserDerivEngine().syncAll();
  }
  const res = await derivApiJson<{ ok: true; snapshot: DerivEngineSnapshot }>(
    '/api/deriv/sync',
    {
      method: 'POST',
      body: JSON.stringify({}),
    }
  );
  return res.snapshot;
}
