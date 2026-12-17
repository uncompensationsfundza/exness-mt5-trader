import {
  DerivAccountInfo,
  DerivAccountMode,
  DerivBotConfig,
  DerivContractCheckResult,
  DerivEngineSnapshot,
  DerivErrorCategory,
  DerivExecutionPhase,
  DerivGrowthRate,
  DerivLogEntry,
  DerivOpenContract,
  DerivProposalQuote,
  DerivSessionState,
  DerivStrategyId,
  DerivTickPoint,
  DerivTradeEntry,
  DerivTradeType,
  DerivTransportMode,
  DerivVolatilityAsset,
} from '../types/deriv';
import {
  advanceDerivSessionState,
  buildDerivProposalRequest,
  DEFAULT_DERIV_BOT_CONFIG,
  evaluateSessionThresholds,
  getDerivStrategyTemplate,
  initDerivSessionState,
  validateDerivBotConfig,
} from './derivStrategies';
import {
  evaluateContractsForResponse,
  FALLBACK_VOLATILITY_INDEX_ASSETS,
  getDerivWebSocketCandidates,
  normalizeVolatilityAssets,
} from './derivApiClient';

export interface DerivEngineSocket {
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener(type: string, listener: (event: any) => void): void;
  readyState: number;
}

export type DerivEngineSocketFactory = (url: string) => DerivEngineSocket;

export interface PendingRpc {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  actionName: string;
}

export interface PendingBuyRecord {
  symbol: string;
  tradeType: DerivTradeType;
  contractType: string;
  stake: number;
  askPrice: number;
  proposedAtEpoch: number;
  lastKnownTxId: number;
  strategyId: DerivStrategyId;
  strategyName: string;
  growthRate?: DerivGrowthRate;
  takeProfit?: number;
}

export interface TrackedContractMeta {
  strategyId: DerivStrategyId;
  strategyName: string;
  tradeType: DerivTradeType;
  accountMode: DerivAccountMode;
  growthRate?: DerivGrowthRate;
  takeProfit?: number;
}

export interface PersistedDerivRuntime {
  version: 1;
  sessionState?: DerivSessionState;
  settledContractIds?: number[];
  trackedMeta?: Record<string, TrackedContractMeta>;
  pendingBuy?: PendingBuyRecord | null;
}

export interface DerivTokenVaultAdapter {
  loadToken(mode: DerivAccountMode): string;
  saveToken(mode: DerivAccountMode, token: string): void;
  clearToken(mode: DerivAccountMode): void;
  getSummary(): {
    hasDemoToken: boolean;
    hasRealToken: boolean;
    maskedDemoToken: string;
    maskedRealToken: string;
  };
  redactSecrets(text: string, knownTokens?: Array<string | undefined | null>): string;
}

export interface DerivRuntimePersistenceAdapter {
  load(): PersistedDerivRuntime | null;
  save(state: PersistedDerivRuntime): void;
}

