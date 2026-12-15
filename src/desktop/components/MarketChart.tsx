import React, { useEffect, useRef } from "react";
import {
  createChart,
  createSeriesMarkers,
  CandlestickSeries,
  LineSeries,
  BarSeries,
  HistogramSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type IPriceLine,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type CandlestickData,
  type LineData,
  type BarData,
  type HistogramData,
  type UTCTimestamp,
  type Time,
  type MouseEventParams,
} from "lightweight-charts";
import type { ChartDrawing, DrawingTool, MarketChartType, OhlcVolumePoint } from "../lib/marketTypes";

export interface ChartMarker {
  time: number; // unix seconds
  position: "aboveBar" | "belowBar" | "inBar";
  color: string;
  shape: "circle" | "square" | "arrowUp" | "arrowDown";
  text?: string;
}

interface Props {
  candles: OhlcVolumePoint[];
  chartType: MarketChartType;
  /** Changes when symbol/timeframe changes; forces a full setData reset. */
  seriesKey: string;
  height?: number | "fill";
  activeTool?: DrawingTool;
  drawings?: ChartDrawing[];
  markers?: ChartMarker[];
  onAddDrawing?: (drawing: ChartDrawing) => void;
  selectBarMode?: boolean;
  onSelectBar?: (time: number) => void;
}

function toUtc(ts: number): UTCTimestamp {
  return Math.floor(ts) as UTCTimestamp;
}

function toCandle(c: OhlcVolumePoint): CandlestickData<Time> {
  return { time: toUtc(c.time), open: c.open, high: c.high, low: c.low, close: c.close };
}
function toLine(c: OhlcVolumePoint): LineData<Time> {
  return { time: toUtc(c.time), value: c.close };
}
function toBar(c: OhlcVolumePoint): BarData<Time> {
  return { time: toUtc(c.time), open: c.open, high: c.high, low: c.low, close: c.close };
}
function toVolume(c: OhlcVolumePoint): HistogramData<Time> | null {
  if (c.volume == null || !Number.isFinite(c.volume)) return null;
  const up = c.close >= c.open;
  return {
    time: toUtc(c.time),
    value: c.volume,
    color: up ? "rgba(94, 160, 120, 0.45)" : "rgba(208, 112, 104, 0.45)",
  };
}

type MainSeries =
  | ISeriesApi<"Candlestick">
  | ISeriesApi<"Line">
  | ISeriesApi<"Bar">;

