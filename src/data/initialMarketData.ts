import { ActivityLogItem, Candle, MarketSymbol, OpenTrade, TradingSettings } from '../types/trading';

function buildXauCandles(): Candle[] {
  // 84 candles shaped faithfully like the terminal screenshot:
  // 10:00 -> 15:00 rally to 2651, 18:00 dip to 2639, 21:00 bounce, 6 Dec -> 09:00 climb to 2654.87
  const anchors: number[] = [
    2638.5, 2639.2, 2640.1, 2639.8, 2641.0, 2642.4, 2641.7, 2643.2, 2644.1, 2643.6,
    2645.2, 2646.0, 2645.3, 2646.8, 2647.9, 2649.1, 2648.6, 2650.2, 2651.5, 2652.1,
    2651.4, 2650.6, 2649.8, 2648.9, 2647.2, 2645.8, 2644.1, 2643.3, 2642.0, 2640.8,
    2639.9, 2641.2, 2642.5, 2643.1, 2644.2, 2643.7, 2645.4, 2646.3, 2644.9, 2643.8,
    2642.9, 2643.5, 2644.8, 2645.6, 2646.2, 2647.1, 2646.5, 2647.8, 2648.9, 2649.4,
    2650.1, 2649.6, 2650.8, 2651.7, 2652.3, 2651.5, 2652.4, 2653.8, 2652.9, 2651.8,
    2652.2, 2653.1, 2654.0, 2653.4, 2654.6, 2655.3, 2656.0, 2656.5, 2655.9, 2656.4,
    2657.1, 2656.6, 2655.8, 2655.2, 2655.6, 2654.9, 2653.8, 2654.4, 2655.1, 2654.32,
  ];

  const labels: Record<number, string> = {
    10: '12:00',
    20: '15:00',
    30: '18:00',
    40: '21:00',
    50: '6 Dec',
    60: '03:00',
    70: '06:00',
    79: '09:00',
  };

  const candles: Candle[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const prev = i === 0 ? 2637.8 : anchors[i - 1];
    const close = i === anchors.length - 1 ? 2654.87 : anchors[i];
    const open = i === anchors.length - 1 ? 2654.32 : Number((prev + (Math.sin(i * 1.7) * 0.25)).toFixed(2));
    const high = i === anchors.length - 1
      ? 2655.21
      : Number((Math.max(open, close) + 0.55 + Math.abs(Math.cos(i * 2.1)) * 0.95).toFixed(2));
    const low = i === anchors.length - 1
      ? 2653.17
      : Number((Math.min(open, close) - 0.50 - Math.abs(Math.sin(i * 1.9)) * 0.90).toFixed(2));

    // Smooth rising EMA 200 from 2638.00 to 2650.10
    const t = i / (anchors.length - 1);
    const ema200 = Number((2638.0 + t * 12.1 + Math.sin(t * Math.PI) * 0.4).toFixed(2));

    candles.push({
      timeLabel: labels[i] ?? '',
      open,
      high,
      low,
      close,
      ema200,
    });
  }

  return candles;
}

function buildGenericCandles(
  startPrice: number,
  endPrice: number,
  volatility: number,
  decimals: number,
  emaOffset: number
): Candle[] {
  const count = 80;
  const labels: Record<number, string> = {
    10: '12:00',
    20: '15:00',
    30: '18:00',
    40: '21:00',
    50: '6 Dec',
    60: '03:00',
    70: '06:00',
    79: '09:00',
  };

  const candles: Candle[] = [];
  let current = startPrice;
  const step = (endPrice - startPrice) / count;

  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.35) * volatility * 1.4 + Math.cos(i * 0.8) * volatility * 0.6;
    const open = Number(current.toFixed(decimals));
    const next = i === count - 1 ? endPrice : startPrice + step * (i + 1) + wave;
    const close = Number(next.toFixed(decimals));
    const high = Number((Math.max(open, close) + volatility * (0.4 + Math.abs(Math.sin(i)))).toFixed(decimals));
    const low = Number((Math.min(open, close) - volatility * (0.4 + Math.abs(Math.cos(i)))).toFixed(decimals));
    const ema200 = Number((startPrice + step * i * 0.85 - emaOffset).toFixed(decimals));
    current = close;

    candles.push({
      timeLabel: labels[i] ?? '',
      open,
      high,
      low,
      close,
      ema200,
    });
  }

  return candles;
}

