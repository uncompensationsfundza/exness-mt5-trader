import {
  AccountInfo,
  AccountMarginMode,
  BridgeStatus,
  Candle,
  ClosedTrade,
  MarketSymbol,
  MT5TerminalInfo,
  MT5TerminalsResponse,
  OpenTrade,
  OrderSide,
  SymbolAvailabilityStatus,
  Timeframe,
} from '../types/trading';
import { resolveSymbolPipSize } from './riskProtection';
import { getApiUrl } from './apiConfig';

export interface BridgeOrderRequest {
  symbol: string;
  side: OrderSide;
  lots: number;
  slPips: number;
  tpPips: number;
  expectedMode: 'DEMO' | 'REAL';
  confirmReal: boolean;
  source: 'AUTO' | 'MANUAL';
  comment?: string;
  clientOrderId: string;
  originalTicket?: number;
  oppositeOfSide?: OrderSide;
}

export interface BridgeOrderResponse {
  status: string;
  verified: boolean;
  retcode: number;
  comment: string;
  position_comment?: string;
  order_ticket: number;
  deal_ticket: number;
  position_ticket: number;
  symbol: string;
  side: OrderSide;
  order_type?: number;
  position_type?: number;
  requested_lots?: number;
  lots: number;
  partial_fill?: boolean;
  entry_price: number;
  sl: number;
  tp: number;
  open_time?: number;
  server_time?: number;
  account_mode: 'DEMO' | 'REAL' | 'CONTEST' | 'UNKNOWN';
  margin_mode?: AccountMarginMode;
}