function uid(): string {
  return `d_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
}

/**
 * Market price chart. Uses Lightweight Charts v5 directly.
 * - Historical/full loads: series.setData(...)
 * - Incremental latest-bar updates: series.update(...)
 * Never replaces the full dataset on every live tick.
 */
export default function MarketChart({
  candles,
  chartType,
  seriesKey,
  height = 340,
  activeTool = "crosshair",
  drawings = [],
  markers = [],
  onAddDrawing,
  selectBarMode = false,
  onSelectBar,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<MainSeries | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const lastSeriesKeyRef = useRef<string>("");
  const lastChartTypeRef = useRef<MarketChartType | null>(null);
  const lastDataLenRef = useRef<number>(0);
  const lastTimeRef = useRef<number | null>(null);
  const hlinePriceLinesRef = useRef<Map<string, IPriceLine>>(new Map());
  const trendSeriesRef = useRef<Map<string, ISeriesApi<"Line">>>(new Map());
  const pendingTrendRef = useRef<{ time: number; price: number } | null>(null);
  const activeToolRef = useRef<DrawingTool>(activeTool);
  const onAddDrawingRef = useRef(onAddDrawing);
  const selectBarModeRef = useRef(selectBarMode);
  const onSelectBarRef = useRef(onSelectBar);

  useEffect(() => { activeToolRef.current = activeTool; }, [activeTool]);
  useEffect(() => { onAddDrawingRef.current = onAddDrawing; }, [onAddDrawing]);
  useEffect(() => { selectBarModeRef.current = selectBarMode; }, [selectBarMode]);
  useEffect(() => { onSelectBarRef.current = onSelectBar; }, [onSelectBar]);
  useEffect(() => { if (activeTool !== "trendline") pendingTrendRef.current = null; }, [activeTool]);

  // Create chart once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      autoSize: true,
      ...(typeof height === "number" ? { height } : {}),
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#9aa3af",
        fontFamily: '"DM Sans Variable", "DM Sans", system-ui, sans-serif',
        fontSize: 12,
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,0.04)" },
        horzLines: { color: "rgba(255,255,255,0.04)" },
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,0.08)",
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: "rgba(255,255,255,0.08)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 4,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(255,255,255,0.18)", labelBackgroundColor: "#2a3038" },
        horzLine: { color: "rgba(255,255,255,0.18)", labelBackgroundColor: "#2a3038" },
      },
      handleScroll: true,
      handleScale: true,
    });

    chartRef.current = chart;

    const applySize = () => {
      const { width, height: h } = el.getBoundingClientRect();
      if (width > 0 && h > 0) chart.applyOptions({ width: Math.floor(width), height: Math.floor(h) });
    };
    const ro = new ResizeObserver(() => { applySize(); });
    ro.observe(el);
    // Initial sizing: container may already have layout.
    requestAnimationFrame(applySize);
    setTimeout(applySize, 60);

    const onClick = (param: MouseEventParams<Time>) => {
      const tool = activeToolRef.current;
      const main = mainSeriesRef.current;
      if (!main || !param.point) return;
      const time = param.time as unknown as number | undefined;
      if (selectBarModeRef.current && time != null && Number.isFinite(Number(time))) {
        onSelectBarRef.current?.(Number(time));
        return;
      }
      if (tool === "hline") {
        const price = main.coordinateToPrice(param.point.y);
        if (price == null || !Number.isFinite(price)) return;
        onAddDrawingRef.current?.({ id: uid(), type: "hline", price: Number(price) });
      } else if (tool === "trendline") {
        const price = main.coordinateToPrice(param.point.y);
        if (price == null || !Number.isFinite(price) || time == null || !Number.isFinite(Number(time))) return;
        const p = { time: Number(time), price: Number(price) };
        const pending = pendingTrendRef.current;
        if (!pending) {
          pendingTrendRef.current = p;
          return;
        }
        // Ensure two different points
        if (pending.time === p.time && pending.price === p.price) return;
        const start = pending.time <= p.time ? pending : p;
        const end = pending.time <= p.time ? p : pending;
        pendingTrendRef.current = null;
        onAddDrawingRef.current?.({
          id: uid(),
          type: "trendline",
          startTime: start.time,
          startPrice: start.price,
          endTime: end.time,
          endPrice: end.price,
        });
      }
    };
    chart.subscribeClick(onClick);

    return () => {
      ro.disconnect();
      chart.unsubscribeClick(onClick);
      try { markersRef.current?.detach(); } catch { /* ignore */ }
      markersRef.current = null;
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      hlinePriceLinesRef.current.clear();
      trendSeriesRef.current.clear();
      pendingTrendRef.current = null;
      lastSeriesKeyRef.current = "";
      lastChartTypeRef.current = null;
      lastDataLenRef.current = 0;
      lastTimeRef.current = null;
    };
  }, [height]);

  // (Re)create series when chart type changes
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (lastChartTypeRef.current === chartType && mainSeriesRef.current) return;

    // remove old drawings tied to main series / chart
    for (const line of hlinePriceLinesRef.current.values()) {
      try { mainSeriesRef.current?.removePriceLine(line); } catch { /* ignore */ }
    }
    hlinePriceLinesRef.current.clear();
    for (const s of trendSeriesRef.current.values()) {
      try { chart.removeSeries(s); } catch { /* ignore */ }
    }
    trendSeriesRef.current.clear();

    if (mainSeriesRef.current) {
      chart.removeSeries(mainSeriesRef.current);
      mainSeriesRef.current = null;
    }
    if (volumeSeriesRef.current) {
      chart.removeSeries(volumeSeriesRef.current);
      volumeSeriesRef.current = null;
    }

    let main: MainSeries;
    if (chartType === "candlestick") {
      main = chart.addSeries(CandlestickSeries, {
        upColor: "#5ea078",
        downColor: "#d07068",
        wickUpColor: "#5ea078",
        wickDownColor: "#d07068",
        borderVisible: false,
        priceLineVisible: true,
        lastValueVisible: true,
      });
    } else if (chartType === "bar") {
      main = chart.addSeries(BarSeries, {
        upColor: "#5ea078",
        downColor: "#d07068",
        thinBars: false,
        priceLineVisible: true,
        lastValueVisible: true,
      });
    } else {
      main = chart.addSeries(LineSeries, {
        color: "#5b8fd8",
        lineWidth: 2,
        priceLineVisible: true,
        lastValueVisible: true,
        crosshairMarkerVisible: true,
      });
    }

    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "",
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volume.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    mainSeriesRef.current = main;
    volumeSeriesRef.current = volume;
    try { markersRef.current?.detach(); } catch { /* ignore */ }
    markersRef.current = createSeriesMarkers(main, []);
    lastChartTypeRef.current = chartType;
    // Force full data reset on next data effect
    lastSeriesKeyRef.current = "";
    lastDataLenRef.current = 0;
    lastTimeRef.current = null;
  }, [chartType]);

  // Sync data: full reset on seriesKey/type reset, incremental update for latest bar
  useEffect(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    const volume = volumeSeriesRef.current;
    if (!chart || !main || !volume) return;

    const sorted = candles;
    const seriesChanged = seriesKey !== lastSeriesKeyRef.current || lastDataLenRef.current === 0;
    const needsFullReset =
      seriesChanged ||
      sorted.length === 0 ||
      (lastTimeRef.current != null && sorted.length < lastDataLenRef.current);

    if (needsFullReset) {
      if (chartType === "candlestick") {
        (main as ISeriesApi<"Candlestick">).setData(sorted.map(toCandle));
      } else if (chartType === "bar") {
        (main as ISeriesApi<"Bar">).setData(sorted.map(toBar));
      } else {
        (main as ISeriesApi<"Line">).setData(sorted.map(toLine));
      }
      const volData = sorted.map(toVolume).filter((v): v is HistogramData<Time> => v !== null);
      volume.setData(volData);

      lastSeriesKeyRef.current = seriesKey;
      lastDataLenRef.current = sorted.length;
      lastTimeRef.current = sorted.length ? sorted[sorted.length - 1].time : null;

      if (sorted.length > 0) {
        if (seriesChanged) {
          // Initial load: show a readable window (90-120 bars) instead of squeezing everything.
          if (sorted.length > 120) {
            chart.timeScale().setVisibleLogicalRange({ from: sorted.length - 110, to: sorted.length + 8 });
          } else {
            chart.timeScale().fitContent();
          }
        } else if (sorted.length <= 30) {
          chart.timeScale().fitContent();
        }
        // For replay shrink/grow resets, preserve the user's current zoom/scroll position.
      }
      return;
    }

    // Incremental path: only update when the last bar is new or same-time replacement
    const last = sorted[sorted.length - 1];
    const prevLastTime = lastTimeRef.current;
    if (!last) return;

    const isAppend = prevLastTime != null && last.time > prevLastTime && sorted.length >= lastDataLenRef.current;
    const isSameBarUpdate = prevLastTime != null && last.time === prevLastTime;

    if (isAppend || isSameBarUpdate) {
      if (chartType === "candlestick") {
        (main as ISeriesApi<"Candlestick">).update(toCandle(last));
      } else if (chartType === "bar") {
        (main as ISeriesApi<"Bar">).update(toBar(last));
      } else {
        (main as ISeriesApi<"Line">).update(toLine(last));
      }
      const v = toVolume(last);
      if (v) volume.update(v);
      lastDataLenRef.current = sorted.length;
      lastTimeRef.current = last.time;
      return;
    }

    // Fallback: data shape changed unexpectedly (gap/edit/reorder) -> full reset
    if (chartType === "candlestick") {
      (main as ISeriesApi<"Candlestick">).setData(sorted.map(toCandle));
    } else if (chartType === "bar") {
      (main as ISeriesApi<"Bar">).setData(sorted.map(toBar));
    } else {
      (main as ISeriesApi<"Line">).setData(sorted.map(toLine));
    }
    const volData = sorted.map(toVolume).filter((v): v is HistogramData<Time> => v !== null);
    volume.setData(volData);
    lastSeriesKeyRef.current = seriesKey;
    lastDataLenRef.current = sorted.length;
    lastTimeRef.current = last.time;
  }, [candles, chartType, seriesKey]);

  // Render markers
  useEffect(() => {
    const markersApi = markersRef.current;
    if (!markersApi) return;
    const sorted = [...markers]
      .sort((a, b) => a.time - b.time)
      .map((m): SeriesMarker<Time> => ({
        time: toUtc(m.time),
        position: m.position,
        color: m.color,
        shape: m.shape,
        text: m.text,
      }));
    markersApi.setMarkers(sorted);
  }, [markers, chartType, seriesKey]);

  // Render drawings (hline price lines + trendline line series)
  useEffect(() => {
    const chart = chartRef.current;
    const main = mainSeriesRef.current;
    if (!chart || !main) return;

    // Hlines
    const wantedH = new Map(drawings.filter((d) => d.type === "hline").map((d) => [d.id, d]));
    for (const [id, line] of hlinePriceLinesRef.current.entries()) {
      if (!wantedH.has(id)) {
        try { main.removePriceLine(line); } catch { /* ignore */ }
        hlinePriceLinesRef.current.delete(id);
      }
    }
    for (const d of wantedH.values()) {
      if (d.type !== "hline") continue;
      if (hlinePriceLinesRef.current.has(d.id)) continue;
      const line = main.createPriceLine({
        price: d.price,
        color: "#c7a45a",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "H",
      });
      hlinePriceLinesRef.current.set(d.id, line);
    }

    // Trendlines
    const wantedT = new Map(drawings.filter((d) => d.type === "trendline").map((d) => [d.id, d]));
    for (const [id, series] of trendSeriesRef.current.entries()) {
      if (!wantedT.has(id)) {
        try { chart.removeSeries(series); } catch { /* ignore */ }
        trendSeriesRef.current.delete(id);
      }
    }
    for (const d of wantedT.values()) {
      if (d.type !== "trendline") continue;
      if (trendSeriesRef.current.has(d.id)) continue;
      const s = chart.addSeries(LineSeries, {
        color: "#c7a45a",
        lineWidth: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      s.setData([
        { time: toUtc(d.startTime), value: d.startPrice },
        { time: toUtc(d.endTime), value: d.endPrice },
      ]);
      trendSeriesRef.current.set(d.id, s);
    }
  }, [drawings, chartType, seriesKey, candles]);

  const fill = height === "fill";
  return (
    <div
      ref={containerRef}
      className="market-chart-host"
      style={{ width: "100%", height: fill ? "100%" : height, minHeight: fill ? 0 : undefined }}
      aria-label="Market price chart"
      role="img"
    />
  );
}
