import {
  AccountInfo,
  BridgeStatus,
  Candle,
  ClosedTrade,
  MarketSymbol,
  OpenTrade,
  OrderSide,
  Timeframe,
} from '../types/trading';

export interface BridgeOrderRequest {
  symbol: string;
  side: OrderSide;
  lots: number;
  slPips: number;
  tpPips: number;
  expectedMode: 'DEMO' | 'REAL';
  confirmReal: boolean;
  source: 'AUTO' | 'MANUAL';
  clientOrderId: string;
}

export interface BridgeOrderResponse {
  status: string;
  verified: boolean;
  retcode: number;
  comment: string;
  order_ticket: number;
  deal_ticket: number;
  position_ticket: number;
  symbol: string;
  side: OrderSide;
  lots: number;
  entry_price: number;
  sl: number;
  tp: number;
  account_mode: 'DEMO' | 'REAL' | 'CONTEST' | 'UNKNOWN';
}

export class MT5BridgeClient {
  private readonly baseUrl = '/api/bridge';

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    };

    const res = await fetch(`${this.baseUrl}${path}`, {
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
      server: String(raw.server || ''),
      company: String(raw.company || ''),
      reconnectAttempts: Number(raw.reconnect_attempts || 0),
      lastError: raw.last_error ? String(raw.last_error) : null,
      serverTime: raw.server_time ? Number(raw.server_time) : undefined,
      serverUtcOffsetSec:
        raw.server_utc_offset_sec !== undefined && Number.isFinite(Number(raw.server_utc_offset_sec))
          ? Number(raw.server_utc_offset_sec)
          : undefined,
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
      company: String(raw.company || 'Exness'),
      tradeMode: (raw.trade_mode as AccountInfo['tradeMode']) || 'UNKNOWN',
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
      const computedSpreadPoints =
        s.spread_points !== undefined && Number.isFinite(Number(s.spread_points))
          ? Number(s.spread_points)
          : point > 0 && ask >= bid && bid > 0
          ? Math.round((ask - bid) / point)
          : Math.round(spreadPips * 10);

      return {
        symbol: sym,
        displayName: String(s.description || sym),
        category,
        decimals: digits,
        pipSize: point * 10,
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
        tradable: Boolean(s.tradable),
        quotePending: Boolean(s.quote_pending),
        untradableReason: s.untradable_reason ? String(s.untradable_reason) : null,
        volumeMin: Number(s.volume_min ?? 0.01),
        volumeMax: Number(s.volume_max ?? 100),
        volumeStep: Number(s.volume_step ?? 0.01),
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

  async getPositions(): Promise<OpenTrade[]> {
    const raw = await this.request<{ positions: Array<Record<string, unknown>> }>('/api/mt5/positions');
    return raw.positions.map((p) => {
      const profit = Number(p.profit || 0);
      const swap = Number(p.swap || 0);
      const commission = Number(p.commission || 0);
      const netProfit =
        p.net_profit !== undefined && Number.isFinite(Number(p.net_profit))
          ? Number(p.net_profit)
          : Number((profit + swap + commission).toFixed(2));
      return {
        id: Number(p.ticket || 0),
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
        openedAt: p.time ? new Date(Number(p.time) * 1000).toLocaleString('en-GB') : '',
        source: String(p.comment || '').includes('MANUAL') ? 'MANUAL' : 'AUTO',
      };
    });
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