export function maskDerivTokenValue(token?: string | null): string {
  const clean = typeof token === 'string' ? token.trim() : '';
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

export function redactDerivTokenText(
  text: string,
  knownTokens: Array<string | undefined | null> = []
): string {
  if (!text) return '';
  let output = text;
  for (const tok of knownTokens) {
    const clean = typeof tok === 'string' ? tok.trim() : '';
    if (clean.length >= 4) {
      output = output.split(clean).join('[REDACTED_TOKEN]');
    }
  }
  output = output.replace(/"authorize"\s*:\s*"[^"]+"/gi, '"authorize":"[REDACTED_TOKEN]"');
  return output;
}

export function createInMemoryTokenVault(): DerivTokenVaultAdapter {
  const mem: { DEMO?: string; REAL?: string } = {};
  return {
    loadToken(mode) {
      return mem[mode] ?? '';
    },
    saveToken(mode, token) {
      const clean = token.trim();
      if (!clean) throw new Error('Deriv API token cannot be empty');
      mem[mode] = clean;
    },
    clearToken(mode) {
      delete mem[mode];
    },
    getSummary() {
      return {
        hasDemoToken: Boolean(mem.DEMO),
        hasRealToken: Boolean(mem.REAL),
        maskedDemoToken: maskDerivTokenValue(mem.DEMO),
        maskedRealToken: maskDerivTokenValue(mem.REAL),
      };
    },
    redactSecrets(text, knownTokens = []) {
      return redactDerivTokenText(text, [...knownTokens, mem.DEMO, mem.REAL]);
    },
  };
}

export function createInMemoryRuntimePersistence(): DerivRuntimePersistenceAdapter {
  let state: PersistedDerivRuntime | null = null;
  return {
    load() {
      return state;
    },
    save(next) {
      state = next;
    },
  };
}

export function classifyDerivError(message?: string | null): DerivErrorCategory | null {
  const text = String(message || '').trim();
  if (!text) return null;
  if (
    /\[Authentication\]|\[InvalidToken\]|\[InvalidAppID\]|\[ScopeError\]|\[AccountModeMismatch\]|\[AuthorizeError\]|\[AuthorizationRequired\]|\[PermissionDenied\]|lacks the "trade" permission scope|Explicit user confirmation|requires a Deriv Virtual|requires a non-virtual Real/i.test(
      text
    )
  ) {
    return 'AUTH';
  }
  if (
    /\[Deriv Gateway\]|\[HTTP 5\d\d\]|\[HTTP 403\]|\[HTTP 429\]|\[RateLimit\]|\[MarketIsClosed\]|Cloudflare 520|Deriv gateway/i.test(
      text
    )
  ) {
    return 'GATEWAY';
  }
  if (
    /\[WebSocket Connectivity\]|\[ENOTFOUND\]|\[EAI_AGAIN\]|\[ECONNREFUSED\]|\[ETIMEDOUT\]|\[ECONNRESET\]|\[EPIPE\]|\[CERT_|ERR_TLS_|WebSocket handshake failed|WebSocket is not connected|WebSocket connection closed|transport error|navigator\.onLine|offline|close 1006/i.test(
      text
    )
  ) {
    return 'WEBSOCKET';
  }
  return 'UNKNOWN';
}

async function diagnoseBrowserHandshakeFailure(url: string, code?: number): Promise<string> {
  let host = 'ws.derivws.com';
  try {
    host = new URL(url).hostname || host;
  } catch {
    // ignore URL parse error
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return `[WebSocket Connectivity] Your browser is offline (navigator.onLine = false). Connect your Windows PC to the internet and retry ${host}.`;
  }

  const closeTag = code ? `close ${code}` : 'close 1006';
  if (typeof fetch === 'function' && typeof AbortController !== 'undefined') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      await fetch('https://deriv.com/', {
        method: 'GET',
        mode: 'no-cors',
        cache: 'no-store',
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      return `[Deriv Gateway] Deriv HTTPS is reachable from your PC, but ${host} rejected or dropped the browser WebSocket upgrade (${closeTag}). Check VPN/antivirus WebSocket filtering or try again.`;
    } catch {
      clearTimeout(timer);
      return `[WebSocket Connectivity] Browser could not establish a WebSocket/TLS connection to ${host} (${closeTag}). Check your internet connection, DNS, firewall port 443, or HTTPS proxy settings.`;
    }
  }

  return `[WebSocket Connectivity] Browser WebSocket connection to ${host} closed before opening (${closeTag}).`;
}

export function createBrowserEngineSocketFactory(): DerivEngineSocketFactory {
  return (url: string): DerivEngineSocket => {
    if (typeof WebSocket === 'undefined') {
      throw new Error('[WebSocket Connectivity] Native WebSocket API is unavailable in this environment.');
    }
    const raw = new WebSocket(url);
    const listeners = new Map<string, Set<(event: any) => void>>();
    let opened = false;
    let closedByCaller = false;
    let preOpenEmitted = false;
    let diagnosing = false;

    const dispatch = (type: string, event: any) => {
      for (const listener of listeners.get(type) ?? []) {
        try {
          listener(event);
        } catch {
          // ignore listener exceptions
        }
      }
    };

    raw.addEventListener('open', () => {
      opened = true;
      dispatch('open', {});
    });

    raw.addEventListener('message', (event) => {
      dispatch('message', event);
    });

    const handlePreOpenFailure = (code?: number, reason?: string) => {
      if (opened || closedByCaller || preOpenEmitted || diagnosing) return;
      diagnosing = true;
      void diagnoseBrowserHandshakeFailure(url, code).then((msg) => {
        if (preOpenEmitted || closedByCaller) return;
        preOpenEmitted = true;
        dispatch('error', { message: msg, error: new Error(msg) });
        dispatch('close', { code: code ?? 1006, reason: reason || '', errorMessage: msg });
      });
    };

    raw.addEventListener('error', () => {
      if (!opened) {
        handlePreOpenFailure(1006, '');
      } else if (!closedByCaller) {
        dispatch('error', {
          message: '[WebSocket Connectivity] Browser WebSocket stream interrupted.',
        });
      }
    });

    raw.addEventListener('close', (ev: CloseEvent) => {
      if (!opened) {
        handlePreOpenFailure(ev.code || 1006, ev.reason || '');
      } else {
        dispatch('close', { code: ev.code, reason: ev.reason });
      }
    });

    return {
      get readyState() {
        return raw.readyState;
      },
      send(data: string) {
        raw.send(data);
      },
      close() {
        closedByCaller = true;
        try {
          raw.close();
        } catch {
          // ignore close errors
        }
      },
      addEventListener(type: string, listener: (event: any) => void) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(listener);
      },
      removeEventListener(type: string, listener: (event: any) => void) {
        listeners.get(type)?.delete(listener);
      },
    };
  };
}

export interface DerivTradingEngineCoreOptions {
  socketFactory?: DerivEngineSocketFactory;
  tokenVault?: DerivTokenVaultAdapter;
  runtimePersistence?: DerivRuntimePersistenceAdapter;
  transportMode?: DerivTransportMode;
}

export class DerivTradingEngineCore {
  private socketFactory: DerivEngineSocketFactory;
  private tokenVault: DerivTokenVaultAdapter;
  private runtimePersistence: DerivRuntimePersistenceAdapter;
  private transportMode: DerivTransportMode;

  private ws: DerivEngineSocket | null = null;
  private activeSocketCleanup: (() => void) | null = null;
  private connectionGeneration = 0;
  private isReconnecting = false;
  private nextReqId = 1;
  private pendingRpc = new Map<number, PendingRpc>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private nextCycleTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempt = 0;
  private manualDisconnect = true;
  private destroyed = false;

  private activeConfig: DerivBotConfig = { ...DEFAULT_DERIV_BOT_CONFIG };
  private activeToken = '';
  private running = false;
  private executionPhase: DerivExecutionPhase = 'IDLE';
  private pendingBuy: PendingBuyRecord | null = null;
  private pendingRecovery = false;

  private account: DerivAccountInfo;
  private activeProposal: DerivProposalQuote | null = null;
  private openContracts = new Map<number, DerivOpenContract>();
  private openContractSubIds = new Map<number, string>();
  private balanceSubId: string | null = null;
  private tickSubId: string | null = null;
  private subscribedTickSymbol: string | null = null;
  private recentTicks: DerivTickPoint[] = [];

  private sessionState: DerivSessionState = initDerivSessionState(DEFAULT_DERIV_BOT_CONFIG);
  private settledContractIds = new Set<number>();
  private trackedMeta = new Map<number, TrackedContractMeta>();
  private trades: DerivTradeEntry[] = [];
  private logs: DerivLogEntry[] = [];
  private lastError: string | null = null;

  private contractCheckCache = new Map<string, DerivContractCheckResult>();
  private cachedAssets: DerivVolatilityAsset[] = FALLBACK_VOLATILITY_INDEX_ASSETS;
  private assetsFromApi = false;
  private listeners = new Set<(snapshot: DerivEngineSnapshot) => void>();

  constructor(options: DerivTradingEngineCoreOptions = {}) {
    this.socketFactory = options.socketFactory ?? createBrowserEngineSocketFactory();
    this.tokenVault = options.tokenVault ?? createInMemoryTokenVault();
    this.runtimePersistence =
      options.runtimePersistence ?? createInMemoryRuntimePersistence();
    this.transportMode = options.transportMode ?? 'BROWSER_DIRECT';

    const summary = this.tokenVault.getSummary();
    this.account = {
      connected: false,
      authorized: false,
      connectionStatus: 'DISCONNECTED',
      accountMode: 'DEMO',
      isVirtual: true,
      loginid: '',
      currency: 'USD',
      balance: null,
      appId: DEFAULT_DERIV_BOT_CONFIG.appId,
      hasDemoToken: summary.hasDemoToken,
      hasRealToken: summary.hasRealToken,
      maskedDemoToken: summary.maskedDemoToken,
      maskedRealToken: summary.maskedRealToken,
      lastError: null,
      lastErrorCategory: null,
      transportMode: this.transportMode,
    };
    this.loadRuntimeState();
  }

  private setErrorState(message: string | null, updateAccount = false): void {
    const clean = message ? this.sanitizeMessage(message) : null;
    this.lastError = clean;
    this.account.lastErrorCategory = clean ? classifyDerivError(clean) : null;
    if (updateAccount) {
      this.account.lastError = clean;
    }
  }

  private clearErrorState(): void {
    this.lastError = null;
    this.account.lastError = null;
    this.account.lastErrorCategory = null;
  }

  private loadRuntimeState(): void {
    try {
      const parsed = this.runtimePersistence.load();
      if (!parsed) return;
      if (parsed.sessionState) {
        this.sessionState = parsed.sessionState;
      }
      if (Array.isArray(parsed.settledContractIds)) {
        for (const id of parsed.settledContractIds.slice(-300)) {
          if (typeof id === 'number' && Number.isFinite(id)) {
            this.settledContractIds.add(id);
          }
        }
      }
      if (parsed.trackedMeta && typeof parsed.trackedMeta === 'object') {
        for (const [k, v] of Object.entries(parsed.trackedMeta)) {
          const id = Number(k);
          if (Number.isFinite(id) && v) {
            this.trackedMeta.set(id, v);
          }
        }
      }
      if (parsed.pendingBuy) {
        this.pendingBuy = parsed.pendingBuy;
        this.pendingRecovery = true;
        this.executionPhase = 'RECOVERING_PURCHASE';
      }
    } catch {
      // Ignore corrupt runtime state
    }
  }

  private saveRuntimeState(): void {
    try {
      const trackedObj: Record<string, TrackedContractMeta> = {};
      for (const [k, v] of Array.from(this.trackedMeta.entries()).slice(-100)) {
        trackedObj[String(k)] = v;
      }
      this.runtimePersistence.save({
        version: 1,
        sessionState: this.sessionState,
        settledContractIds: Array.from(this.settledContractIds).slice(-300),
        trackedMeta: trackedObj,
        pendingBuy: this.pendingBuy,
      });
    } catch {
      // Best-effort persistence
    }
  }

  private sanitizeMessage(message: string): string {
    return this.tokenVault.redactSecrets(message, [this.activeToken]);
  }

  private appendLog(message: string, level: DerivLogEntry['level'] = 'INFO'): void {
    const safeMsg = this.sanitizeMessage(message);
    this.logs = [
      {
        id: `deng-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        level,
        message: safeMsg,
      },
      ...this.logs.slice(0, 149),
    ];
    this.emitSnapshot();
  }

  private refreshTokenSummary(): void {
    const summary = this.tokenVault.getSummary();
    this.account.hasDemoToken = summary.hasDemoToken;
    this.account.hasRealToken = summary.hasRealToken;
    this.account.maskedDemoToken = summary.maskedDemoToken;
    this.account.maskedRealToken = summary.maskedRealToken;
  }

  public subscribe(listener: (snapshot: DerivEngineSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSnapshot(): void {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // ignore subscriber errors
      }
    }
  }

  public getSnapshot(): DerivEngineSnapshot {
    return {
      account: {
        ...this.account,
        transportMode: this.transportMode,
        lastErrorCategory:
          this.account.lastErrorCategory ??
          classifyDerivError(this.lastError || this.account.lastError),
      },
      running: this.running,
      executionPhase: this.executionPhase,
      pendingRecovery: this.pendingRecovery,
      activeProposal: this.activeProposal ? { ...this.activeProposal } : null,
      openContracts: Array.from(this.openContracts.values()).sort(
        (a, b) => (b.dateStart ?? b.updatedAt) - (a.dateStart ?? a.updatedAt)
      ),
      sessionState: { ...this.sessionState },
      trades: [...this.trades],
      logs: [...this.logs],
      lastError: this.lastError,
    };
  }

  public updateConfig(nextConfig: Partial<DerivBotConfig>): void {
    const prev = this.activeConfig;
    const merged: DerivBotConfig = {
      ...prev,
      ...nextConfig,
      apiToken: '',
    };
    const quoteInputsChanged =
      prev.symbol !== merged.symbol ||
      prev.tradeType !== merged.tradeType ||
      prev.strategyId !== merged.strategyId ||
      prev.initialStake !== merged.initialStake ||
      prev.growthRate !== merged.growthRate ||
      prev.takeProfit !== merged.takeProfit ||
      prev.optionContractType !== merged.optionContractType ||
      prev.optionDirectionMode !== merged.optionDirectionMode ||
      prev.optionDigitBarrier !== merged.optionDigitBarrier ||
      prev.duration !== merged.duration ||
      prev.durationUnit !== merged.durationUnit;
    if (quoteInputsChanged) {
      this.activeProposal = null;
    }
    this.activeConfig = merged;
    if (!this.running && this.openContracts.size === 0) {
      if (
        this.sessionState.totalTrades === 0 ||
        this.sessionState.strategyId !== merged.strategyId ||
        this.sessionState.tradeType !== merged.tradeType ||
        this.sessionState.initialStake !== merged.initialStake
      ) {
        this.sessionState = initDerivSessionState(merged);
        this.saveRuntimeState();
      }
    }
    this.emitSnapshot();
  }

  private clearTimers(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.nextCycleTimer) {
      clearTimeout(this.nextCycleTimer);
      this.nextCycleTimer = null;
    }
  }

  private rejectAllPendingRpc(reason: string): void {
    for (const [reqId, pending] of this.pendingRpc.entries()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
      this.pendingRpc.delete(reqId);
    }
  }

  private closeSocketOnly(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.activeSocketCleanup) {
      try {
        this.activeSocketCleanup();
      } catch {
        // ignore listener cleanup errors
      }
      this.activeSocketCleanup = null;
    }
    const current = this.ws;
    this.ws = null;
    if (current) {
      try {
        current.close();
      } catch {
        // ignore close failure
      }
    }
    this.balanceSubId = null;
    this.tickSubId = null;
    this.openContractSubIds.clear();
  }

  private extractSocketErrorDetail(event: any, fallback: string): string {
    const raw =
      (typeof event?.message === 'string' && event.message) ||
      (typeof event?.error?.message === 'string' && event.error.message) ||
      (typeof event?.errorMessage === 'string' && event.errorMessage) ||
      (typeof event === 'string' && event) ||
      '';
    const clean = this.sanitizeMessage(raw.trim());
    return clean || fallback;
  }

  private async openSingleSocket(url: string, gen: number): Promise<void> {
    if (gen !== this.connectionGeneration || this.destroyed) {
      throw new Error('Deriv connection superseded by a newer request');
    }
    this.closeSocketOnly();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let ws: DerivEngineSocket;
      try {
        ws = this.socketFactory(url);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        reject(new Error(this.sanitizeMessage(msg)));
        return;
      }
      this.ws = ws;

      const openTimeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        if (this.ws === ws) {
          this.closeSocketOnly();
        }
        reject(
          new Error(
            `[WebSocket Connectivity] [ETIMEDOUT] Timed out connecting to Deriv WebSocket endpoint (${url.split('?')[0]})`
          )
        );
      }, 10000);

      const onOpen = () => {
        if (this.ws !== ws || gen !== this.connectionGeneration) return;
        if (!settled) {
          settled = true;
          clearTimeout(openTimeout);
          this.account.connected = true;
          this.account.connectionStatus = 'CONNECTED';
          this.reconnectAttempt = 0;
          this.startPingLoop();
          this.emitSnapshot();
          resolve();
        }
      };

      const onMessage = (event: any) => {
        if (this.ws !== ws || gen !== this.connectionGeneration) return;
        this.handleSocketMessage(event);
      };

      const onError = (event: any) => {
        if (this.ws !== ws || gen !== this.connectionGeneration) return;
        const msg = this.extractSocketErrorDetail(
          event,
          '[WebSocket Connectivity] Deriv WebSocket transport error (check network connectivity, firewall, or Deriv endpoint status)'
        );
        if (!settled) {
          settled = true;
          clearTimeout(openTimeout);
          this.closeSocketOnly();
          reject(new Error(msg));
        } else {
          this.handleUnexpectedDisconnect(msg);
        }
      };

      const onClose = (event: any) => {
        if (this.ws !== ws || gen !== this.connectionGeneration) return;
        const code = typeof event?.code === 'number' ? event.code : undefined;
        const reasonText =
          typeof event?.reason === 'string' && event.reason.trim() ? event.reason.trim() : '';
        const priorError =
          typeof event?.errorMessage === 'string' && event.errorMessage.trim()
            ? event.errorMessage.trim()
            : '';
        const msg =
          priorError ||
          `[WebSocket Connectivity] Deriv WebSocket connection closed${
            code ? ` (code ${code}${reasonText ? `: ${reasonText}` : ''})` : ''
          }`;
        if (!settled) {
          settled = true;
          clearTimeout(openTimeout);
          this.closeSocketOnly();
          reject(new Error(msg));
        } else {
          this.handleUnexpectedDisconnect(msg);
        }
      };

      this.activeSocketCleanup = () => {
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('message', onMessage);
        ws.removeEventListener('error', onError);
        ws.removeEventListener('close', onClose);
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

  private async openSocket(
    appId: string,
    mode: DerivAccountMode = this.account.accountMode,
    gen: number = this.connectionGeneration
  ): Promise<void> {
    const candidates = getDerivWebSocketCandidates(appId, mode);
    this.account.connected = false;
    this.account.authorized = false;
    this.account.connectionStatus = this.reconnectAttempt > 0 ? 'RECONNECTING' : 'CONNECTING';
    this.emitSnapshot();

    let lastError: Error = new Error('[WebSocket Connectivity] Unable to connect to Deriv WebSocket API');
    for (let i = 0; i < candidates.length; i += 1) {
      if (gen !== this.connectionGeneration || this.destroyed) {
        throw new Error('Deriv connection superseded by a newer request');
      }
      const url = candidates[i];
      try {
        await this.openSingleSocket(url, gen);
        return;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (lastError.message.includes('superseded') || gen !== this.connectionGeneration) {
          throw lastError;
        }
        if (i < candidates.length - 1) {
          this.appendLog(
            `Primary Deriv endpoint failed (${lastError.message}); trying backup endpoint...`,
            'WARN'
          );
        }
      }
    }
    throw lastError;
  }

  private startPingLoop(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === 1) {
        void this.sendRpc({ ping: 1 }, 'ping', 5000).catch(() => {
          // Ping failure handled by close/reconnect
        });
      }
    }, 25000);
  }

  private handleUnexpectedDisconnect(reason: string): void {
    if (this.ws === null && !this.account.connected) return;
    this.closeSocketOnly();
    this.account.connected = false;
    this.account.authorized = false;
    this.rejectAllPendingRpc(reason);

    if (this.manualDisconnect || this.destroyed) {
      this.account.connectionStatus = 'DISCONNECTED';
      this.emitSnapshot();
      return;
    }

    if (this.executionPhase === 'PURCHASING' || this.pendingBuy) {
      this.executionPhase = 'RECOVERING_PURCHASE';
      this.pendingRecovery = true;
      this.running = false;
      this.saveRuntimeState();
      this.appendLog(
        'Connection dropped during contract purchase; pausing new buys until purchase status is verified with Deriv.',
        'WARN'
      );
    }

    this.account.connectionStatus = 'RECONNECTING';
    this.setErrorState(reason, true);
    this.emitSnapshot();

    const delayMs = Math.min(30000, 1000 * Math.pow(2, Math.min(5, this.reconnectAttempt)));
    this.reconnectAttempt += 1;
    this.appendLog(
      `Deriv WebSocket disconnected (${reason}). Reconnecting in ${(delayMs / 1000).toFixed(0)}s...`,
      'WARN'
    );

    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.reconnectAndRecover();
    }, delayMs);
  }

  private async reconnectAndRecover(): Promise<void> {
    if (this.isReconnecting || this.manualDisconnect || this.destroyed || !this.activeToken) return;
    this.isReconnecting = true;
    const gen = this.connectionGeneration;
    try {
      await this.openSocket(this.activeConfig.appId, this.account.accountMode, gen);
      if (gen !== this.connectionGeneration || this.manualDisconnect || this.destroyed) return;
      await this.authorizeSession(
        this.activeToken,
        this.account.accountMode,
        this.activeConfig.realConfirmed
      );
      if (gen !== this.connectionGeneration || this.manualDisconnect || this.destroyed) return;
      await this.postAuthorizeSync();
      this.appendLog(
        `Reconnected and re-authorized Deriv ${this.account.accountMode} account (${this.account.loginid})`,
        'INFO'
      );
      if (this.pendingBuy || this.pendingRecovery) {
        await this.reconcileUncertainPurchase();
      }
      if (this.running && this.executionPhase === 'IDLE' && this.openContracts.size === 0) {
        this.scheduleNextCycle(600);
      }
    } catch (err) {
      if (gen !== this.connectionGeneration || this.manualDisconnect || this.destroyed) return;
      const msg = this.sanitizeMessage(err instanceof Error ? err.message : String(err));
      const isPermanentAuthError = classifyDerivError(msg) === 'AUTH';
      if (isPermanentAuthError) {
        this.manualDisconnect = true;
        this.activeToken = '';
        this.closeSocketOnly();
        this.account.connected = false;
        this.account.authorized = false;
        this.account.connectionStatus = 'ERROR';
        this.setErrorState(msg, true);
        this.appendLog(`Deriv auto-reconnect halted: ${msg}`, 'ERROR');
        return;
      }
      this.setErrorState(msg, true);
      this.account.connectionStatus = 'RECONNECTING';
      this.emitSnapshot();
      const delayMs = Math.min(30000, 1000 * Math.pow(2, Math.min(5, this.reconnectAttempt)));
      this.reconnectAttempt += 1;
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        void this.reconnectAndRecover();
      }, delayMs);
    } finally {
      this.isReconnecting = false;
    }
  }

  private sendRpc<T = any>(
    payload: Record<string, unknown>,
    actionName: string,
    timeoutMs = 12000
  ): Promise<T> {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) {
      return Promise.reject(
        new Error(`[WebSocket Connectivity] Deriv WebSocket is not connected (cannot send ${actionName})`)
      );
    }

    const reqId = this.nextReqId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpc.delete(reqId);
        reject(
          new Error(`[Deriv Gateway] Deriv API request "${actionName}" timed out after ${timeoutMs}ms`)
        );
      }, timeoutMs);

      this.pendingRpc.set(reqId, { resolve, reject, timer, actionName });
      try {
        ws.send(JSON.stringify({ ...payload, req_id: reqId }));
      } catch (err) {
        clearTimeout(timer);
        this.pendingRpc.delete(reqId);
        reject(
          new Error(
            this.sanitizeMessage(err instanceof Error ? err.message : `Failed sending ${actionName}`)
          )
        );
      }
    });
  }

  private handleSocketMessage(event: any): void {
    let data: any;
    try {
      data = JSON.parse(String(event?.data ?? '{}'));
    } catch {
      return;
    }

    if (data.msg_type === 'balance' && data.balance) {
      if (data.subscription?.id) {
        this.balanceSubId = String(data.subscription.id);
      }
      if (typeof data.balance.balance === 'number') {
        this.account.balance = Number(data.balance.balance);
        this.account.currency = String(data.balance.currency || this.account.currency || 'USD');
        if (data.balance.loginid) {
          this.account.loginid = String(data.balance.loginid);
        }
        this.account.lastBalanceUpdate = Date.now();
        this.emitSnapshot();
      }
    } else if (data.msg_type === 'tick' && data.tick) {
      if (data.subscription?.id) {
        this.tickSubId = String(data.subscription.id);
      }
      const quote = Number(data.tick.quote);
      const epoch = Number(data.tick.epoch || Math.floor(Date.now() / 1000));
      const symbol = String(data.tick.symbol || '');
      if (Number.isFinite(quote) && symbol) {
        this.recentTicks = [...this.recentTicks.slice(-59), { symbol, epoch, quote }];
      }
    } else if (data.msg_type === 'proposal_open_contract' && data.proposal_open_contract) {
      if (data.subscription?.id && data.proposal_open_contract.contract_id) {
        this.openContractSubIds.set(
          Number(data.proposal_open_contract.contract_id),
          String(data.subscription.id)
        );
      }
      this.handleProposalOpenContract(data.proposal_open_contract);
    }

    const reqId = typeof data.req_id === 'number' ? data.req_id : undefined;
    if (reqId !== undefined && this.pendingRpc.has(reqId)) {
      const pending = this.pendingRpc.get(reqId)!;
      clearTimeout(pending.timer);
      this.pendingRpc.delete(reqId);
      if (data.error) {
        const rawText = data.error.message || `Deriv API error (${data.error.code || 'unknown'})`;
        const codeTag = data.error.code ? `[${String(data.error.code)}] ` : '';
        const friendly =
          data.error.code === 'InvalidToken'
            ? `[Authentication] ${codeTag}${rawText} Check that your Deriv Demo (VRTC) API token is valid and not revoked.`
            : data.error.code === 'InvalidAppID'
            ? `[Authentication] ${codeTag}${rawText} Verify that Deriv App ID "${this.account.appId}" is registered and active.`
            : data.error.code === 'AuthorizationRequired' || data.error.code === 'PermissionDenied'
            ? `[Authentication] ${codeTag}${rawText} Ensure your Deriv API token has Read and Trade scopes.`
            : `${codeTag}${rawText}`;
        const msg = this.sanitizeMessage(friendly);
        const err = new Error(msg) as Error & { code?: string };
        err.code = data.error.code;
        pending.reject(err);
      } else {
        pending.resolve(data);
      }
    }
  }

  private async authorizeSession(
    token: string,
    expectedMode: DerivAccountMode,
    realConfirmed: boolean
  ): Promise<void> {
    if (expectedMode === 'REAL' && !realConfirmed) {
      throw new Error(
        '[Authentication] Explicit user confirmation is required before authenticating a Real Deriv account.'
      );
    }
    this.account.authorized = false;
    this.account.connectionStatus = 'AUTHENTICATING';
    this.emitSnapshot();

    const res = await this.sendRpc<{
      authorize?: {
        loginid?: string;
        currency?: string;
        balance?: number;
        is_virtual?: number | boolean;
        scopes?: string[];
      };
    }>({ authorize: token }, 'authorize');

    const auth = res.authorize;
    if (!auth || !auth.loginid) {
      throw new Error(
        '[Authentication] [AuthorizeError] Deriv authorization response did not return an account loginid.'
      );
    }

    if (Array.isArray(auth.scopes) && !auth.scopes.includes('trade')) {
      throw new Error(
        `[Authentication] [ScopeError] Deriv token for ${auth.loginid} lacks the "trade" permission scope (scopes: ${
          auth.scopes.join(', ') || 'none'
        }). Create a token with Read + Trade scopes in Deriv.`
      );
    }

    const isVirtual = Boolean(auth.is_virtual);
    if (expectedMode === 'DEMO' && !isVirtual) {
      throw new Error(
        `[Authentication] [AccountModeMismatch] Token belongs to Real account (${auth.loginid}). Demo mode requires a Deriv Virtual (VRTC) demo token.`
      );
    }
    if (expectedMode === 'REAL' && isVirtual) {
      throw new Error(
        `[Authentication] [AccountModeMismatch] Token belongs to Demo account (${auth.loginid}). Real mode requires a non-virtual Real Deriv token.`
      );
    }

    this.account.authorized = true;
    this.account.accountMode = expectedMode;
    this.account.isVirtual = isVirtual;
    this.account.loginid = String(auth.loginid);
    this.account.currency = String(auth.currency || 'USD');
    this.account.balance = typeof auth.balance === 'number' ? Number(auth.balance) : null;
    this.account.lastBalanceUpdate = Date.now();
    this.account.connectionStatus = 'AUTHENTICATED';
    this.clearErrorState();
    this.emitSnapshot();
  }

  public async connect(params: {
    accountMode: DerivAccountMode;
    appId?: string;
    token?: string;
    useStoredToken?: boolean;
    realConfirmed?: boolean;
  }): Promise<DerivEngineSnapshot> {
    const mode = params.accountMode;
    const appId = String(params.appId || this.activeConfig.appId || '1089').trim() || '1089';
    const realConfirmed = Boolean(params.realConfirmed);

    if (mode === 'REAL' && !realConfirmed) {
      throw new Error(
        '[Authentication] Explicit user confirmation is required before connecting a Real Deriv account.'
      );
    }

    let tokenToUse = typeof params.token === 'string' ? params.token.trim() : '';
    if (!tokenToUse && params.useStoredToken !== false) {
      tokenToUse = this.tokenVault.loadToken(mode);
    }
    if (!tokenToUse) {
      throw new Error(
        mode === 'DEMO'
          ? '[Authentication] Enter your Deriv Demo (VRTC) API token to connect.'
          : '[Authentication] Enter your Deriv Real API token to connect.'
      );
    }

    if (this.running) {
      this.stopBot('Switched Deriv account connection');
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const gen = ++this.connectionGeneration;
    this.reconnectAttempt = 0;
    this.manualDisconnect = true;
    this.closeSocketOnly();
    this.rejectAllPendingRpc('Starting a new Deriv connection');
    this.openContracts.clear();
    this.activeProposal = null;
    this.activeConfig = {
      ...this.activeConfig,
      accountMode: mode,
      realConfirmed: mode === 'REAL' ? realConfirmed : false,
      appId,
      apiToken: '',
    };
    this.account.connected = false;
    this.account.authorized = false;
    this.account.connectionStatus = 'CONNECTING';
    this.account.accountMode = mode;
    this.account.appId = appId;
    this.clearErrorState();
    this.emitSnapshot();

    try {
      await this.openSocket(appId, mode, gen);
      if (gen !== this.connectionGeneration || this.destroyed) {
        throw new Error('Deriv connection superseded by a newer request');
      }
      await this.authorizeSession(tokenToUse, mode, realConfirmed);
      if (gen !== this.connectionGeneration || this.destroyed) {
        throw new Error('Deriv connection superseded by a newer request');
      }
      this.tokenVault.saveToken(mode, tokenToUse);
      this.activeToken = tokenToUse;
      this.manualDisconnect = false;
      this.refreshTokenSummary();
      await this.postAuthorizeSync();

      this.appendLog(
        `Connected & authorized Deriv ${mode} account ${this.account.loginid} (${this.account.currency} ${
          this.account.balance !== null ? this.account.balance.toFixed(2) : '—'
        }) via ${this.transportMode === 'BROWSER_DIRECT' ? 'Direct Browser WS' : 'Local Backend WS'}`,
        'INFO'
      );

      if (this.pendingBuy || this.pendingRecovery) {
        await this.reconcileUncertainPurchase();
      }
      return this.getSnapshot();
    } catch (err) {
      const msg = redactDerivTokenText(
        err instanceof Error ? err.message : 'Unable to authorize Deriv account',
        [tokenToUse]
      );
      if (gen === this.connectionGeneration) {
        this.manualDisconnect = true;
        this.activeToken = '';
        this.closeSocketOnly();
        this.account.connected = false;
        this.account.authorized = false;
        this.account.connectionStatus = 'ERROR';
        this.setErrorState(msg, true);
        this.refreshTokenSummary();
        this.appendLog(`Deriv connection failed: ${msg}`, 'ERROR');
      }
      throw new Error(msg);
    }
  }

  public disconnect(
    options: { clearToken?: boolean; accountMode?: DerivAccountMode } = {}
  ): DerivEngineSnapshot {
    if (this.running) {
      this.stopBot('Disconnected Deriv session');
    }
    this.connectionGeneration += 1;
    this.manualDisconnect = true;
    this.clearTimers();
    this.closeSocketOnly();
    this.rejectAllPendingRpc('Disconnected by user');
    this.activeToken = '';
    this.activeProposal = null;
    this.openContracts.clear();

    if (options.clearToken) {
      const targetMode = options.accountMode ?? this.account.accountMode;
      this.tokenVault.clearToken(targetMode);
      this.appendLog(`Cleared saved Deriv ${targetMode} API token`, 'INFO');
    } else {
      this.appendLog('Disconnected Deriv account session', 'INFO');
    }

    this.account.connected = false;
    this.account.authorized = false;
    this.account.connectionStatus = 'DISCONNECTED';
    this.account.loginid = '';
    this.account.balance = null;
    this.clearErrorState();
    this.refreshTokenSummary();
    this.emitSnapshot();
    return this.getSnapshot();
  }

  private async postAuthorizeSync(): Promise<void> {
    try {
      const balRes = await this.sendRpc<{
        balance?: { balance?: number; currency?: string; loginid?: string };
        subscription?: { id?: string };
      }>({ balance: 1, subscribe: 1 }, 'balance');
      if (balRes.subscription?.id) {
        this.balanceSubId = String(balRes.subscription.id);
      }
      if (balRes.balance && typeof balRes.balance.balance === 'number') {
        this.account.balance = Number(balRes.balance.balance);
        this.account.currency = String(balRes.balance.currency || this.account.currency);
        this.account.lastBalanceUpdate = Date.now();
      }
    } catch (err) {
      this.appendLog(
        `Balance sync warning: ${err instanceof Error ? err.message : String(err)}`,
        'WARN'
      );
    }

    await this.syncPortfolio();
    await this.syncTradeHistory();
    await this.ensureTickSubscription(this.activeConfig.symbol).catch(() => undefined);
    this.emitSnapshot();
  }

  private async ensureTickSubscription(symbol: string): Promise<void> {
    const clean = symbol.trim();
    if (!clean || !this.ws || this.ws.readyState !== 1) return;
    if (this.subscribedTickSymbol === clean && this.tickSubId) return;

    if (this.tickSubId) {
      void this.sendRpc({ forget: this.tickSubId }, 'forget_ticks', 4000).catch(() => undefined);
      this.tickSubId = null;
    }
    this.subscribedTickSymbol = clean;
    this.recentTicks = [];

    const res = await this.sendRpc<{
      tick?: { quote?: number; epoch?: number; symbol?: string };
      subscription?: { id?: string };
    }>({ ticks: clean, subscribe: 1 }, 'ticks', 8000);
    if (res.subscription?.id) {
      this.tickSubId = String(res.subscription.id);
    }
    if (res.tick && typeof res.tick.quote === 'number') {
      this.recentTicks = [
        {
          symbol: String(res.tick.symbol || clean),
          epoch: Number(res.tick.epoch || Math.floor(Date.now() / 1000)),
          quote: Number(res.tick.quote),
        },
      ];
    }
  }

  public async syncPortfolio(): Promise<DerivOpenContract[]> {
    if (!this.account.authorized) return [];
    const res = await this.sendRpc<{
      portfolio?: {
        contracts?: Array<{
          contract_id: number;
          contract_type?: string;
          symbol?: string;
          buy_price?: number;
          payout?: number;
          purchase_time?: number;
          date_start?: number;
          expiry_time?: number;
          longcode?: string;
          shortcode?: string;
          currency?: string;
          transaction_id?: number;
        }>;
      };
    }>({ portfolio: 1 }, 'portfolio');

    const contracts = Array.isArray(res.portfolio?.contracts) ? res.portfolio.contracts : [];
    const activeIds = new Set<number>();

    for (const item of contracts) {
      const cid = Number(item.contract_id);
      if (!Number.isFinite(cid)) continue;
      activeIds.add(cid);

      if (!this.openContracts.has(cid)) {
        const meta = this.trackedMeta.get(cid);
        const cType = String(item.contract_type || '').toUpperCase();
        const tradeType: DerivTradeType =
          meta?.tradeType ?? (cType === 'ACCU' ? 'ACCUMULATORS' : 'OPTIONS');
        this.openContracts.set(cid, {
          contractId: cid,
          transactionId: item.transaction_id ? Number(item.transaction_id) : undefined,
          symbol: String(item.symbol || ''),
          tradeType,
          contractType: cType,
          shortcode: String(item.shortcode || ''),
          longcode: String(item.longcode || ''),
          accountMode: meta?.accountMode ?? this.account.accountMode,
          currency: String(item.currency || this.account.currency || 'USD'),
          buyPrice: Number(item.buy_price ?? 0),
          payout: typeof item.payout === 'number' ? Number(item.payout) : undefined,
          profit: 0,
          status: 'open',
          isSold: false,
          isSettled: false,
          isValidToSell: false,
          isExpired: false,
          dateStart: item.date_start ? Number(item.date_start) : item.purchase_time,
          dateExpiry: item.expiry_time ? Number(item.expiry_time) : undefined,
          takeProfit: meta?.takeProfit,
          growthRate: meta?.growthRate,
          updatedAt: Date.now(),
        });
      }

      if (!this.openContractSubIds.has(cid)) {
        await this.subscribeOpenContract(cid).catch((err) => {
          this.appendLog(
            `Unable to monitor contract ${cid}: ${err instanceof Error ? err.message : String(err)}`,
            'WARN'
          );
        });
      }
    }

    for (const existingId of Array.from(this.openContracts.keys())) {
      if (!activeIds.has(existingId) && !this.settledContractIds.has(existingId)) {
        await this.fetchSingleOpenContract(existingId).catch(() => undefined);
      }
    }

    this.emitSnapshot();
    return Array.from(this.openContracts.values());
  }

  private async subscribeOpenContract(contractId: number): Promise<void> {
    const res = await this.sendRpc<{
      proposal_open_contract?: any;
      subscription?: { id?: string };
    }>(
      {
        proposal_open_contract: 1,
        contract_id: contractId,
        subscribe: 1,
      },
      `proposal_open_contract:${contractId}`
    );
    if (res.subscription?.id) {
      this.openContractSubIds.set(contractId, String(res.subscription.id));
    }
    if (res.proposal_open_contract) {
      this.handleProposalOpenContract(res.proposal_open_contract);
    }
  }

  private async fetchSingleOpenContract(contractId: number): Promise<void> {
    const res = await this.sendRpc<{ proposal_open_contract?: any }>(
      {
        proposal_open_contract: 1,
        contract_id: contractId,
      },
      `proposal_open_contract_once:${contractId}`
    );
    if (res.proposal_open_contract) {
      this.handleProposalOpenContract(res.proposal_open_contract);
    }
  }

  private handleProposalOpenContract(poc: any): void {
    const cid = Number(poc.contract_id);
    if (!Number.isFinite(cid)) return;

    const meta = this.trackedMeta.get(cid);
    const cType = String(poc.contract_type || '').toUpperCase();
    const tradeType: DerivTradeType =
      meta?.tradeType ?? (cType === 'ACCU' ? 'ACCUMULATORS' : 'OPTIONS');
    const buyPrice = Number(poc.buy_price ?? this.openContracts.get(cid)?.buyPrice ?? 0);
    const sellPrice = typeof poc.sell_price === 'number' ? Number(poc.sell_price) : undefined;
    const bidPrice = typeof poc.bid_price === 'number' ? Number(poc.bid_price) : undefined;
    const payout =
      typeof poc.payout === 'number' ? Number(poc.payout) : this.openContracts.get(cid)?.payout;

    const statusRaw = String(poc.status || 'open').toLowerCase();
    const status: DerivOpenContract['status'] =
      statusRaw === 'won' || statusRaw === 'lost' || statusRaw === 'sold' ? statusRaw : 'open';
    const isSold = Boolean(poc.is_sold) || status !== 'open';
    const isSettled =
      Boolean(poc.is_settled) || status === 'won' || status === 'lost' || status === 'sold';
    const isExpired = Boolean(poc.is_expired);
    const isValidToSell = Boolean(poc.is_valid_to_sell) && !isSold;

    const computedProfit =
      typeof poc.profit === 'number'
        ? Number(poc.profit)
        : sellPrice !== undefined
        ? Number((sellPrice - buyPrice).toFixed(2))
        : bidPrice !== undefined
        ? Number((bidPrice - buyPrice).toFixed(2))
        : 0;

    const updatedContract: DerivOpenContract = {
      contractId: cid,
      transactionId:
        typeof poc.transaction_ids?.buy === 'number'
          ? Number(poc.transaction_ids.buy)
          : this.openContracts.get(cid)?.transactionId,
      symbol: String(poc.underlying || poc.symbol || this.openContracts.get(cid)?.symbol || ''),
      tradeType,
      contractType: cType || this.openContracts.get(cid)?.contractType || '',
      shortcode: String(poc.shortcode || this.openContracts.get(cid)?.shortcode || ''),
      longcode: String(poc.longcode || this.openContracts.get(cid)?.longcode || ''),
      accountMode: meta?.accountMode ?? this.account.accountMode,
      currency: String(poc.currency || this.account.currency || 'USD'),
      buyPrice,
      bidPrice,
      payout,
      profit: Number(computedProfit.toFixed(2)),
      profitPercentage:
        typeof poc.profit_percentage === 'number' ? Number(poc.profit_percentage) : undefined,
      status,
      isSold,
      isSettled,
      isValidToSell,
      isExpired,
      validationError:
        typeof poc.validation_error === 'string' && poc.validation_error.trim()
          ? poc.validation_error.trim()
          : undefined,
      entrySpot:
        typeof poc.entry_spot === 'number'
          ? Number(poc.entry_spot)
          : typeof poc.entry_tick === 'number'
          ? Number(poc.entry_tick)
          : undefined,
      currentSpot: typeof poc.current_spot === 'number' ? Number(poc.current_spot) : undefined,
      exitSpot:
        typeof poc.exit_tick === 'number'
          ? Number(poc.exit_tick)
          : typeof poc.sell_spot === 'number'
          ? Number(poc.sell_spot)
          : undefined,
      tickCount:
        typeof poc.tick_count === 'number'
          ? Number(poc.tick_count)
          : Array.isArray(poc.tick_stream)
          ? poc.tick_stream.length
          : undefined,
      dateStart: typeof poc.date_start === 'number' ? Number(poc.date_start) : undefined,
      dateExpiry: typeof poc.date_expiry === 'number' ? Number(poc.date_expiry) : undefined,
      takeProfit:
        typeof poc.limit_order?.take_profit?.order_amount === 'number'
          ? Number(poc.limit_order.take_profit.order_amount)
          : meta?.takeProfit,
      growthRate:
        typeof poc.growth_rate === 'number'
          ? (Number(poc.growth_rate) as DerivGrowthRate)
          : meta?.growthRate,
      updatedAt: Date.now(),
    };

    if (!isSettled && !isSold) {
      this.openContracts.set(cid, updatedContract);
      this.emitSnapshot();
      return;
    }

    this.openContracts.delete(cid);
    const subId = this.openContractSubIds.get(cid);
    if (subId) {
      this.openContractSubIds.delete(cid);
      void this.sendRpc({ forget: subId }, 'forget_poc', 4000).catch(() => undefined);
    }

    if (this.settledContractIds.has(cid)) {
      if (this.openContracts.size === 0 && this.executionPhase === 'OPEN_CONTRACT') {
        this.executionPhase = this.pendingBuy
          ? this.pendingRecovery
            ? 'RECOVERING_PURCHASE'
            : 'PURCHASING'
          : 'IDLE';
      }
      this.emitSnapshot();
      return;
    }
    this.settledContractIds.add(cid);

    const realizedProfit = Number(
      (
        typeof poc.profit === 'number'
          ? Number(poc.profit)
          : (sellPrice ?? 0) - buyPrice
      ).toFixed(2)
    );
    const realizedPayout = Number(
      (sellPrice !== undefined ? sellPrice : Math.max(0, buyPrice + realizedProfit)).toFixed(2)
    );
    const won = realizedProfit > 0 || status === 'won';
    const strategyTemplate = getDerivStrategyTemplate(
      meta?.strategyId ?? this.activeConfig.strategyId
    );

    const tradeEntry: DerivTradeEntry = {
      id: `deriv-${cid}`,
      contractId: String(cid),
      transactionId: poc.transaction_ids?.sell
        ? String(poc.transaction_ids.sell)
        : poc.transaction_ids?.buy
        ? String(poc.transaction_ids.buy)
        : undefined,
      timestamp:
        typeof poc.sell_time === 'number'
          ? poc.sell_time * 1000
          : typeof poc.exit_tick_time === 'number'
          ? poc.exit_tick_time * 1000
          : Date.now(),
      purchaseTime: typeof poc.date_start === 'number' ? poc.date_start : undefined,
      sellTime: typeof poc.sell_time === 'number' ? poc.sell_time : undefined,
      symbol: updatedContract.symbol,
      tradeType: updatedContract.tradeType,
      strategyId: meta?.strategyId,
      strategyName: meta?.strategyName ?? strategyTemplate.name,
      contractLabel: updatedContract.contractType,
      contractType: updatedContract.contractType,
      accountMode: updatedContract.accountMode,
      stake: buyPrice,
      payout: realizedPayout,
      profit: realizedProfit,
      outcome: won ? 'WIN' : 'LOSS',
      entrySpot: updatedContract.entrySpot,
      exitSpot: updatedContract.exitSpot ?? updatedContract.currentSpot,
      growthRate: updatedContract.growthRate,
      takeProfit: updatedContract.takeProfit,
      shortcode: updatedContract.shortcode,
      longcode: updatedContract.longcode,
      source: 'BOT_SETTLEMENT',
    };

    this.trades = [
      tradeEntry,
      ...this.trades.filter((t) => t.contractId !== String(cid)),
    ].slice(0, 100);

    if (meta) {
      const nextSession = advanceDerivSessionState(
        this.sessionState,
        this.activeConfig,
        realizedProfit
      );
      this.sessionState = nextSession;
      this.appendLog(
        `Settled #${cid} (${updatedContract.contractType} ${updatedContract.symbol}): ${tradeEntry.outcome} ${
          realizedProfit >= 0 ? '+' : ''
        }$${realizedProfit.toFixed(2)} ${updatedContract.currency} · Next stake $${nextSession.currentStake.toFixed(2)}`,
        'TRADE'
      );

      if (nextSession.stoppedReason === 'PROFIT_THRESHOLD') {
        this.running = false;
        this.executionPhase = this.openContracts.size > 0 ? 'OPEN_CONTRACT' : 'IDLE';
        this.appendLog(
          `Profit threshold reached (+$${nextSession.sessionProfit.toFixed(2)}). Bot stopped.`,
          'WARN'
        );
      } else if (nextSession.stoppedReason === 'LOSS_THRESHOLD') {
        this.running = false;
        this.executionPhase = this.openContracts.size > 0 ? 'OPEN_CONTRACT' : 'IDLE';
        this.appendLog(
          `Loss threshold reached ($${nextSession.sessionProfit.toFixed(2)}). Bot stopped.`,
          'WARN'
        );
      } else if (this.openContracts.size > 0) {
        this.executionPhase = 'OPEN_CONTRACT';
      } else if (this.running) {
        this.executionPhase = 'IDLE';
        this.scheduleNextCycle(1200);
      } else {
        this.executionPhase = 'IDLE';
      }
    } else {
      this.appendLog(
        `Recovered contract #${cid} settled (${realizedProfit >= 0 ? '+' : ''}$${realizedProfit.toFixed(
          2
        )} ${updatedContract.currency})`,
        'TRADE'
      );
      if (this.openContracts.size > 0) {
        this.executionPhase = 'OPEN_CONTRACT';
      } else {
        this.executionPhase = 'IDLE';
        if (this.running) {
          this.scheduleNextCycle(1200);
        }
      }
    }

    if (this.ws && this.ws.readyState === 1 && this.account.authorized) {
      void this.sendRpc<{
        balance?: { balance?: number; currency?: string; loginid?: string };
      }>({ balance: 1 }, 'balance_refresh', 5000)
        .then((res) => {
          if (res.balance && typeof res.balance.balance === 'number') {
            this.account.balance = Number(res.balance.balance);
            this.account.currency = String(res.balance.currency || this.account.currency);
            this.account.lastBalanceUpdate = Date.now();
            this.emitSnapshot();
          }
        })
        .catch(() => undefined);
    }

    this.saveRuntimeState();
    this.emitSnapshot();
  }

  public async syncTradeHistory(limit = 25): Promise<DerivTradeEntry[]> {
    if (!this.account.authorized) return [];
    const res = await this.sendRpc<{
      profit_table?: {
        transactions?: Array<{
          contract_id?: number;
          transaction_id?: number;
          buy_price?: number;
          sell_price?: number;
          payout?: number;
          purchase_time?: number;
          sell_time?: number;
          longcode?: string;
          shortcode?: string;
          underlying_symbol?: string;
        }>;
      };
    }>({ profit_table: 1, description: 1, limit, sort: 'DESC' }, 'profit_table');

    const rows = Array.isArray(res.profit_table?.transactions)
      ? res.profit_table.transactions
      : [];

    const statementBalances = new Map<string, number>();
    try {
      const stmt = await this.sendRpc<{
        statement?: {
          transactions?: Array<{
            contract_id?: number;
            action_type?: string;
            balance_after?: number;
          }>;
        };
      }>({ statement: 1, description: 1, limit }, 'statement');
      for (const s of stmt.statement?.transactions ?? []) {
        if (s.contract_id && s.action_type === 'sell' && typeof s.balance_after === 'number') {
          statementBalances.set(String(s.contract_id), Number(s.balance_after));
        }
      }
    } catch {
      // Statement is supplemental
    }

    const existingMap = new Map<string, DerivTradeEntry>();
    for (const existing of this.trades) {
      existingMap.set(existing.contractId, existing);
    }

    const merged: DerivTradeEntry[] = [];
    const seenIds = new Set<string>();

    for (const row of rows) {
      const cid = String(row.contract_id ?? row.transaction_id ?? '');
      if (!cid || seenIds.has(cid)) continue;
      seenIds.add(cid);

      const buyPrice = Number(row.buy_price ?? 0);
      const sellPrice = Number(row.sell_price ?? 0);
      const profit = Number((sellPrice - buyPrice).toFixed(2));
      const existing = existingMap.get(cid);
      const shortcode = String(row.shortcode || existing?.shortcode || '');
      const contractType = existing?.contractType || shortcode.split('_')[0] || 'DERIV';
      const symbol =
        String(row.underlying_symbol || existing?.symbol || shortcode.split('_')[1] || '');
      const tradeType: DerivTradeType =
        existing?.tradeType ?? (contractType === 'ACCU' ? 'ACCUMULATORS' : 'OPTIONS');

      merged.push({
        id: `deriv-${cid}`,
        contractId: cid,
        transactionId: row.transaction_id ? String(row.transaction_id) : existing?.transactionId,
        timestamp: row.sell_time ? row.sell_time * 1000 : existing?.timestamp ?? Date.now(),
        purchaseTime: row.purchase_time ? Number(row.purchase_time) : existing?.purchaseTime,
        sellTime: row.sell_time ? Number(row.sell_time) : existing?.sellTime,
        symbol,
        tradeType,
        strategyId: existing?.strategyId,
        strategyName: existing?.strategyName || 'Deriv Account History',
        contractLabel: existing?.contractLabel || contractType,
        contractType,
        accountMode: existing?.accountMode ?? this.account.accountMode,
        stake: buyPrice,
        payout: sellPrice,
        profit,
        outcome: profit > 0 ? 'WIN' : 'LOSS',
        entrySpot: existing?.entrySpot,
        exitSpot: existing?.exitSpot,
        growthRate: existing?.growthRate,
        takeProfit: existing?.takeProfit,
        balanceAfter: statementBalances.get(cid) ?? existing?.balanceAfter,
        shortcode,
        longcode: String(row.longcode || existing?.longcode || ''),
        source: existing?.source ?? 'DERIV_PROFIT_TABLE',
      });
    }

    for (const existing of this.trades) {
      if (!seenIds.has(existing.contractId)) {
        merged.push(existing);
      }
    }

    merged.sort((a, b) => b.timestamp - a.timestamp);
    this.trades = merged.slice(0, 100);
    this.emitSnapshot();
    return this.trades;
  }

  public async syncAll(): Promise<DerivEngineSnapshot> {
    if (!this.account.authorized) {
      throw new Error('Connect a Deriv Demo or Real account first.');
    }
    const bal = await this.sendRpc<{
      balance?: { balance?: number; currency?: string; loginid?: string };
    }>({ balance: 1 }, 'balance_sync');
    if (bal.balance && typeof bal.balance.balance === 'number') {
      this.account.balance = Number(bal.balance.balance);
      this.account.currency = String(bal.balance.currency || this.account.currency);
      this.account.lastBalanceUpdate = Date.now();
    }
    await this.syncPortfolio();
    await this.syncTradeHistory();
    if (this.pendingBuy || this.pendingRecovery) {
      await this.reconcileUncertainPurchase();
    }
    this.clearErrorState();
    this.appendLog(
      `Synced Deriv account ${this.account.loginid}: Balance ${this.account.currency} ${
        this.account.balance !== null ? this.account.balance.toFixed(2) : '—'
      }, ${this.openContracts.size} open contract(s), ${this.trades.length} history record(s)`,
      'INFO'
    );
    return this.getSnapshot();
  }

  public async fetchVolatilityAssets(appId?: string): Promise<{
    assets: DerivVolatilityAsset[];
    discoveredFromApi: boolean;
    error?: string;
  }> {
    try {
      const targetAppId = appId || this.activeConfig.appId || '1089';
      let res: { active_symbols?: any[] };
      if (this.ws && this.ws.readyState === 1) {
        res = await this.sendRpc({ active_symbols: 'brief', product_type: 'basic' }, 'active_symbols');
      } else {
        res = await this.sendEphemeralRpc(
          { active_symbols: 'brief', product_type: 'basic' },
          targetAppId
        );
      }
      const normalized = normalizeVolatilityAssets(res.active_symbols ?? [], true);
      if (normalized.length > 0) {
        this.cachedAssets = normalized;
        this.assetsFromApi = true;
        return { assets: normalized, discoveredFromApi: true };
      }
      return {
        assets: this.cachedAssets,
        discoveredFromApi: this.assetsFromApi,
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

  public async verifyContractAvailability(params: {
    symbol: string;
    tradeType: DerivTradeType;
    growthRate?: DerivGrowthRate;
    appId?: string;
  }): Promise<DerivContractCheckResult> {
    const key = `${params.symbol}:${params.tradeType}:${params.growthRate ?? ''}`;
    try {
      const currency = this.account.currency || 'USD';
      const targetAppId = params.appId || this.activeConfig.appId || '1089';
      const payload = {
        contracts_for: params.symbol,
        currency,
        product_type: 'basic',
      };
      const res =
        this.ws && this.ws.readyState === 1
          ? await this.sendRpc<{ contracts_for?: any }>(payload, 'contracts_for')
          : await this.sendEphemeralRpc<{ contracts_for?: any }>(payload, targetAppId);

      const evaluated = evaluateContractsForResponse({
        symbol: params.symbol,
        tradeType: params.tradeType,
        growthRate: params.growthRate,
        contractsFor: res.contracts_for,
      });
      this.contractCheckCache.set(key, evaluated);
      return evaluated;
    } catch (err) {
      return {
        symbol: params.symbol,
        tradeType: params.tradeType,
        verified: false,
        available: false,
        checking: false,
        source: 'UNVERIFIED',
        supportedGrowthRates: [],
        supportedOptionTypes: [],
        message:
          err instanceof Error
            ? `Contract verification failed: ${err.message}`
            : 'Unable to verify contracts on Deriv API',
        checkedAt: Date.now(),
      };
    }
  }

  private async sendEphemeralRpc<T = any>(
    payload: Record<string, unknown>,
    appId: string
  ): Promise<T> {
    const candidates = getDerivWebSocketCandidates(appId, this.account.accountMode);
    let lastErr: Error = new Error('[WebSocket Connectivity] Deriv public API connection failed');
    for (const url of candidates) {
      try {
        return await this.sendSingleEphemeralRpc<T>(payload, url);
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      }
    }
    throw lastErr;
  }

  private sendSingleEphemeralRpc<T = any>(
    payload: Record<string, unknown>,
    url: string
  ): Promise<T> {
    const reqId = this.nextReqId++;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      let ws: DerivEngineSocket;
      try {
        ws = this.socketFactory(url);
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('[WebSocket Connectivity] Deriv public API request timed out'));
      }, 8000);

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
        ws.send(JSON.stringify({ ...payload, req_id: reqId }));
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
          reject(err instanceof Error ? err : new Error('Invalid Deriv response'));
        }
      };
      const onError = (ev: any) => {
        if (settled) return;
        settled = true;
        cleanup();
        const detail = this.extractSocketErrorDetail(
          ev,
          '[WebSocket Connectivity] Deriv public API connection error'
        );
        reject(new Error(detail));
      };
      const onClose = (ev: any) => {
        if (settled) return;
        settled = true;
        cleanup();
        const detail = this.extractSocketErrorDetail(
          ev,
          '[WebSocket Connectivity] Deriv public API connection closed before response'
        );
        reject(new Error(detail));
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

  public async requestProposal(
    configInput?: DerivBotConfig,
    stakeOverride?: number
  ): Promise<DerivProposalQuote> {
    if (!this.account.authorized || !this.ws || this.ws.readyState !== 1) {
      const msg = 'Connect and authorize your Deriv Demo account before requesting a proposal.';
      this.setErrorState(msg);
      this.emitSnapshot();
      throw new Error(msg);
    }

    try {
      const cfg = { ...(configInput ?? this.activeConfig), apiToken: '' };
      const validation = validateDerivBotConfig(cfg);
      if (!validation.valid) {
        const firstErr = Object.values(validation.errors)[0] || 'Invalid bot configuration';
        throw new Error(firstErr);
      }

      const cacheKey = `${cfg.symbol}:${cfg.tradeType}:${
        cfg.tradeType === 'ACCUMULATORS' ? cfg.growthRate : ''
      }`;
      let check = this.contractCheckCache.get(cacheKey);
      if (!check || !check.verified || Date.now() - check.checkedAt > 60_000) {
        check = await this.verifyContractAvailability({
          symbol: cfg.symbol,
          tradeType: cfg.tradeType,
          growthRate: cfg.tradeType === 'ACCUMULATORS' ? cfg.growthRate : undefined,
          appId: cfg.appId,
        });
      }
      if (!check.verified || !check.available) {
        throw new Error(check.message || `${cfg.tradeType} is not available for ${cfg.symbol}.`);
      }

      await this.ensureTickSubscription(cfg.symbol).catch(() => undefined);

      const matchesActiveSession =
        this.running ||
        this.openContracts.size > 0 ||
        (this.sessionState.totalTrades > 0 &&
          this.sessionState.strategyId === cfg.strategyId &&
          this.sessionState.tradeType === cfg.tradeType &&
          Math.abs(this.sessionState.initialStake - cfg.initialStake) < 0.001);
      const stake =
        stakeOverride ??
        (matchesActiveSession ? this.sessionState.currentStake : cfg.initialStake);
      const built = buildDerivProposalRequest({
        config: cfg,
        stake,
        currency: this.account.currency || 'USD',
        recentTicks: this.recentTicks.filter((t) => t.symbol === cfg.symbol),
        tradeCount: this.sessionState.totalTrades,
        supportedOptionTypes: check.supportedOptionTypes,
        supportedGrowthRates: check.supportedGrowthRates,
      });

      if (!built.supported || !built.payload || !built.contractType) {
        throw new Error(built.reason || 'Selected strategy/contract is unsupported on this asset.');
      }

      const res = await this.sendRpc<{
        proposal?: {
          id?: string;
          ask_price?: number;
          payout?: number;
          spot?: number;
          spot_time?: number;
          longcode?: string;
          date_expiry?: number;
          contract_details?: {
            maximum_payout?: number;
            maximum_ticks?: number;
            tick_size_percentage?: string;
          };
        };
      }>(built.payload, 'proposal');

      const prop = res.proposal;
      if (!prop || !prop.id || typeof prop.ask_price !== 'number') {
        throw new Error('Deriv API proposal did not return a valid proposal ID or ask_price.');
      }

      const quote: DerivProposalQuote = {
        id: String(prop.id),
        symbol: cfg.symbol,
        tradeType: cfg.tradeType,
        contractType: built.contractType,
        askPrice: Number(prop.ask_price),
        payout: Number(prop.payout ?? prop.contract_details?.maximum_payout ?? 0),
        spot: Number(prop.spot ?? 0),
        spotTime: Number(prop.spot_time ?? Math.floor(Date.now() / 1000)),
        longcode: String(prop.longcode || ''),
        stake,
        currency: this.account.currency || 'USD',
        growthRate: cfg.tradeType === 'ACCUMULATORS' ? cfg.growthRate : undefined,
        takeProfit: cfg.tradeType === 'ACCUMULATORS' ? cfg.takeProfit : undefined,
        duration: cfg.tradeType === 'OPTIONS' ? cfg.duration : undefined,
        durationUnit: cfg.tradeType === 'OPTIONS' ? cfg.durationUnit : undefined,
        barrier: typeof built.payload.barrier === 'string' ? built.payload.barrier : undefined,
        dateExpiry: typeof prop.date_expiry === 'number' ? prop.date_expiry : undefined,
        maximumPayout:
          typeof prop.contract_details?.maximum_payout === 'number'
            ? Number(prop.contract_details.maximum_payout)
            : undefined,
        maximumTicks:
          typeof prop.contract_details?.maximum_ticks === 'number'
            ? Number(prop.contract_details.maximum_ticks)
            : undefined,
        tickSizePercentage: prop.contract_details?.tick_size_percentage,
        fetchedAt: Date.now(),
      };

      this.activeProposal = quote;
      this.clearErrorState();
      this.emitSnapshot();
      return quote;
    } catch (err) {
      const rawMsg = this.sanitizeMessage(err instanceof Error ? err.message : String(err));
      const msg = rawMsg.startsWith('Proposal rejected:')
        ? rawMsg
        : `Proposal rejected: ${rawMsg}`;
      this.setErrorState(msg);
      this.appendLog(msg, 'ERROR');
      throw new Error(msg);
    }
  }

  public async startBot(configInput: DerivBotConfig): Promise<DerivEngineSnapshot> {
    const cfg: DerivBotConfig = { ...configInput, apiToken: '' };
    const validation = validateDerivBotConfig(cfg);
    if (!validation.valid) {
      const firstErr = Object.values(validation.errors)[0] || 'Invalid Deriv strategy configuration';
      throw new Error(firstErr);
    }

    if (!this.account.authorized || !this.account.connected) {
      throw new Error(
        `Connect and authorize your Deriv ${cfg.accountMode} account before starting the bot.`
      );
    }

    if (this.account.accountMode !== cfg.accountMode) {
      throw new Error(
        `Connected session is ${this.account.accountMode} (${this.account.loginid}), but config is set to ${cfg.accountMode}. Reconnect in ${cfg.accountMode} mode first.`
      );
    }

    if (cfg.accountMode === 'REAL') {
      if (!cfg.realConfirmed) {
        throw new Error('Explicit user confirmation is required before running in REAL mode.');
      }
      if (this.account.isVirtual) {
        throw new Error('Safety block: connected token is Virtual, refusing REAL execution.');
      }
    }

    if (
      this.pendingRecovery ||
      this.pendingBuy ||
      this.executionPhase === 'RECOVERING_PURCHASE' ||
      this.executionPhase === 'PURCHASING'
    ) {
      throw new Error(
        'Cannot start new purchases while an in-flight or earlier interrupted purchase is still being reconciled.'
      );
    }

    if (this.running) {
      return this.getSnapshot();
    }

    const check = await this.verifyContractAvailability({
      symbol: cfg.symbol,
      tradeType: cfg.tradeType,
      growthRate: cfg.tradeType === 'ACCUMULATORS' ? cfg.growthRate : undefined,
      appId: cfg.appId,
    });
    if (!check.verified || !check.available) {
      throw new Error(check.message || `${cfg.tradeType} is unsupported on ${cfg.symbol}`);
    }

    const probe = buildDerivProposalRequest({
      config: cfg,
      stake: cfg.initialStake,
      currency: this.account.currency,
      recentTicks: this.recentTicks,
      tradeCount: this.sessionState.totalTrades,
      supportedOptionTypes: check.supportedOptionTypes,
      supportedGrowthRates: check.supportedGrowthRates,
    });
    if (!probe.supported) {
      throw new Error(probe.reason || 'Selected strategy cannot be mapped to a supported Deriv contract.');
    }

    this.activeConfig = cfg;
    const shouldReset =
      this.sessionState.stoppedReason !== null ||
      this.sessionState.strategyId !== cfg.strategyId ||
      this.sessionState.tradeType !== cfg.tradeType ||
      this.sessionState.initialStake !== cfg.initialStake;

    if (shouldReset) {
      this.sessionState = initDerivSessionState(cfg);
      this.saveRuntimeState();
    }

    if (this.account.balance !== null && this.account.balance < this.sessionState.currentStake) {
      throw new Error(
        `Insufficient Deriv balance ($${this.account.balance.toFixed(
          2
        )}) for stake $${this.sessionState.currentStake.toFixed(2)}.`
      );
    }

    this.clearErrorState();
    this.running = true;
    const template = getDerivStrategyTemplate(cfg.strategyId);
    this.appendLog(
      `Started Deriv ${cfg.accountMode} Bot (${this.account.loginid}) · ${cfg.tradeType} · ${template.name} on ${cfg.symbol} ($${this.sessionState.currentStake.toFixed(
        2
      )} stake)`,
      'INFO'
    );

    if (this.openContracts.size > 0) {
      this.executionPhase = 'OPEN_CONTRACT';
      this.appendLog(
        `Existing open Deriv contract(s) active (${Array.from(this.openContracts.keys()).join(
          ', '
        )}); awaiting settlement before placing new purchase.`,
        'INFO'
      );
    } else {
      this.executionPhase = 'IDLE';
      this.scheduleNextCycle(50);
    }

    this.emitSnapshot();
    return this.getSnapshot();
  }

  public stopBot(reason = 'Stopped by user'): DerivEngineSnapshot {
    if (this.nextCycleTimer) {
      clearTimeout(this.nextCycleTimer);
      this.nextCycleTimer = null;
    }
    this.running = false;
    if (this.openContracts.size > 0) {
      this.executionPhase = 'OPEN_CONTRACT';
      this.appendLog(
        `Deriv Bot stopped (${reason}). No new contracts will be placed; monitoring ${this.openContracts.size} open contract(s) until settlement.`,
        'WARN'
      );
    } else if (this.executionPhase === 'PURCHASING' || (this.pendingBuy && !this.pendingRecovery)) {
      this.executionPhase = 'PURCHASING';
      this.appendLog(
        `Deriv Bot stopped (${reason}). No new contracts will be placed; awaiting confirmation of in-flight purchase.`,
        'WARN'
      );
    } else if (this.executionPhase !== 'RECOVERING_PURCHASE') {
      this.executionPhase = 'IDLE';
      this.appendLog(`Deriv Bot stopped: ${reason}`, 'WARN');
    }
    this.emitSnapshot();
    return this.getSnapshot();
  }

  public resetSession(): DerivEngineSnapshot {
    if (this.running || this.openContracts.size > 0) {
      throw new Error('Stop the bot and wait for open contracts to settle before resetting session stats.');
    }
    this.sessionState = initDerivSessionState(this.activeConfig);
    this.clearErrorState();
    this.saveRuntimeState();
    this.appendLog('Deriv session progression reset to initial stake', 'INFO');
    this.emitSnapshot();
    return this.getSnapshot();
  }

  private scheduleNextCycle(delayMs: number): void {
    if (this.nextCycleTimer) {
      clearTimeout(this.nextCycleTimer);
    }
    this.nextCycleTimer = setTimeout(() => {
      this.nextCycleTimer = null;
      void this.executeNextContractCycle();
    }, delayMs);
  }

  public async executeNextContractCycle(): Promise<void> {
    if (!this.running || this.destroyed) return;
    if (this.executionPhase !== 'IDLE') return;
    if (this.openContracts.size > 0 || this.pendingBuy || this.pendingRecovery) return;
    if (!this.account.authorized || !this.ws || this.ws.readyState !== 1) {
      return;
    }

    const cfg = this.activeConfig;
    const threshold = evaluateSessionThresholds(this.sessionState.sessionProfit, cfg);
    if (threshold) {
      this.running = false;
      this.appendLog(`Session threshold already met (${threshold}). Stopping bot.`, 'WARN');
      this.emitSnapshot();
      return;
    }

    const stake = this.sessionState.currentStake;
    if (this.account.balance !== null && stake > this.account.balance) {
      this.running = false;
      this.setErrorState(
        `Insufficient balance ($${this.account.balance.toFixed(2)}) for next stake $${stake.toFixed(2)}`
      );
      this.appendLog(`Execution halted: ${this.lastError}`, 'ERROR');
      this.emitSnapshot();
      return;
    }

    this.executionPhase = 'REQUESTING_PROPOSAL';
    this.emitSnapshot();

    let quote: DerivProposalQuote;
    try {
      quote = await this.requestProposal(cfg, stake);
    } catch (err) {
      const msg = this.sanitizeMessage(err instanceof Error ? err.message : String(err));
      this.executionPhase = 'IDLE';
      this.running = false;
      this.setErrorState(msg);
      this.emitSnapshot();
      return;
    }

    if (!this.running) {
      this.executionPhase = 'IDLE';
      this.emitSnapshot();
      return;
    }

    if (this.account.balance !== null && quote.askPrice > this.account.balance) {
      this.executionPhase = 'IDLE';
      this.running = false;
      this.setErrorState(
        `Purchase blocked: insufficient balance ($${this.account.balance.toFixed(
          2
        )}) for quoted ask price $${quote.askPrice.toFixed(2)}.`
      );
      this.appendLog(this.lastError || 'Purchase blocked: insufficient balance', 'ERROR');
      this.emitSnapshot();
      return;
    }

    const latestTxId = this.trades.reduce((maxId, t) => {
      const n = Number(t.transactionId || 0);
      return Number.isFinite(n) && n > maxId ? n : maxId;
    }, 0);

    const template = getDerivStrategyTemplate(cfg.strategyId);
    this.pendingBuy = {
      symbol: cfg.symbol,
      tradeType: cfg.tradeType,
      contractType: quote.contractType,
      stake: quote.stake,
      askPrice: quote.askPrice,
      proposedAtEpoch: Math.floor(Date.now() / 1000),
      lastKnownTxId: latestTxId,
      strategyId: cfg.strategyId,
      strategyName: template.name,
      growthRate: cfg.tradeType === 'ACCUMULATORS' ? cfg.growthRate : undefined,
      takeProfit: cfg.tradeType === 'ACCUMULATORS' ? cfg.takeProfit : undefined,
    };
    this.executionPhase = 'PURCHASING';
    this.saveRuntimeState();
    this.emitSnapshot();

    try {
      const buyRes = await this.sendRpc<{
        buy?: {
          contract_id: number;
          transaction_id?: number;
          buy_price?: number;
          balance_after?: number;
          payout?: number;
          purchase_time?: number;
          start_time?: number;
          longcode?: string;
          shortcode?: string;
        };
      }>({ buy: quote.id, price: quote.askPrice }, 'buy', 12000);

      const buy = buyRes.buy;
      if (!buy || !Number.isFinite(Number(buy.contract_id))) {
        throw new Error('Deriv buy response missing contract_id');
      }

      const contractId = Number(buy.contract_id);
      const pendingMeta = this.pendingBuy;
      this.pendingBuy = null;
      this.pendingRecovery = false;

      if (pendingMeta) {
        this.trackedMeta.set(contractId, {
          strategyId: pendingMeta.strategyId,
          strategyName: pendingMeta.strategyName,
          tradeType: pendingMeta.tradeType,
          accountMode: this.account.accountMode,
          growthRate: pendingMeta.growthRate,
          takeProfit: pendingMeta.takeProfit,
        });
      }

      if (typeof buy.balance_after === 'number') {
        this.account.balance = Number(buy.balance_after);
        this.account.lastBalanceUpdate = Date.now();
      }

      const openContract: DerivOpenContract = {
        contractId,
        transactionId: buy.transaction_id ? Number(buy.transaction_id) : undefined,
        symbol: cfg.symbol,
        tradeType: cfg.tradeType,
        contractType: quote.contractType,
        shortcode: String(buy.shortcode || ''),
        longcode: String(buy.longcode || quote.longcode || ''),
        accountMode: this.account.accountMode,
        currency: this.account.currency,
        buyPrice: Number(buy.buy_price ?? quote.askPrice),
        payout: typeof buy.payout === 'number' ? Number(buy.payout) : quote.payout,
        profit: 0,
        status: 'open',
        isSold: false,
        isSettled: false,
        isValidToSell: false,
        isExpired: false,
        entrySpot: quote.spot || undefined,
        dateStart: buy.start_time ?? buy.purchase_time,
        dateExpiry: quote.dateExpiry,
        takeProfit: quote.takeProfit,
        growthRate: quote.growthRate,
        updatedAt: Date.now(),
      };
      this.openContracts.set(contractId, openContract);
      this.executionPhase = 'OPEN_CONTRACT';
      this.clearErrorState();
      this.saveRuntimeState();

      this.appendLog(
        `Purchased Deriv ${quote.contractType} #${contractId} on ${cfg.symbol} · Stake $${openContract.buyPrice.toFixed(
          2
        )} ${this.account.currency} (Tx #${openContract.transactionId ?? '—'})`,
        'TRADE'
      );

      await this.subscribeOpenContract(contractId).catch((err) => {
        this.appendLog(
          `Open contract subscription warning for #${contractId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
          'WARN'
        );
      });
    } catch (err) {
      const errObj = err as Error & { code?: string };
      const msg = this.sanitizeMessage(errObj.message || String(err));
      const isUncertain =
        msg.includes('timed out') ||
        msg.includes('closed') ||
        msg.includes('not connected') ||
        msg.includes('transport');

      if (isUncertain) {
        this.executionPhase = 'RECOVERING_PURCHASE';
        this.pendingRecovery = true;
        this.running = false;
        this.setErrorState(`Uncertain buy outcome (${msg}); verifying with Deriv before resuming.`);
        this.saveRuntimeState();
        this.appendLog(this.lastError || msg, 'WARN');
        if (this.ws && this.ws.readyState === 1 && this.account.authorized) {
          await this.reconcileUncertainPurchase().catch(() => undefined);
        }
      } else {
        this.pendingBuy = null;
        this.pendingRecovery = false;
        this.executionPhase = 'IDLE';
        this.running = false;
        this.setErrorState(`Contract purchase unsuccessful: ${msg}`);
        this.saveRuntimeState();
        this.appendLog(this.lastError || msg, 'ERROR');
      }
      this.emitSnapshot();
    }
  }

  public async reconcileUncertainPurchase(): Promise<void> {
    if (!this.pendingBuy) {
      this.pendingRecovery = false;
      if (this.executionPhase === 'RECOVERING_PURCHASE') {
        this.executionPhase = this.openContracts.size > 0 ? 'OPEN_CONTRACT' : 'IDLE';
      }
      this.saveRuntimeState();
      this.emitSnapshot();
      return;
    }
    if (!this.account.authorized || !this.ws || this.ws.readyState !== 1) return;

    const pending = this.pendingBuy;
    await this.syncPortfolio();
    await this.syncTradeHistory(15);

    let matchedOpen: DerivOpenContract | undefined;
    for (const c of this.openContracts.values()) {
      const timeOk = !c.dateStart || c.dateStart >= pending.proposedAtEpoch - 15;
      if (c.symbol === pending.symbol && Math.abs(c.buyPrice - pending.askPrice) < 0.02 && timeOk) {
        matchedOpen = c;
        break;
      }
    }

    if (matchedOpen) {
      this.trackedMeta.set(matchedOpen.contractId, {
        strategyId: pending.strategyId,
        strategyName: pending.strategyName,
        tradeType: pending.tradeType,
        accountMode: this.account.accountMode,
        growthRate: pending.growthRate,
        takeProfit: pending.takeProfit,
      });
      this.pendingBuy = null;
      this.pendingRecovery = false;
      this.executionPhase = 'OPEN_CONTRACT';
      this.saveRuntimeState();
      this.appendLog(
        `Recovered confirmed open Deriv contract #${matchedOpen.contractId} after interrupted purchase response.`,
        'INFO'
      );
      this.emitSnapshot();
      return;
    }

    const matchedHistory = this.trades.find((t) => {
      const cidNum = Number(t.contractId);
      const txNum = Number(t.transactionId || 0);
      const notCounted = Number.isFinite(cidNum) && !this.settledContractIds.has(cidNum);
      const timeOk = (t.purchaseTime ?? Math.floor(t.timestamp / 1000)) >= pending.proposedAtEpoch - 15;
      return (
        notCounted &&
        t.symbol === pending.symbol &&
        Math.abs(t.stake - pending.askPrice) < 0.02 &&
        (timeOk || txNum > pending.lastKnownTxId)
      );
    });

    if (matchedHistory) {
      const cidNum = Number(matchedHistory.contractId);
      if (Number.isFinite(cidNum)) {
        this.settledContractIds.add(cidNum);
      }
      this.sessionState = advanceDerivSessionState(
        this.sessionState,
        this.activeConfig,
        matchedHistory.profit
      );
      this.pendingBuy = null;
      this.pendingRecovery = false;
      this.executionPhase = 'IDLE';
      this.saveRuntimeState();
      this.appendLog(
        `Reconciled already-settled Deriv contract #${matchedHistory.contractId} (${
          matchedHistory.profit >= 0 ? '+' : ''
        }$${matchedHistory.profit.toFixed(2)}).`,
        'TRADE'
      );
      this.emitSnapshot();
      return;
    }

    this.pendingBuy = null;
    this.pendingRecovery = false;
    this.executionPhase = 'IDLE';
    this.saveRuntimeState();
    this.appendLog(
      'Reconciliation verified that the interrupted buy did not execute on Deriv. No duplicate order was placed.',
      'INFO'
    );
    this.emitSnapshot();
  }

  public async sellContract(contractId: number): Promise<{
    sold: boolean;
    contractId: number;
    soldFor?: number;
    message: string;
  }> {
    if (!this.account.authorized || !this.ws || this.ws.readyState !== 1) {
      const msg = 'Connect your Deriv account before selling a contract.';
      this.setErrorState(msg);
      this.emitSnapshot();
      throw new Error(msg);
    }

    try {
      await this.fetchSingleOpenContract(contractId).catch(() => undefined);
      const current = this.openContracts.get(contractId);
      if (!current) {
        throw new Error(`Contract #${contractId} is not currently open.`);
      }
      if (!current.isValidToSell) {
        const reason =
          current.validationError ||
          'Early resale is not permitted for this contract type/duration on Deriv; it will settle automatically at expiry/knockout.';
        this.appendLog(`Sell blocked for #${contractId}: ${reason}`, 'WARN');
        throw new Error(reason);
      }

      const res = await this.sendRpc<{
        sell?: {
          contract_id?: number;
          sold_for?: number;
          transaction_id?: number;
          balance_after?: number;
        };
      }>({ sell: contractId, price: 0 }, `sell:${contractId}`);

      const sold = res.sell;
      if (!sold) {
        throw new Error('Deriv sell response missing settlement confirmation.');
      }

      if (typeof sold.balance_after === 'number') {
        this.account.balance = Number(sold.balance_after);
        this.account.lastBalanceUpdate = Date.now();
      }

      this.clearErrorState();
      this.appendLog(
        `Submitted sell for contract #${contractId} (sold for $${Number(sold.sold_for ?? 0).toFixed(2)} ${
          this.account.currency
        })`,
        'TRADE'
      );

      await this.fetchSingleOpenContract(contractId).catch(() => undefined);
      return {
        sold: true,
        contractId,
        soldFor: typeof sold.sold_for === 'number' ? Number(sold.sold_for) : undefined,
        message: `Contract #${contractId} sold at $${Number(sold.sold_for ?? 0).toFixed(2)}.`,
      };
    } catch (err) {
      const msg = this.sanitizeMessage(err instanceof Error ? err.message : String(err));
      this.setErrorState(`Unable to sell #${contractId}: ${msg}`);
      this.emitSnapshot();
      throw new Error(msg);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.connectionGeneration += 1;
    this.manualDisconnect = true;
    this.clearTimers();
    this.closeSocketOnly();
    this.rejectAllPendingRpc('Engine destroyed');
    this.listeners.clear();
  }
}
