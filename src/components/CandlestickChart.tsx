import React, { useEffect, useRef, useState } from 'react';
import { Candle, MarketSymbol, OpenTrade, Timeframe } from '../types/trading';
import { GoldBarsIcon } from './ExnessLogo';

interface CandlestickChartProps {
  market: MarketSymbol;
  timeframe: Timeframe;
  openTrades: OpenTrade[];
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  market,
  timeframe,
  openTrades,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 780, height: 245 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);

  const candles = market.candles;
  const lastCandle = candles.length > 0 ? candles[candles.length - 1] : undefined;
  const inspectedCandle: Candle | undefined =
    hoverIdx !== null && candles[hoverIdx] ? candles[hoverIdx] : lastCandle;
  const symbolTrades = openTrades.filter((t) => t.symbol === market.symbol);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 100 && rect.height > 100) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    const { width, height } = size;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    // Background subtle gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#090e16');
    bgGrad.addColorStop(1, '#070b12');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    if (candles.length === 0 || !lastCandle) {
      return;
    }

    // Chart layout margins
    const padLeft = 10;
    const padRight = 72;
    const padTop = 14;
    const padBottom = 26;
    const plotW = Math.max(100, width - padLeft - padRight);
    const plotH = Math.max(80, height - padTop - padBottom);

    // Compute min/max price across valid OHLC candles & EMA
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    for (const c of candles) {
      if (Number.isFinite(c.low) && c.low > 0 && c.low < minPrice) minPrice = c.low;
      if (Number.isFinite(c.high) && c.high > 0 && c.high > maxPrice) maxPrice = c.high;
      if (Number.isFinite(c.ema200) && c.ema200 > 0) {
        if (c.ema200 < minPrice) minPrice = c.ema200;
        if (c.ema200 > maxPrice) maxPrice = c.ema200;
      }
    }
    if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice)) {
      return;
    }

    const rawRange = Math.max(maxPrice - minPrice, Math.max(market.pipSize, 0.00001) * 10);
    const yMin = minPrice - rawRange * 0.10;
    const yMax = maxPrice + rawRange * 0.14;
    const ySpan = yMax - yMin;

    const priceToY = (p: number) => padTop + ((yMax - p) / ySpan) * plotH;

    // Horizontal grid lines + price axis labels
    const gridSteps = 5;
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= gridSteps; i++) {
      const ratio = i / gridSteps;
      const priceVal = yMax - ratio * ySpan;
      const y = padTop + ratio * plotH;

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'left';
      ctx.fillText(
        priceVal.toLocaleString('en-US', {
          minimumFractionDigits: market.decimals,
          maximumFractionDigits: market.decimals,
        }),
        padLeft + plotW + 8,
        y
      );
    }

    // Plot border (right + bottom axis lines)
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.30)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft + plotW, padTop);
    ctx.lineTo(padLeft + plotW, padTop + plotH);
    ctx.lineTo(padLeft, padTop + plotH);
    ctx.stroke();

    // Vertical grid & evenly spaced time labels
    const stepX = plotW / candles.length;
    const labeledCount = candles.filter((c) => Boolean(c.timeLabel)).length;
    const labelStep = labeledCount > 12 ? Math.max(1, Math.floor(candles.length / 8)) : 1;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    candles.forEach((c, idx) => {
      const shouldShow =
        labeledCount > 12
          ? Boolean(c.timeLabel) && (idx % labelStep === 0 || idx === candles.length - 1)
          : Boolean(c.timeLabel);
      if (shouldShow && c.timeLabel) {
        const x = padLeft + idx * stepX + stepX / 2;
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
        ctx.beginPath();
        ctx.moveTo(x, padTop);
        ctx.lineTo(x, padTop + plotH);
        ctx.stroke();

        ctx.fillStyle = '#94a3b8';
        ctx.fillText(c.timeLabel, x, padTop + plotH + 7);
      }
    });

    // Open Trade Entry / SL / TP reference lines on active chart
    symbolTrades.forEach((trade) => {
      const entryY = priceToY(trade.entryPrice);
      if (entryY >= padTop && entryY <= padTop + plotH) {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = trade.type === 'BUY' ? 'rgba(34, 197, 94, 0.55)' : 'rgba(239, 68, 68, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padLeft, entryY);
        ctx.lineTo(padLeft + plotW, entryY);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = trade.type === 'BUY' ? '#22c55e' : '#ef4444';
        ctx.font = '600 9px "IBM Plex Mono", monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`#${trade.id} ${trade.type} ${trade.lots.toFixed(2)}`, padLeft + 6, entryY - 2);
      }
    });

    // EMA 200 yellow curve
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let startedEma = false;
    candles.forEach((c, idx) => {
      if (!Number.isFinite(c.ema200) || c.ema200 <= 0) return;
      const x = padLeft + idx * stepX + stepX / 2;
      const y = priceToY(c.ema200);
      if (!startedEma) {
        ctx.moveTo(x, y);
        startedEma = true;
      } else {
        ctx.lineTo(x, y);
      }
    });
    if (startedEma) {
      ctx.stroke();
    }

    // Candlesticks
    const bodyWidth = Math.max(2.5, Math.min(7, stepX * 0.62));
    candles.forEach((c, idx) => {
      const xCenter = padLeft + idx * stepX + stepX / 2;
      const isBull = c.close >= c.open;
      const color = isBull ? '#16c765' : '#ea3943';

      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);

      // Wick
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(xCenter, yHigh);
      ctx.lineTo(xCenter, yLow);
      ctx.stroke();

      // Body
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(2, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(xCenter - bodyWidth / 2, bodyTop, bodyWidth, bodyH);
    });

    // Current Price Horizontal Dashed Line + Green Badge
    const currY = priceToY(lastCandle.close);
    if (currY >= padTop && currY <= padTop + plotH) {
      ctx.save();
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = 'rgba(22, 199, 101, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, currY);
      ctx.lineTo(padLeft + plotW, currY);
      ctx.stroke();
      ctx.restore();

      const badgeX = padLeft + plotW + 2;
      const badgeW = padRight - 6;
      const badgeH = 20;
      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.roundRect(badgeX, currY - badgeH / 2, badgeW, badgeH, 3);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        lastCandle.close.toLocaleString('en-US', {
          minimumFractionDigits: market.decimals,
          maximumFractionDigits: market.decimals,
        }),
        badgeX + badgeW / 2,
        currY + 0.5
      );
    }

    // Hover crosshair
    if (mousePos && hoverIdx !== null && mousePos.x >= padLeft && mousePos.x <= padLeft + plotW) {
      const cx = padLeft + hoverIdx * stepX + stepX / 2;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + plotH);
      ctx.stroke();
      if (mousePos.y >= padTop && mousePos.y <= padTop + plotH) {
        ctx.beginPath();
        ctx.moveTo(padLeft, mousePos.y);
        ctx.lineTo(padLeft + plotW, mousePos.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [candles, market, size, hoverIdx, mousePos, lastCandle, symbolTrades]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const padLeft = 10;
    const padRight = 72;
    const plotW = Math.max(100, size.width - padLeft - padRight);
    if (x >= padLeft && x <= padLeft + plotW) {
      const idx = Math.min(
        candles.length - 1,
        Math.max(0, Math.floor(((x - padLeft) / plotW) * candles.length))
      );
      setHoverIdx(idx);
      setMousePos({ x, y });
    } else {
      setHoverIdx(null);
      setMousePos(null);
    }
  };

  const fmt = (n: number) =>
    n.toLocaleString('en-US', {
      minimumFractionDigits: market.decimals,
      maximumFractionDigits: market.decimals,
    });

  const isPositive = market.dayChange >= 0;

  return (
    <div className="flex flex-col h-full bg-[#131a26] border border-[#283449] rounded-md overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
      {/* Chart Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#17202e] border-b border-[#253145]">
        <div className="flex items-center gap-2.5 min-w-0">
          {market.category === 'Metals' ? (
            <GoldBarsIcon className="w-6 h-4.5 shrink-0" />
          ) : (
            <span className="inline-flex items-center justify-center w-6 h-4.5 rounded bg-amber-400/15 border border-amber-400/30 text-[10px] font-bold text-amber-300 shrink-0">
              {market.category === 'Crypto' ? '₿' : 'FX'}
            </span>
          )}
          <span className="font-bold text-sm text-white tracking-wide whitespace-nowrap">
            {market.symbol}
          </span>
          <span className="text-sm font-medium text-slate-300 whitespace-nowrap">{timeframe}</span>

          <div className="hidden sm:flex items-center gap-2.5 ml-2 text-[12px] font-mono-num whitespace-nowrap">
            <span className="text-emerald-400">
              O: <span className="text-emerald-300">{inspectedCandle ? fmt(inspectedCandle.open) : '—'}</span>
            </span>
            <span className="text-emerald-400">
              H: <span className="text-emerald-300">{inspectedCandle ? fmt(inspectedCandle.high) : '—'}</span>
            </span>
            <span className="text-emerald-400">
              L: <span className="text-emerald-300">{inspectedCandle ? fmt(inspectedCandle.low) : '—'}</span>
            </span>
            <span className="text-emerald-400">
              C: <span className="text-emerald-300">{inspectedCandle ? fmt(inspectedCandle.close) : '—'}</span>
            </span>
            <span className={isPositive ? 'text-emerald-400' : 'text-rose-400'}>
              {isPositive ? '+' : ''}
              {market.dayChange.toFixed(market.decimals)} ({isPositive ? '+' : ''}
              {market.dayChangePct.toFixed(2)}%)
            </span>
          </div>
        </div>

        <div className="text-[11px] font-mono-num text-slate-400 whitespace-nowrap shrink-0">
          Spread: <span className="text-slate-200">{market.spreadPips.toFixed(1)} pips</span>
        </div>
      </div>

      {/* Canvas Container */}
      <div ref={containerRef} className="relative flex-1 min-h-[225px] bg-[#080c12]">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            setHoverIdx(null);
            setMousePos(null);
          }}
          className="block w-full h-full cursor-crosshair"
        />

        {!inspectedCandle && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
            Waiting for live MT5 candles for {market.symbol} ({timeframe})...
          </div>
        )}

        {/* EMA 200 Legend Pill (matching screenshot bottom-left overlay) */}
        <div className="pointer-events-none absolute left-3 bottom-8 flex items-center gap-2 px-2.5 py-1 rounded bg-[#141c28]/90 border border-[#2a374c] text-xs font-medium text-slate-200 shadow-sm">
          <span className="w-5 h-1.5 rounded-full bg-yellow-400 inline-block" />
          <span>EMA 200</span>
          <span className="font-mono-num text-[11px] text-yellow-300/90">
            {inspectedCandle ? fmt(inspectedCandle.ema200) : '—'}
          </span>
        </div>
      </div>
    </div>
  );
};