export const INITIAL_MARKETS: MarketSymbol[] = [
  {
    symbol: 'EURUSDm',
    displayName: 'Euro / US Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    spreadPips: 0.6,
    confluenceScore: 7,
    bias: 'Bullish',
    bid: 1.16762,
    ask: 1.16768,
    dayChange: 0.00142,
    dayChangePct: 0.12,
    candles: buildGenericCandles(1.1642, 1.16762, 0.00045, 5, 0.0011),
  },
  {
    symbol: 'GBPUSDm',
    displayName: 'British Pound / US Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    spreadPips: 0.9,
    confluenceScore: 8,
    bias: 'Bullish',
    bid: 1.27480,
    ask: 1.27489,
    dayChange: 0.00290,
    dayChangePct: 0.23,
    candles: buildGenericCandles(1.2704, 1.2748, 0.00055, 5, 0.0014),
  },
  {
    symbol: 'XAUUSDm',
    displayName: 'Gold / US Dollar',
    category: 'Metals',
    decimals: 2,
    pipSize: 0.10,
    contractSize: 100,
    spreadPips: 2.0,
    confluenceScore: 5,
    bias: 'Waiting',
    bid: 2654.87,
    ask: 2655.07,
    dayChange: 0.55,
    dayChangePct: 0.02,
    candles: buildXauCandles(),
  },
  {
    symbol: 'BTCUSDm',
    displayName: 'Bitcoin / US Dollar',
    category: 'Crypto',
    decimals: 2,
    pipSize: 1.0,
    contractSize: 1,
    spreadPips: 18.0,
    confluenceScore: 6,
    bias: 'Bullish',
    bid: 99420.50,
    ask: 99438.50,
    dayChange: 1245.0,
    dayChangePct: 1.27,
    candles: buildGenericCandles(97850, 99420.5, 185, 2, 650),
  },
  {
    symbol: 'ETHUSDm',
    displayName: 'Ethereum / US Dollar',
    category: 'Crypto',
    decimals: 2,
    pipSize: 0.1,
    contractSize: 1,
    spreadPips: 1.8,
    confluenceScore: 7,
    bias: 'Bullish',
    bid: 3982.40,
    ask: 3984.20,
    dayChange: 48.6,
    dayChangePct: 1.24,
    candles: buildGenericCandles(3910, 3982.4, 9.5, 2, 28),
  },
];

export const INITIAL_OPEN_TRADES: OpenTrade[] = [
  {
    id: 1,
    symbol: 'XAUUSDm',
    type: 'BUY',
    lots: 0.10,
    entryPrice: 2654.20,
    sl: 2651.20,
    tp: 2659.20,
    profit: 4.70,
    openedAt: '06/12/2026 09:28:15',
    source: 'AUTO',
  },
  {
    id: 2,
    symbol: 'EURUSDm',
    type: 'SELL',
    lots: 0.10,
    entryPrice: 1.16750,
    sl: 1.17000,
    tp: 1.16450,
    profit: -1.20,
    openedAt: '06/12/2026 09:26:40',
    source: 'AUTO',
  },
];

export const INITIAL_LOGS: ActivityLogItem[] = [
  {
    id: 'log-5',
    timestamp: '06/12/2026 09:28:15',
    level: 'success',
    iconType: 'check',
    message: 'Buy Order Executed: XAUUSDm @ 2654.20',
  },
  {
    id: 'log-4',
    timestamp: '06/12/2026 09:27:32',
    level: 'info',
    iconType: 'search',
    message: 'Signal Detected: BUY (Confluence 7/9)',
  },
  {
    id: 'log-3',
    timestamp: '06/12/2026 09:25:10',
    level: 'info',
    iconType: 'chart',
    message: 'Scanning Markets... 60 symbols',
  },
  {
    id: 'log-2',
    timestamp: '06/12/2026 09:24:50',
    level: 'success',
    iconType: 'check',
    message: 'MT5 Connection Established',
  },
  {
    id: 'log-1',
    timestamp: '06/12/2026 09:24:31',
    level: 'success',
    iconType: 'rocket',
    message: 'Bot Started Successfully',
  },
];

export const INITIAL_SETTINGS: TradingSettings = {
  riskPerTrade: '1%',
  timeframe: 'M15',
  strategy: 'Confluence',
  tradingMode: 'Live Trading',
  symbolScope: 'All Exness Markets',
  maxOpenTrades: 5,
  maxDailyLoss: '-5%',
  enableTakeProfit: true,
  takeProfitPips: 25,
  stopLossPips: 25,
  useTrendFilter: true,
  useVolumeFilter: true,
  enableNewsFilter: true,
};
