import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { fetchHistoricalSeries, listMarketProviders } from "../lib/marketApi";
import {
  DEFAULT_MARKET_SYMBOLS,
  type ChartDrawing,
  type DrawingTool,
  type MarketChartType,
  type MarketTimeframe,
  type OhlcVolumePoint,
  type ProviderCapability,
  type ProviderError,
} from "../lib/marketTypes";

export function useMarketWorkspace() {
  const [marketSymbol, setMarketSymbol] = useState<string>(DEFAULT_MARKET_SYMBOLS[0]);
  const [marketTimeframe, setMarketTimeframe] = useState<MarketTimeframe>("1h");
  const [marketChartType, setMarketChartType] = useState<MarketChartType>("candlestick");
  const [marketCandles, setMarketCandles] = useState<OhlcVolumePoint[]>([]);
  const [marketProvider, setMarketProvider] = useState<ProviderCapability | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState<ProviderError | null>(null);
  const [marketFetchedAt, setMarketFetchedAt] = useState<number | null>(null);
  const [marketWarnings, setMarketWarnings] = useState<string[]>([]);
  // Optional historical date range (YYYY-MM-DD). Empty = provider default (most recent bars).
  const [rangeStart, setRangeStart] = useState<string>("");
  const [rangeEnd, setRangeEnd] = useState<string>("");
  const [watchlistOpen, setWatchlistOpen] = useState(true);
  const [activeTool, setActiveTool] = useState<DrawingTool>("crosshair");
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const marketRequestRef = useRef(0);
  const rangeRef = useRef({ rangeStart: "", rangeEnd: "" });

  useEffect(() => { rangeRef.current = { rangeStart, rangeEnd }; }, [rangeStart, rangeEnd]);

  const desktop = isTauri();
  const marketSeriesKey = `${marketSymbol}|${marketTimeframe}|${rangeStart}|${rangeEnd}`;

  useEffect(() => {
    if (!desktop) return;
    void listMarketProviders()
      .then((providers) => {
        const binance = providers.find((p) => p.id === "binance") ?? providers[0] ?? null;
        setMarketProvider(binance);
      })
      .catch((err) => {
        setMarketError(err as ProviderError);
      });
  }, [desktop]);

  const loadMarketData = useCallback(async (opts?: { symbol?: string; timeframe?: MarketTimeframe; start?: string; end?: string }) => {
    if (!desktop) {
      setMarketError({ code: "desktop_only", message: "Market data is available in the Yunix desktop app only." });
      return;
    }
    if (!marketProvider) {
      setMarketError({ code: "provider_unavailable", message: "No market data provider is available." });
      return;
    }
    if (!marketProvider.enabled) {
      setMarketError({
        code: "provider_disabled",
        message: marketProvider.statusReason || "This provider is disabled by the release licensing gate.",
        provider: marketProvider.id,
      });
      return;
    }

    const sym = opts?.symbol ?? marketSymbol;
    const tf = opts?.timeframe ?? marketTimeframe;
    const rs = opts?.start ?? rangeRef.current.rangeStart;
    const re = opts?.end ?? rangeRef.current.rangeEnd;
    const startTimeUtc = rs ? Math.floor(new Date(`${rs}T00:00:00Z`).getTime() / 1000) : null;
    const endTimeUtc = re ? Math.floor(new Date(`${re}T23:59:59Z`).getTime() / 1000) : null;
    if (startTimeUtc != null && endTimeUtc != null && startTimeUtc > endTimeUtc) {
      setMarketError({ code: "invalid_range", message: "Start date must be before or equal to end date." });
      return;
    }

    const requestId = ++marketRequestRef.current;
    setMarketLoading(true);
    setMarketError(null);
    console.info("[yunix] loading market data", { provider: "binance", symbol: sym, timeframe: tf, startTimeUtc, endTimeUtc });
    try {
      const series = await fetchHistoricalSeries({
        provider: "binance",
        symbol: sym,
        assetClass: "crypto",
        timeframe: tf,
        startTimeUtc,
        endTimeUtc,
        limit: startTimeUtc != null || endTimeUtc != null ? 1000 : 500,
      });
      if (requestId !== marketRequestRef.current) return;
      const bars = Array.isArray(series.bars) ? series.bars : [];
      setMarketCandles(bars);
      setMarketFetchedAt(series.fetchedAtMs ?? Date.now());
      setMarketWarnings(series.warnings ?? []);
      if (bars.length === 0) {
        setMarketError({ code: "empty_data", message: `No candles returned for ${sym} (${tf}). Try a different symbol, timeframe, or date range.` });
      }
      console.info("[yunix] market data loaded", { symbol: sym, timeframe: tf, bars: bars.length, source: series.sourceLabel });
    } catch (err) {
      if (requestId !== marketRequestRef.current) return;
      const e = err as ProviderError;
      console.error("[yunix] market data load failed", e);
      setMarketError(e);
      setMarketCandles([]);
      setMarketWarnings([]);
    } finally {
      if (requestId === marketRequestRef.current) setMarketLoading(false);
    }
  }, [desktop, marketProvider, marketSymbol, marketTimeframe]);

  // Auto-load when provider becomes ready, and when symbol/timeframe change.
  // Date range is applied when the user clicks Load (avoids refetch on every keystroke).
  useEffect(() => {
    if (!desktop || !marketProvider?.enabled) return;
    void loadMarketData();
  }, [desktop, marketProvider?.enabled, marketSymbol, marketTimeframe]); // eslint-disable-line react-hooks/exhaustive-deps

  const marketStatusLabel = !desktop
    ? "Desktop only"
    : !marketProvider
      ? "No provider"
      : !marketProvider.enabled
        ? "Disabled (release gate)"
        : marketLoading
          ? "Loading"
          : marketError
            ? "Error"
            : marketCandles.length > 0
              ? "Historical data loaded"
              : "Disconnected";

  const marketStatusState = !desktop || !marketProvider || !marketProvider.enabled
    ? "disconnected"
    : marketError
      ? "error"
      : marketCandles.length > 0 && !marketLoading
        ? "connected"
        : "disconnected";

  function addDrawing(drawing: ChartDrawing) {
    setDrawings((prev) => [...prev, drawing]);
  }
  function removeDrawing(id: string) {
    setDrawings((prev) => prev.filter((d) => d.id !== id));
  }
  function clearDrawings() {
    setDrawings([]);
  }

  return {
    // data
    marketSymbol, setMarketSymbol,
    marketTimeframe, setMarketTimeframe,
    marketChartType, setMarketChartType,
    marketCandles,
    marketProvider,
    marketLoading,
    marketError,
    marketFetchedAt,
    marketWarnings,
    rangeStart, setRangeStart,
    rangeEnd, setRangeEnd,
    marketSeriesKey,
    marketStatusLabel,
    marketStatusState,
    desktop,
    loadMarketData,
    // workspace ui
    watchlistOpen, setWatchlistOpen,
    activeTool, setActiveTool,
    drawings, addDrawing, removeDrawing, clearDrawings,
  };
}

export type MarketWorkspace = ReturnType<typeof useMarketWorkspace>;