export class MT5BridgeClient {
  private readonly baseUrl = '/api/bridge';

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    };

    const res = await fetch(getApiUrl(`${this.baseUrl}${path}`), {
      ...init,
      cache: 'no-store',
      headers,
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = typeof json?.error === 'string' ? json.error : `Bridge HTTP ${res.status}`;
      throw new Error(msg);
    }
    return json as T;
  }

  async checkHealth(): Promise<{ ok: boolean; mt5_connected: boolean; account_mode: string }> {
    return this.request('/health');
  }

  async getStatus(): Promise<BridgeStatus> {
    const raw = await this.request<Record<string, unknown>>('/api/mt5/status');
    return {
      bridgeRunning: Boolean(raw.bridge_running),
      mt5Installed: Boolean(raw.mt5_installed),
      mt5Connected: Boolean(raw.mt5_connected),
      tradeAllowed: Boolean(raw.trade_allowed),
      accountMode: (raw.account_mode as BridgeStatus['accountMode']) || 'UNKNOWN',
      marginMode: (raw.margin_mode as AccountMarginMode) || 'UNKNOWN',
      server: String(raw.server || ''),
      company: String(raw.company || ''),
      terminalPath: raw.terminal_path ? String(raw.terminal_path) : undefined,
      reconnectAttempts: Number(raw.reconnect_attempts || 0),
      lastError: raw.last_error ? String(raw.last_error) : null,
      serverTime: raw.server_time ? Number(raw.server_time) : undefined,
      serverUtcOffsetSec:
        raw.server_utc_offset_sec !== undefined && Number.isFinite(Number(raw.server_utc_offset_sec))
          ? Number(raw.server_utc_offset_sec)
          : undefined,
    };
  }

  async getTerminals(): Promise<MT5TerminalsResponse> {
    const raw = await this.request<Record<string, unknown>>('/api/mt5/terminals');
    const detected = Array.isArray(raw.detected)
      ? (raw.detected as Array<Record<string, unknown>>).map((item) => ({
          path: String(item.path || ''),
          name: String(item.name || 'MetaTrader 5'),
          source: String(item.source || 'detected'),
        }))
      : ([] as MT5TerminalInfo[]);
    return {
      detected,
      selectedPath: String(raw.selected_path || ''),
      activePath: String(raw.active_path || ''),
      mt5Installed: Boolean(raw.mt5_installed),
    };
  }

  async selectTerminal(terminalPath: string): Promise<{
    ok: boolean;
    connected: boolean;
    selectedPath: string;
    activePath: string;
    status: BridgeStatus;
  }> {
    const raw = await this.request<Record<string, unknown>>('/api/mt5/terminal', {
      method: 'POST',
      body: JSON.stringify({ path: terminalPath }),
    });
    const stRaw = (raw.status as Record<string, unknown>) || {};
    return {
      ok: Boolean(raw.ok),
      connected: Boolean(raw.connected),
      selectedPath: String(raw.selected_path || ''),
      activePath: String(raw.active_path || ''),
      status: {
        bridgeRunning: Boolean(stRaw.bridge_running),
        mt5Installed: Boolean(stRaw.mt5_installed),
        mt5Connected: Boolean(stRaw.mt5_connected),
        tradeAllowed: Boolean(stRaw.trade_allowed),
        accountMode: (stRaw.account_mode as BridgeStatus['accountMode']) || 'UNKNOWN',
        marginMode: (stRaw.margin_mode as AccountMarginMode) || 'UNKNOWN',
        server: String(stRaw.server || ''),
        company: String(stRaw.company || ''),
        terminalPath: stRaw.terminal_path ? String(stRaw.terminal_path) : undefined,
        reconnectAttempts: Number(stRaw.reconnect_attempts || 0),
        lastError: stRaw.last_error ? String(stRaw.last_error) : null,
      },
    };
  }

  async getAccount(): Promise<AccountInfo> {
    const raw = await this.request<Record<string, unknown>>('/api/mt5/account');
    return {
      login: Number(raw.login || 0),
      balance: Number(raw.balance || 0),
      equity: Number(raw.equity || 0),
      margin: Number(raw.margin || 0),
      freeMargin: Number(raw.free_margin || 0),
      leverage: Number(raw.leverage || 0),
      currency: String(raw.currency || 'USD'),
      server: String(raw.server || ''),
      company: String(raw.company || 'MT5 Broker'),
      tradeMode: (raw.trade_mode as AccountInfo['tradeMode']) || 'UNKNOWN',
      marginMode: (raw.margin_mode as AccountMarginMode) || 'UNKNOWN',
      terminalPath: raw.terminal_path ? String(raw.terminal_path) : undefined,
      tradeAllowed: Boolean(raw.trade_allowed),
    };
  }

  async getSymbols(
    limit = 60,
    search = '',
    prioritySymbols: string[] = []
  ): Promise<{
    totalAvailable: number;
    serverTime?: number;
    serverUtcOffsetSec?: number;
    symbols: MarketSymbol[];
  }> {
    const qs = new URLSearchParams({ limit: String(limit), search });
    if (prioritySymbols.length > 0) {
      qs.set('symbols', prioritySymbols.join(','));
    }
    const raw = await this.request<{
      total_available: number;
      server_time?: number;
      server_utc_offset_sec?: number;
      symbols: Array<Record<string, unknown>>;
    }>(`/api/mt5/symbols?${qs.toString()}`);

    const symbols: MarketSymbol[] = (Array.isArray(raw.symbols) ? raw.symbols : []).map((s) => {
      const sym = String(s.symbol || '');
      const digits = Number(s.digits ?? 5);
      const point = Number(s.point ?? 0.00001);
      const upper = sym.toUpperCase();
      const category: MarketSymbol['category'] =
        upper.includes('XAU') || upper.includes('XAG')
          ? 'Metals'
          : upper.includes('BTC') || upper.includes('ETH') || upper.includes('SOL')
          ? 'Crypto'
          : 'Forex';

      const bid = Number(s.bid ?? 0);
      const ask = Number(s.ask ?? 0);
      const spreadPips = Number(s.spread_pips ?? 0);
      const pipSize =
        s.pip_size !== undefined && Number.isFinite(Number(s.pip_size)) && Number(s.pip_size) > 0
          ? Number(s.pip_size)
          : resolveSymbolPipSize({ symbol: sym, decimals: digits, point });
      const computedSpreadPoints =
        s.spread_points !== undefined && Number.isFinite(Number(s.spread_points))
          ? Number(s.spread_points)
          : point > 0 && ask >= bid && bid > 0
          ? Math.round((ask - bid) / point)
          : Math.round(spreadPips * 10);

      return {
        symbol: sym,
        canonicalBase: s.canonical_base ? String(s.canonical_base) : undefined,
        displayName: String(s.description || sym),
        category,
        decimals: digits,
        pipSize,
        contractSize: Number(s.contract_size ?? 100000),
        spreadPips,
        spreadPoints: computedSpreadPoints,
        confluenceScore: 5,
        bias: 'Waiting',
        bid,
        ask,
        tickTime: Number(s.tick_time ?? 0),
        dayChange: Number(s.day_change ?? 0),
        dayChangePct: Number(s.day_change_pct ?? 0),
        candles: [],
        point,
        tickSize: Number(s.tick_size ?? point),
        tickValue: Number(s.tick_value ?? 0),
        tickValueProfit: Number(s.tick_value_profit ?? s.tick_value ?? 0),
        tradeStopsLevel: Number(s.trade_stops_level ?? 0),
        visible: s.visible === undefined ? undefined : Boolean(s.visible),
        availabilityStatus: s.availability_status
          ? (String(s.availability_status) as SymbolAvailabilityStatus)
          : undefined,
        tradable: Boolean(s.tradable),
        quotePending: Boolean(s.quote_pending),
        untradableReason: s.untradable_reason ? String(s.untradable_reason) : null,
        volumeMin: Number(s.volume_min ?? 0.01),
        volumeMax: Number(s.volume_max ?? 100),
        volumeStep: Number(s.volume_step ?? 0.01),
        fillingModes: Array.isArray(s.filling_modes)
          ? (s.filling_modes as unknown[]).map((m) => String(m))
          : undefined,
        tradeModeLabel: s.trade_mode_label ? String(s.trade_mode_label) : undefined,
        enabled: true,
      };
    });

    return {
      totalAvailable: Number(raw.total_available || symbols.length),
      serverTime: raw.server_time ? Number(raw.server_time) : undefined,
      serverUtcOffsetSec:
        raw.server_utc_offset_sec !== undefined && Number.isFinite(Number(raw.server_utc_offset_sec))
          ? Number(raw.server_utc_offset_sec)
          : undefined,
      symbols,
    };
  }

  async getCandles(symbol: string, timeframe: Timeframe, count = 80): Promise<Candle[]> {
    const qs = new URLSearchParams({ symbol, timeframe, count: String(count) });
    const raw = await this.request<{ candles?: Candle[] }>(`/api/mt5/candles?${qs.toString()}`);
    return Array.isArray(raw.candles) ? raw.candles : [];
  }

  async getPositionsSnapshot(knownBotIdentity?: {
    allBotManagedTickets?: ReadonlySet<number>;
  }): Promise<{ positions: OpenTrade[]; serverTime?: number }> {
    const raw = await this.request<{
      positions: Array<Record<string, unknown>>;
      server_time?: number;
    }>('/api/mt5/positions');
    const positions: OpenTrade[] = (Array.isArray(raw.positions) ? raw.positions : []).map((p) => {
      const ticket = Number(p.ticket || 0);
      const profit = Number(p.profit || 0);
      const swap = Number(p.swap || 0);
      const commission = Number(p.commission || 0);
      const netProfit =
        p.net_profit !== undefined && Number.isFinite(Number(p.net_profit))
          ? Number(p.net_profit)
          : Number((profit + swap + commission).toFixed(2));
      const commentStr = String(p.comment || '').trim();
      const hasBotComment =
        commentStr.startsWith('ExnessMT5Trader-AUTO') ||
        commentStr.startsWith('MT5Trader-AUTO') ||
        commentStr.startsWith('MT5Trader-HEDGE') ||
        commentStr.startsWith('ExnessMT5Trader-HEDGE') ||
        commentStr.startsWith('MT5-HG-') ||
        commentStr.startsWith('MT5-REC-') ||
        commentStr.startsWith('MT5Trader-REC-') ||
        commentStr.startsWith('ExnessMT5Trader-REC');
      // Recognize tracked bot tickets when broker truncates/strips comments,
      // while never overriding non-bot or explicit manual comments.
      const isTrackedBotTicket =
        commentStr.length === 0 && Boolean(knownBotIdentity?.allBotManagedTickets?.has(ticket));
      const isBotOrder = hasBotComment || isTrackedBotTicket;
      const openTimeSec = p.time ? Number(p.time) : undefined;
      return {
        id: ticket,
        symbol: String(p.symbol || ''),
        type: p.type === 'SELL' ? 'SELL' : 'BUY',
        lots: Number(p.lots || 0),
        entryPrice: Number(p.entry_price || 0),
        currentPrice: Number(p.current_price || 0),
        sl: Number(p.sl || 0),
        tp: Number(p.tp || 0),
        profit,
        swap,
        commission,
        netProfit,
        openedAt: openTimeSec ? new Date(openTimeSec * 1000).toLocaleString('en-GB') : '',
        openTimeSec,
        comment: commentStr,
        source: isBotOrder ? 'AUTO' : 'MANUAL',
      };
    });
    return {
      positions,
      serverTime:
        raw.server_time && Number.isFinite(Number(raw.server_time))
          ? Number(raw.server_time)
          : undefined,
    };
  }

  async getPositions(): Promise<OpenTrade[]> {
    const snap = await this.getPositionsSnapshot();
    return snap.positions;
  }

  async getHistory(days = 7): Promise<ClosedTrade[]> {
    const raw = await this.request<{ history: Array<Record<string, unknown>> }>(
      `/api/mt5/history?days=${days}`
    );
    return raw.history.map((h) => ({
      id: Number(h.ticket || 0),
      symbol: String(h.symbol || ''),
      type: h.type === 'SELL' ? 'SELL' : 'BUY',
      lots: Number(h.lots || 0),
      entryPrice: Number(h.price || 0),
      closePrice: Number(h.price || 0),
      sl: 0,
      tp: 0,
      profit: Number(h.profit || 0),
      openedAt: '',
      closedAt: h.time ? new Date(Number(h.time) * 1000).toLocaleString('en-GB') : '',
      source: 'AUTO',
      closeReason: 'MT5 History',
    }));
  }

  async placeOrder(req: BridgeOrderRequest): Promise<BridgeOrderResponse> {
    return this.request<BridgeOrderResponse>('/api/mt5/order', {
      method: 'POST',
      body: JSON.stringify({
        symbol: req.symbol,
        side: req.side,
        lots: req.lots,
        sl_pips: req.slPips,
        tp_pips: req.tpPips,
        expected_mode: req.expectedMode,
        confirm_real: req.confirmReal,
        source: req.source,
        ...(req.comment ? { comment: req.comment } : {}),
        ...(req.originalTicket ? { original_ticket: req.originalTicket } : {}),
        ...(req.oppositeOfSide ? { opposite_of_side: req.oppositeOfSide } : {}),
        client_order_id: req.clientOrderId,
      }),
    });
  }

  async closePosition(
    ticket: number,
    safety?: { expectedMode?: 'DEMO' | 'REAL'; confirmReal?: boolean; comment?: string }
  ): Promise<{ status: string; ticket: number; close_price: number }> {
    return this.request('/api/mt5/position/close', {
      method: 'POST',
      body: JSON.stringify({
        ticket,
        ...(safety?.expectedMode ? { expected_mode: safety.expectedMode } : {}),
        ...(safety?.confirmReal !== undefined ? { confirm_real: safety.confirmReal } : {}),
        ...(safety?.comment ? { comment: safety.comment } : {}),
      }),
    });
  }

  async modifyPosition(
    ticket: number,
    sl: number,
    tp: number,
    safety?: { expectedMode?: 'DEMO' | 'REAL'; confirmReal?: boolean; neverWorsen?: boolean }
  ): Promise<{ status: string; ticket: number; sl?: number; tp?: number }> {
    return this.request('/api/mt5/position/modify', {
      method: 'POST',
      body: JSON.stringify({
        ticket,
        sl,
        tp,
        ...(safety?.expectedMode ? { expected_mode: safety.expectedMode } : {}),
        ...(safety?.confirmReal !== undefined ? { confirm_real: safety.confirmReal } : {}),
        ...(safety?.neverWorsen !== undefined ? { never_worsen: safety.neverWorsen } : {}),
      }),
    });
  }
}
