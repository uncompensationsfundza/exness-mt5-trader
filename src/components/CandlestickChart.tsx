import React, { useEffect, useRef, useState } from 'react';
import { Candle, MarketSymbol, OpenTrade, Timeframe } from '../types/trading';
import {
  PivotEngulfingSignal,
  StrategyEvaluationResult,
} from '../services/pivotEngulfingStrategy';
import {
  TrendPullbackEvaluationResult,
  TrendPullbackSignal,
} from '../services/trendPullbackStrategy';
import { GoldBarsIcon } from './ExnessLogo';

type PlottedStrategySignal = PivotEngulfingSignal | TrendPullbackSignal;

interface CandlestickChartProps {
  market: MarketSymbol;
  markets?: MarketSymbol[];
  timeframe: Timeframe;
  availableTimeframes?: Timeframe[];
  openTrades: OpenTrade[];
  pivotEngulfingEvaluation?: StrategyEvaluationResult | null;
  trendPullbackEvaluation?: TrendPullbackEvaluationResult | null;
  onSelectSymbol?: (symbol: string) => void;
  onChangeTimeframe?: (tf: Timeframe) => void;
}

export const CandlestickChart: React.FC<CandlestickChartProps> = ({
  market,
  markets,
  timeframe,
  availableTimeframes,
  openTrades,
  pivotEngulfingEvaluation = null,
  trendPullbackEvaluation = null,
  onSelectSymbol,
  onChangeTimeframe,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 780, height: 245 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [mousePos, setMousePos] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setSelectedIdx(null);
  }, [market.symbol, timeframe]);

  const candles = market.candles;
  const lastCandle = candles.length > 0 ? candles[candles.length - 1] : undefined;
  const inspectedCandle: Candle | undefined =
    hoverIdx !== null && candles[hoverIdx]
      ? candles[hoverIdx]
      : selectedIdx !== null && candles[selectedIdx]
      ? candles[selectedIdx]
      : lastCandle;
  const symbolTrades = openTrades.filter((t) => t.symbol === market.symbol);
  const signalsByBar = new Map<number, PlottedStrategySignal>();
  if (pivotEngulfingEvaluation) {
    for (const sig of pivotEngulfingEvaluation.signals) {
      if (sig.markerShape !== 'NONE') {
        signalsByBar.set(sig.barIndex, sig);
      }
    }
  } else if (trendPullbackEvaluation) {
    for (const sig of trendPullbackEvaluation.signals) {
      if (sig.markerShape !== 'NONE') {
        signalsByBar.set(sig.barIndex, sig);
      }
    }
  }
  const hoveredSignal: PlottedStrategySignal | undefined =
    hoverIdx !== null ? signalsByBar.get(hoverIdx) : undefined;
  const selectedSignal: PlottedStrategySignal | undefined =
    selectedIdx !== null ? signalsByBar.get(selectedIdx) : undefined;
  const inspectedSignal: PlottedStrategySignal | undefined = selectedSignal ?? hoveredSignal;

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

    // Background subtle gradient matching mockup chart canvas
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#0c1422');
    bgGrad.addColorStop(1, '#080e18');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    if (candles.length === 0 || !lastCandle) {
      return;
    }

    // Chart layout margins (compact right axis on narrow mobile phones)
    const isNarrow = width < 480;
    const padLeft = isNarrow ? 6 : 10;
    const padRight = isNarrow ? 58 : 72;
    const padTop = 14;
    const padBottom = 26;
    const plotW = Math.max(100, width - padLeft - padRight);
    const plotH = Math.max(80, height - padTop - padBottom);

    // Compute min/max price across valid OHLC candles & EMA
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    for (let idx = 0; idx < candles.length; idx++) {
      const c = candles[idx];
      if (Number.isFinite(c.low) && c.low > 0 && c.low < minPrice) minPrice = c.low;
      if (Number.isFinite(c.high) && c.high > 0 && c.high > maxPrice) maxPrice = c.high;
      if (Number.isFinite(c.ema200) && c.ema200 > 0) {
        if (c.ema200 < minPrice) minPrice = c.ema200;
        if (c.ema200 > maxPrice) maxPrice = c.ema200;
      }
      const tpEma = trendPullbackEvaluation?.series.ema200Series[idx];
      if (typeof tpEma === 'number' && Number.isFinite(tpEma) && tpEma > 0) {
        if (tpEma < minPrice) minPrice = tpEma;
        if (tpEma > maxPrice) maxPrice = tpEma;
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
    ctx.font = isNarrow
      ? '500 9.5px "IBM Plex Mono", monospace'
      : '500 11px "IBM Plex Mono", monospace';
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

    if (pivotEngulfingEvaluation) {
      const drawSeriesCurve = (series: number[], color: string, widthPx: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = widthPx;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        let started = false;
        series.forEach((val, idx) => {
          if (!Number.isFinite(val) || val <= 0 || idx >= candles.length) return;
          const x = padLeft + idx * stepX + stepX / 2;
          const y = priceToY(val);
          if (y < padTop - 20 || y > padTop + plotH + 20) return;
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        });
        if (started) ctx.stroke();
      };

      // Fast EMA (cyan), Slow EMA (orange), SMA Trend (purple)
      drawSeriesCurve(pivotEngulfingEvaluation.series.smaTrendSeries, '#c084fc', 1.6);
      drawSeriesCurve(pivotEngulfingEvaluation.series.slowEmaSeries, '#fb923c', 1.6);
      drawSeriesCurve(pivotEngulfingEvaluation.series.fastEmaSeries, '#38bdf8', 1.8);

      // Latest causal Pivot Levels (P, R1, S1)
      const latestPivot = [...pivotEngulfingEvaluation.series.pivotSeries]
        .reverse()
        .find((p) => p !== null);
      if (latestPivot) {
        const pivotLines: Array<{ label: string; val: number; color: string }> = [
          { label: `${pivotEngulfingEvaluation.config.pivotTimeframe} P`, val: latestPivot.p, color: 'rgba(250, 204, 21, 0.55)' },
          { label: 'R1', val: latestPivot.r1, color: 'rgba(45, 212, 191, 0.45)' },
          { label: 'S1', val: latestPivot.s1, color: 'rgba(251, 113, 133, 0.45)' },
        ];
        for (const pl of pivotLines) {
          const py = priceToY(pl.val);
          if (py >= padTop && py <= padTop + plotH) {
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = pl.color;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(padLeft, py);
            ctx.lineTo(padLeft + plotW, py);
            ctx.stroke();
            ctx.restore();
            ctx.fillStyle = pl.color;
            ctx.font = '600 9px "IBM Plex Mono", monospace';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillText(pl.label, padLeft + plotW - 4, py - 2);
          }
        }
      }
    } else if (trendPullbackEvaluation) {
      // EMA 200 (configurable period) curve from Trend-Pullback Confluence evaluation
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let startedTpEma = false;
      trendPullbackEvaluation.series.ema200Series.forEach((val, idx) => {
        if (!Number.isFinite(val) || val <= 0 || idx >= candles.length) return;
        const x = padLeft + idx * stepX + stepX / 2;
        const y = priceToY(val);
        if (!startedTpEma) {
          ctx.moveTo(x, y);
          startedTpEma = true;
        } else {
          ctx.lineTo(x, y);
        }
      });
      if (startedTpEma) {
        ctx.stroke();
      }

      // Latest causal Pivot Levels (P, R1, S1) used for Nearest Pivot SL / Pivot-Snapped TP
      const latestPivot = [...trendPullbackEvaluation.series.pivotSeries]
        .reverse()
        .find((p) => p !== null);
      if (latestPivot) {
        const pivotLines: Array<{ label: string; val: number; color: string }> = [
          {
            label: `${trendPullbackEvaluation.config.pivotTimeframe} P`,
            val: latestPivot.p,
            color: 'rgba(250, 204, 21, 0.55)',
          },
          { label: 'R1', val: latestPivot.r1, color: 'rgba(45, 212, 191, 0.45)' },
          { label: 'S1', val: latestPivot.s1, color: 'rgba(251, 113, 133, 0.45)' },
        ];
        for (const pl of pivotLines) {
          const py = priceToY(pl.val);
          if (py >= padTop && py <= padTop + plotH) {
            ctx.save();
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = pl.color;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(padLeft, py);
            ctx.lineTo(padLeft + plotW, py);
            ctx.stroke();
            ctx.restore();
            ctx.fillStyle = pl.color;
            ctx.font = '600 9px "IBM Plex Mono", monospace';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillText(pl.label, padLeft + plotW - 4, py - 2);
          }
        }
      }
    } else {
      // EMA 200 yellow curve (existing strategies untouched)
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

      // Pivot Engulfing Triangle Markers (Filled BUY/SELL, Hollow Trend-Rejected, Grey Volume-Rejected)
      const sig = signalsByBar.get(idx);
      if (sig && sig.markerShape !== 'NONE' && sig.direction) {
        const isUp = sig.direction === 'BUY';
        const triSize = 5.5;
        const cy = isUp ? Math.min(padTop + plotH - 6, yLow + 10) : Math.max(padTop + 6, yHigh - 10);
        const triColor =
          sig.markerColor === 'GREEN'
            ? '#22c55e'
            : sig.markerColor === 'RED'
            ? '#ef4444'
            : '#94a3b8';

        ctx.beginPath();
        if (isUp) {
          ctx.moveTo(xCenter, cy - triSize);
          ctx.lineTo(xCenter - triSize, cy + triSize);
          ctx.lineTo(xCenter + triSize, cy + triSize);
        } else {
          ctx.moveTo(xCenter, cy + triSize);
          ctx.lineTo(xCenter - triSize, cy - triSize);
          ctx.lineTo(xCenter + triSize, cy - triSize);
        }
        ctx.closePath();

        if (sig.markerShape === 'HOLLOW_TRIANGLE') {
          ctx.strokeStyle = triColor;
          ctx.lineWidth = 1.6;
          ctx.stroke();
        } else {
          ctx.fillStyle = triColor;
          ctx.fill();
        }

        if (idx === selectedIdx) {
          ctx.save();
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(xCenter, cy, triSize + 4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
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
      ctx.font = isNarrow
        ? '600 9.5px "IBM Plex Mono", monospace'
        : '600 11px "IBM Plex Mono", monospace';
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
  }, [
    candles,
    market,
    size,
    hoverIdx,
    selectedIdx,
    mousePos,
    lastCandle,
    symbolTrades,
    pivotEngulfingEvaluation,
    trendPullbackEvaluation,
  ]);

  const mapClientXToBarIndex = (clientX: number, rectLeft: number): number | null => {
    if (candles.length === 0) return null;
    const x = clientX - rectLeft;
    const isNarrow = size.width < 480;
    const padLeft = isNarrow ? 6 : 10;
    const padRight = isNarrow ? 58 : 72;
    const plotW = Math.max(100, size.width - padLeft - padRight);
    if (x < padLeft || x > padLeft + plotW) return null;
    return Math.min(
      candles.length - 1,
      Math.max(0, Math.floor(((x - padLeft) / plotW) * candles.length))
    );
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const idx = mapClientXToBarIndex(e.clientX, rect.left);
    if (idx !== null) {
      setHoverIdx(idx);
      setMousePos({ x, y });
    } else {
      setHoverIdx(null);
      setMousePos(null);
    }
  };

  const handleTouchInspect = (e: React.TouchEvent<HTMLCanvasElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = touch.clientX - rect.left;
    const y = touch.clientY - rect.top;
    const idx = mapClientXToBarIndex(touch.clientX, rect.left);
    if (idx !== null) {
      setHoverIdx(idx);
      setMousePos({ x, y });
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const idx = mapClientXToBarIndex(e.clientX, rect.left);
    if (idx === null) {
      setSelectedIdx(null);
      return;
    }
    const candidate = [idx, idx - 1, idx + 1].find((bar) => signalsByBar.has(bar));
    if (candidate !== undefined) {
      setSelectedIdx((prev) => (prev === candidate ? null : candidate));
    } else {
      setSelectedIdx(null);
    }
  };

  const fmt = (n: number) =>
    n.toLocaleString('en-US', {
      minimumFractionDigits: market.decimals,
      maximumFractionDigits: market.decimals,
    });

  const isPositive = market.dayChange >= 0;

  return (
    <div className="flex flex-col h-full w-full min-w-0 bg-gradient-to-b from-[#121c2e] to-[#0b121f] border border-[#22304a] rounded-xl overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.35),inset_0_1px_0_rgba(255,255,255,0.06)]">
      {/* Chart Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-2 sm:py-2.5 border-b border-[#1c283e]/90">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {market.category === 'Metals' ? (
            <GoldBarsIcon className="w-6 h-4.5 shrink-0" />
          ) : (
            <span className="inline-flex items-center justify-center w-6 h-4.5 rounded bg-amber-400/15 border border-amber-400/30 text-[10px] font-bold text-amber-300 shrink-0">
              {market.category === 'Crypto' ? '₿' : 'FX'}
            </span>
          )}
          {markets && markets.length > 0 && onSelectSymbol ? (
            <select
              value={market.symbol}
              onChange={(e) => onSelectSymbol(e.target.value)}
              aria-label="Chart Instrument"
              className="bg-[#0d1626] border border-[#263653] rounded-lg px-2 py-1 text-xs sm:text-[13px] font-bold text-white focus:outline-none focus:border-sky-400 cursor-pointer"
            >
              {markets.map((m) => (
                <option key={m.symbol} value={m.symbol}>
                  {m.symbol}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-bold text-sm sm:text-[15px] text-white tracking-wide whitespace-nowrap">
              {market.symbol}
            </span>
          )}

          {/* Compact mobile price readout */}
          <div className="sm:hidden flex items-center gap-1.5 text-[11px] font-mono-num whitespace-nowrap">
            <span className="text-white font-semibold">
              {inspectedCandle ? fmt(inspectedCandle.close) : '—'}
            </span>
            <span className={isPositive ? 'text-emerald-400' : 'text-rose-400'}>
              ({isPositive ? '+' : ''}
              {market.dayChangePct.toFixed(2)}%)
            </span>
          </div>

          <div className="hidden sm:flex items-center gap-2.5 text-[12px] font-mono-num whitespace-nowrap">
            <span className="text-slate-400">
              O <span className="text-emerald-300">{inspectedCandle ? fmt(inspectedCandle.open) : '—'}</span>
            </span>
            <span className="text-slate-400">
              H <span className="text-emerald-300">{inspectedCandle ? fmt(inspectedCandle.high) : '—'}</span>
            </span>
            <span className="text-slate-400">
              L <span className="text-rose-300">{inspectedCandle ? fmt(inspectedCandle.low) : '—'}</span>
            </span>
            <span className="text-slate-400">
              C <span className="text-white font-semibold">{inspectedCandle ? fmt(inspectedCandle.close) : '—'}</span>
            </span>
            <span className={isPositive ? 'text-emerald-400' : 'text-rose-400'}>
              {isPositive ? '+' : ''}
              {market.dayChange.toFixed(market.decimals)} ({isPositive ? '+' : ''}
              {market.dayChangePct.toFixed(2)}%)
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <span className="hidden md:inline text-[11px] font-mono-num text-slate-400 whitespace-nowrap">
            Spread: <span className="text-slate-200">{market.spreadPips.toFixed(1)} pips</span>
          </span>
          {onChangeTimeframe && availableTimeframes && availableTimeframes.length > 0 ? (
            <select
              value={timeframe}
              onChange={(e) => onChangeTimeframe(e.target.value as Timeframe)}
              aria-label="Chart Timeframe"
              className="bg-[#0d1626] border border-[#283956] rounded-lg px-2.5 sm:px-3 py-1 text-xs font-semibold text-slate-100 focus:outline-none focus:border-sky-400 cursor-pointer"
            >
              {availableTimeframes.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          ) : (
            <span className="bg-[#0d1626] border border-[#283956] rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-200">
              {timeframe}
            </span>
          )}
        </div>
      </div>

      {/* Canvas Container */}
      <div ref={containerRef} className="relative flex-1 min-h-[215px] sm:min-h-[260px] bg-[#09101c]">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMouseMove}
          onTouchStart={handleTouchInspect}
          onTouchMove={handleTouchInspect}
          onTouchEnd={() => {
            setHoverIdx(null);
            setMousePos(null);
          }}
          onClick={handleCanvasClick}
          onMouseLeave={() => {
            setHoverIdx(null);
            setMousePos(null);
          }}
          className="block w-full h-full cursor-crosshair touch-pan-y"
        />

        {!inspectedCandle && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4 text-center text-xs text-slate-400">
            Waiting for live MT5 candles for {market.symbol} ({timeframe})...
          </div>
        )}

        {inspectedSignal && (
          <div
            className={`${
              selectedSignal ? 'pointer-events-auto' : 'pointer-events-none'
            } absolute left-2.5 right-2.5 sm:right-auto top-2 sm:max-w-lg px-3 py-2 rounded bg-[#141c28]/95 border border-[#32425c] text-[11px] text-slate-200 shadow-lg flex flex-col gap-1`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold">
                <span
                  className={
                    inspectedSignal.status === 'ACCEPTED_BUY'
                      ? 'text-emerald-400'
                      : inspectedSignal.status === 'ACCEPTED_SELL'
                      ? 'text-rose-400'
                      : 'text-slate-300'
                  }
                >
                  {inspectedSignal.status.replace(/_/g, ' ')}
                </span>
                <span className="text-slate-400 font-mono-num">{inspectedSignal.timeLabel}</span>
                {selectedSignal && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px]">
                    Pinned
                  </span>
                )}
              </div>
              {selectedSignal && (
                <button
                  type="button"
                  onClick={() => setSelectedIdx(null)}
                  className="text-slate-400 hover:text-white px-1 cursor-pointer"
                  aria-label="Close signal details"
                >
                  ×
                </button>
              )}
            </div>
            {inspectedSignal.executable &&
              inspectedSignal.referenceEntryPrice !== null &&
              inspectedSignal.stopLoss !== null &&
              inspectedSignal.takeProfit !== null && (
                <div className="font-mono-num text-[10px] text-slate-300 flex flex-wrap gap-3">
                  <span>Ref: {fmt(inspectedSignal.referenceEntryPrice)}</span>
                  <span className="text-rose-300">SL: {fmt(inspectedSignal.stopLoss)}</span>
                  <span className="text-emerald-300">TP: {fmt(inspectedSignal.takeProfit)}</span>
                  {inspectedSignal.netRewardRisk !== null && (
                    <span className="text-sky-300">Net R:R {inspectedSignal.netRewardRisk.toFixed(2)}</span>
                  )}
                </div>
              )}
            <div className="text-slate-200 leading-snug">{inspectedSignal.reason}</div>
          </div>
        )}

        {/* Strategy Overlay Legend Pill */}
        {pivotEngulfingEvaluation ? (
          <div className="pointer-events-none absolute left-2.5 max-w-[calc(100%-1.25rem)] bottom-8 flex flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-1 rounded bg-[#141c28]/90 border border-[#2a374c] text-[10px] sm:text-[11px] font-medium text-slate-200 shadow-sm">
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-1 rounded-full bg-sky-400 inline-block" />
              <span>EMA {pivotEngulfingEvaluation.config.fastEmaPeriod}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-1 rounded-full bg-orange-400 inline-block" />
              <span>EMA {pivotEngulfingEvaluation.config.slowEmaPeriod}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-1 rounded-full bg-purple-400 inline-block" />
              <span>
                {pivotEngulfingEvaluation.config.trendTimeframe} SMA{' '}
                {pivotEngulfingEvaluation.config.smaTrendPeriod}
              </span>
            </span>
            <span className="text-slate-400">
              Pivots: {pivotEngulfingEvaluation.config.pivotTimeframe}
            </span>
          </div>
        ) : trendPullbackEvaluation ? (
          (() => {
            const defaultBar1Idx = trendPullbackEvaluation.config.assumeLatestCandleForming
              ? Math.max(0, candles.length - 2)
              : Math.max(0, candles.length - 1);
            const refBar1Idx =
              hoverIdx !== null && hoverIdx >= 0 && hoverIdx < candles.length
                ? hoverIdx
                : selectedIdx !== null && selectedIdx >= 0 && selectedIdx < candles.length
                ? selectedIdx
                : defaultBar1Idx;
            const emaVal = trendPullbackEvaluation.series.ema200Series[refBar1Idx];
            const rsi2Val =
              refBar1Idx > 0 ? trendPullbackEvaluation.series.rsiSeries[refBar1Idx - 1] : NaN;
            const macd1Val = trendPullbackEvaluation.series.macdMainSeries[refBar1Idx];
            const macdSig1Val = trendPullbackEvaluation.series.macdSignalSeries[refBar1Idx];
            const tpCfg = trendPullbackEvaluation.config;
            return (
              <div className="pointer-events-none absolute left-2.5 max-w-[calc(100%-1.25rem)] bottom-8 flex flex-wrap items-center gap-x-2.5 gap-y-1 px-2.5 py-1 rounded bg-[#141c28]/90 border border-[#2a374c] text-[10px] sm:text-[11px] font-medium text-slate-200 shadow-sm">
                <span className="inline-flex items-center gap-1">
                  <span className="w-4 h-1 rounded-full bg-yellow-400 inline-block" />
                  <span>EMA {tpCfg.emaPeriod}:</span>
                  <span className="font-mono-num text-yellow-300">
                    {Number.isFinite(emaVal) ? fmt(emaVal) : '—'}
                  </span>
                </span>
                <span className="text-slate-300 font-mono-num">
                  RSI({tpCfg.rsiPeriod})[2]:{' '}
                  <span className="text-sky-300">
                    {Number.isFinite(rsi2Val) ? rsi2Val.toFixed(1) : '—'}
                  </span>
                </span>
                <span className="text-slate-300 font-mono-num">
                  MACD({tpCfg.macdFastPeriod},{tpCfg.macdSlowPeriod},{tpCfg.macdSignalPeriod}):{' '}
                  <span
                    className={
                      Number.isFinite(macd1Val) && Number.isFinite(macdSig1Val)
                        ? macd1Val > macdSig1Val
                          ? 'text-emerald-300'
                          : 'text-rose-300'
                        : 'text-slate-400'
                    }
                  >
                    {Number.isFinite(macd1Val) && Number.isFinite(macdSig1Val)
                      ? macd1Val > macdSig1Val
                        ? 'Bull'
                        : 'Bear'
                      : '—'}
                  </span>
                </span>
                <span className="hidden sm:inline text-slate-400">
                  Pivots: {tpCfg.pivotTimeframe}
                  {tpCfg.enableSessionFilter
                    ? ` · ${String(tpCfg.startHour).padStart(2, '0')}:00–${String(tpCfg.endHour).padStart(2, '0')}:00`
                    : ''}
                  {tpCfg.enableSpreadFilter ? ` · MaxSpread ${tpCfg.maxSpreadPoints}pts` : ''}
                </span>
              </div>
            );
          })()
        ) : (
          <div className="pointer-events-none absolute left-2.5 max-w-[calc(100%-1.25rem)] bottom-8 flex items-center gap-2 px-2.5 py-1 rounded bg-[#141c28]/90 border border-[#2a374c] text-[11px] sm:text-xs font-medium text-slate-200 shadow-sm">
            <span className="w-5 h-1.5 rounded-full bg-yellow-400 inline-block" />
            <span>EMA 200</span>
            <span className="font-mono-num text-[11px] text-yellow-300/90">
              {inspectedCandle ? fmt(inspectedCandle.ema200) : '—'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
