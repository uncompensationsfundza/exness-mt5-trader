import { ActivityLogItem, Candle, MarketSymbol, OpenTrade, TradingSettings } from '../types/trading';

const M15_SEC = 900;
const SIM_BASE_TIME = Math.floor(Date.UTC(2026, 11, 5, 0, 0, 0) / 1000);

function buildCandlesWithVolume(
  count: number,
  startPrice: number,
  endPrice: number,
  volatility: number,
  decimals: number,
  emaOffset: number,
  seedOffset: number
): Candle[] {
  const labels: Record<number, string> = {
    [Math.max(0, count - 105)]: '12:00',
    [Math.max(0, count - 90)]: '15:00',
    [Math.max(0, count - 75)]: '18:00',
    [Math.max(0, count - 60)]: '21:00',
    [Math.max(0, count - 45)]: '6 Dec',
    [Math.max(0, count - 30)]: '03:00',
    [Math.max(0, count - 15)]: '06:00',
    [count - 1]: '11:00',
  };

  const candles: Candle[] = [];
  let current = startPrice;
  const step = (endPrice - startPrice) / count;

  for (let i = 0; i < count; i++) {
    const wave =
      Math.sin((i + seedOffset) * 0.42) * volatility * 1.45 +
      Math.cos((i + seedOffset) * 0.85) * volatility * 0.65;
    const open = Number(current.toFixed(decimals));
    const next = i === count - 1 ? endPrice : startPrice + step * (i + 1) + wave;
    const close = Number(next.toFixed(decimals));
    const high = Number(
      (Math.max(open, close) + volatility * (0.35 + Math.abs(Math.sin(i + seedOffset)) * 0.7)).toFixed(decimals)
    );
    const low = Number(
      (Math.min(open, close) - volatility * (0.35 + Math.abs(Math.cos(i + seedOffset)) * 0.7)).toFixed(decimals)
    );
    const ema200 = Number((startPrice + step * i * 0.85 - emaOffset).toFixed(decimals));
    const rangeRatio = volatility > 0 ? (high - low) / volatility : 1;
    const volume = Math.max(
      45,
      Math.round(80 + rangeRatio * 38 + (i % 9 === 0 ? 75 : (Math.sin(i * 1.3 + seedOffset) + 1) * 18))
    );
    current = close;

    candles.push({
      time: SIM_BASE_TIME + i * M15_SEC,
      timeLabel: labels[i] ?? '',
      open,
      high,
      low,
      close,
      ema200,
      volume,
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
    spreadPips: 0.8,
    confluenceScore: 7,
    bias: 'Bullish',
    bid: 1.16762,
    ask: 1.16770,
    dayChange: 0.00142,
    dayChangePct: 0.12,
    candles: buildCandlesWithVolume(260, 1.1635, 1.16762, 0.00045, 5, 0.0011, 1),
  },
  {
    symbol: 'USDJPYm',
    displayName: 'US Dollar / Japanese Yen',
    category: 'Forex',
    decimals: 3,
    pipSize: 0.01,
    contractSize: 100000,
    spreadPips: 1.0,
    confluenceScore: 6,
    bias: 'Bullish',
    bid: 150.425,
    ask: 150.435,
    dayChange: 0.385,
    dayChangePct: 0.26,
    candles: buildCandlesWithVolume(260, 149.85, 150.425, 0.065, 3, 0.18, 2),
  },
  {
    symbol: 'GBPUSDm',
    displayName: 'British Pound / US Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    spreadPips: 1.0,
    confluenceScore: 8,
    bias: 'Bullish',
    bid: 1.27480,
    ask: 1.27490,
    dayChange: 0.00290,
    dayChangePct: 0.23,
    candles: buildCandlesWithVolume(260, 1.2698, 1.2748, 0.00055, 5, 0.0014, 3),
  },
  {
    symbol: 'AUDUSDm',
    displayName: 'Australian Dollar / US Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    spreadPips: 1.0,
    confluenceScore: 5,
    bias: 'Waiting',
    bid: 0.64285,
    ask: 0.64295,
    dayChange: -0.00095,
    dayChangePct: -0.15,
    candles: buildCandlesWithVolume(260, 0.6442, 0.64285, 0.00038, 5, -0.0009, 4),
  },
  {
    symbol: 'USDCADm',
    displayName: 'US Dollar / Canadian Dollar',
    category: 'Forex',
    decimals: 5,
    pipSize: 0.0001,
    contractSize: 100000,
    spreadPips: 1.1,
    confluenceScore: 6,
    bias: 'Bearish',
    bid: 1.40840,
    ask: 1.40851,
    dayChange: -0.00165,
    dayChangePct: -0.12,
    candles: buildCandlesWithVolume(260, 1.4112, 1.4084, 0.00048, 5, -0.0012, 5),
  },
  {
    symbol: 'XAUUSDm',
    displayName: 'Gold / US Dollar',
    category: 'Metals',
    decimals: 2,
    pipSize: 0.1,
    contractSize: 100,
    spreadPips: 2.0,
    confluenceScore: 6,
    bias: 'Bullish',
    bid: 2654.87,
    ask: 2655.07,
    dayChange: 6.45,
    dayChangePct: 0.24,
    candles: buildCandlesWithVolume(260, 2641.2, 2654.87, 1.35, 2, 3.6, 6),
  },
  {
    symbol: 'BTCUSDm',
    displayName: 'Bitcoin / US Dollar',
    category: 'Crypto',
    decimals: 2,
    pipSize: 1.0,
    contractSize: 1,
    spreadPips: 18.0,
    confluenceScore: 7,
    bias: 'Bullish',
    bid: 95120.5,
    ask: 95138.5,
    dayChange: 1240.0,
    dayChangePct: 1.32,
    candles: buildCandlesWithVolume(260, 93250.0, 95120.5, 145.0, 2, 420.0, 7),
  },
  {
    symbol: 'ETHUSDm',
    displayName: 'Ethereum / US Dollar',
    category: 'Crypto',
    decimals: 2,
    pipSize: 1.0,
    contractSize: 1,
    spreadPips: 2.0,
    confluenceScore: 6,
    bias: 'Bullish',
    bid: 3425.4,
    ask: 3427.4,
    dayChange: 48.2,
    dayChangePct: 1.43,
    candles: buildCandlesWithVolume(260, 3360.0, 3425.4, 8.5, 2, 18.5, 8),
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
    message: 'Scanning 8 approved instruments (EURUSD, USDJPY, GBPUSD, AUDUSD, USDCAD, XAUUSD, BTCUSD, ETHUSD)',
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
  symbolScope: 'Forex & Gold Only',
  maxOpenTrades: 5,
  maxDailyLoss: '-5%',
  enableTakeProfit: true,
  takeProfitPips: 25,
  stopLossPips: 25,
  useTrendFilter: true,
  useVolumeFilter: true,
  enableNewsFilter: true,
};
