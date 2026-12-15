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
import {
  fetchRecentBybitKlines,
  fetchOlderBybitKlines,
  loadPersistedCandles,
  mergeAndPersistLiveBar,
  type BybitKlineCategory,
} from "../lib/bybitMarketAdapter";

export type MarketCategory = "linear" | "spot";

export type MarketSyncStatus = {
  state: "idle" | "hydrating" | "loading" | "live" | "error" | "rate_limited";
  message: string;
  atMs: number | null;
};

function nowMs() { return Date.now(); }

export function useMarketWorkspace() {
  const [marketSymbol, setMarketSymbol] = useState<string>(DEFAULT_MARKET_SYMBOLS[0]);
  const [marketTimeframe, setMarketTimeframe] = useState<MarketTimeframe>("1h");
  const [marketChartType, setMarketChartType] = useState<MarketChartType>("candlestick");
  const [marketCandles, setMarketCandles] = useState<OhlcVolumePoint[]>([]);
  const [marketProviders, setMarketProviders] = useState<ProviderCapability[]>([]);
  const [marketProviderId, setMarketProviderId] = useState<ProviderCapability["id"]>("bybit");
  const [marketProvider, setMarketProvider] = useState<ProviderCapability | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketLoadingOlder, setMarketLoadingOlder] = useState(false);
  const [marketError, setMarketError] = useState<ProviderError | null>(null);
  const [marketFetchedAt, setMarketFetchedAt] = useState<number | null>(null);
  const [marketWarnings, setMarketWarnings] = useState<string[]>([]);
  const [marketSyncStatus, setMarketSyncStatus] = useState<MarketSyncStatus>({ state: "idle", message: "Not loaded.", atMs: null });
  // Optional historical date range (YYYY-MM-DD). Empty = provider default (most recent bars).
  const [rangeStart, setRangeStart] = useState<string>("");
  const [rangeEnd, setRangeEnd] = useState<string>("");
  const [marketCategory, setMarketCategory] = useState<MarketCategory>("linear");
  const [watchlistSymbols, setWatchlistSymbols] = useState<string[]>([...DEFAULT_MARKET_SYMBOLS]);
  const [watchlistOpen, setWatchlistOpen] = useState(true);
  const [activeTool, setActiveTool] = useState<DrawingTool>("crosshair");
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const marketRequestRef = useRef(0);
  const rangeRef = useRef({ rangeStart: "", rangeEnd: "" });
  const activeSeriesRef = useRef({ symbol: DEFAULT_MARKET_SYMBOLS[0] as string, timeframe: "1h" as MarketTimeframe, category: "linear" as MarketCategory, providerId: "bybit" as ProviderCapability["id"] });
  const candlesRef = useRef<OhlcVolumePoint[]>([]);

  useEffect(() => { rangeRef.current = { rangeStart, rangeEnd }; }, [rangeStart, rangeEnd]);
  useEffect(() => { candlesRef.current = marketCandles; }, [marketCandles]);
  useEffect(() => {
    activeSeriesRef.current = { symbol: marketSymbol, timeframe: marketTimeframe, category: marketCategory, providerId: marketProviderId };
  }, [marketSymbol, marketTimeframe, marketCategory, marketProviderId]);

  const desktop = isTauri();
  const marketSeriesKey = `${marketProviderId}|${marketCategory}|${marketSymbol}|${marketTimeframe}|${rangeStart}|${rangeEnd}`;

  useEffect(() => {
    if (!desktop) return;
    void listMarketProviders()
      .then((providers) => {
        setMarketProviders(providers);
        const chosen = providers.find((p) => p.id === marketProviderId) ?? providers.find((p) => p.id === "bybit") ?? providers[0] ?? null;
        setMarketProvider(chosen);
        if (chosen) setMarketProviderId(chosen.id);
      })
      .catch((err) => {
        setMarketError(err as ProviderError);
      });
  }, [desktop]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!marketProviders.length) return;
    const chosen = marketProviders.find((p) => p.id === marketProviderId) ?? null;
    setMarketProvider(chosen);
  }, [marketProviderId, marketProviders]);

  const hydrateFromCache = useCallback((symbol: string, timeframe: MarketTimeframe, category: MarketCategory) => {
    const cached = loadPersistedCandles(category as BybitKlineCategory, symbol, timeframe);
    if (cached.length > 0) {
      setMarketCandles(cached);
      setMarketSyncStatus({ state: "hydrating", message: `Hydrated ${cached.length} cached candles for ${symbol} ${timeframe}. Fetching latest...`, atMs: nowMs() });
      setMarketFetchedAt(nowMs());
      return cached;
    }
    // No cache for this series: clear to empty (correct series reset, not a "single-candle wipe").
    setMarketCandles([]);
    setMarketSyncStatus({ state: "hydrating", message: `No local cache for ${symbol} ${timeframe}. Fetching history...`, atMs: nowMs() });
    return [];
  }, []);

  const loadMarketData = useCallback(async (opts?: { symbol?: string; timeframe?: MarketTimeframe; start?: string; end?: string; category?: MarketCategory; silent?: boolean; preserveOnError?: boolean }) => {
    if (!desktop) {
      setMarketError({ code: "desktop_only", message: "Market data is available in the Yunix desktop app only." });
      return;
    }
    if (!marketProvider) {
      // For bybit we can still work via direct adapter even if provider list failed.
      if (marketProviderId !== "bybit") {
        setMarketError({ code: "provider_unavailable", message: "No market data provider is available." });
        return;
      }
    }
    if (marketProvider && !marketProvider.enabled) {
      setMarketError({
        code: "provider_disabled",
        message: marketProvider.statusReason || "This provider is disabled by the release licensing gate.",
        provider: marketProvider.id,
      });
      return;
    }

    const sym = (opts?.symbol ?? marketSymbol).toUpperCase().trim();
    const tf = opts?.timeframe ?? marketTimeframe;
    const cat = (opts?.category ?? marketCategory) as MarketCategory;
    const rs = opts?.start ?? rangeRef.current.rangeStart;
    const re = opts?.end ?? rangeRef.current.rangeEnd;
    const startTimeUtc = rs ? Math.floor(new Date(`${rs}T00:00:00Z`).getTime() / 1000) : null;
    const endTimeUtc = re ? Math.floor(new Date(`${re}T23:59:59Z`).getTime() / 1000) : null;
    if (startTimeUtc != null && endTimeUtc != null && startTimeUtc > endTimeUtc) {
      setMarketError({ code: "invalid_range", message: "Start date must be before or equal to end date." });
      return;
    }

    const requestId = ++marketRequestRef.current;
    if (!opts?.silent) setMarketLoading(true);
    setMarketError(null);
    setMarketSyncStatus((prev) => ({ state: "loading", message: `Loading ${sym} ${tf} history...`, atMs: nowMs() }));
    console.info("[yunix] loading market data", { provider: marketProviderId, symbol: sym, timeframe: tf, category: cat, startTimeUtc, endTimeUtc });
    try {
      let bars: OhlcVolumePoint[] = [];
      let warnings: string[] = [];

      if (marketProviderId === "bybit") {
        // Use frontend Bybit adapter (REST + local cache + backoff). Never wipe existing history.
        const result = await fetchRecentBybitKlines({ category: cat as BybitKlineCategory, symbol: sym, interval: tf, limit: 1000, force: !opts?.silent });
        bars = result.candles;
        warnings = result.warnings ?? [];

        // Optional date-range filter view (keep full cache, but show filtered when range is set).
        // We still keep the full merged bars in state so live/replay works; range is applied as a view in BacktestPage when needed.
        // If a range is explicitly set, also try to fetch older pages until we cover startTimeUtc (best-effort, capped).
        if (startTimeUtc != null && bars.length > 0) {
          let oldest = bars[0]?.time ?? null;
          let guard = 0;
          let currentBars = bars;
          while (oldest != null && oldest > startTimeUtc && guard < 5) {
            guard += 1;
            const older = await fetchOlderBybitKlines({ category: cat as BybitKlineCategory, symbol: sym, interval: tf, beforeTimeSec: oldest, limit: 1000 });
            currentBars = older.candles;
            const newOldest = currentBars[0]?.time ?? null;
            if (newOldest == null || newOldest >= oldest) break; // no progress
            oldest = newOldest;
          }
          bars = currentBars;
        }
      } else {
        // Non-bybit provider: use tauri backend.
        const series = await fetchHistoricalSeries({
          provider: marketProviderId,
          symbol: sym,
          assetClass: "crypto",
          timeframe: tf,
          startTimeUtc,
          endTimeUtc,
          limit: startTimeUtc != null || endTimeUtc != null ? 1000 : 500,
          category: cat,
        });
        bars = Array.isArray(series.bars) ? series.bars : [];
        warnings = series.warnings ?? [];
      }

      if (requestId !== marketRequestRef.current) return;
      // Never wipe existing history to a single candle / empty on success unless this is truly an empty series.
      if (bars.length > 0) {
        setMarketCandles(bars);
        setMarketFetchedAt(nowMs());
        setMarketWarnings(warnings);
        setMarketSyncStatus({ state: "idle", message: `Loaded ${bars.length} candles for ${sym} ${tf}.`, atMs: nowMs() });
      } else {
        // Keep whatever we already have (cache/hydration). Only show empty-state if we truly have nothing.
        setMarketWarnings(warnings);
        setMarketFetchedAt(nowMs());
        setMarketCandles((prev) => {
          if (prev.length > 0) return prev; // preserve
          return [];
        });
        setMarketError({ code: "empty_data", message: `No candles returned for ${sym} (${tf}). Try a different symbol, timeframe, or date range.` });
        setMarketSyncStatus({ state: "error", message: `No candles returned for ${sym} ${tf}.`, atMs: nowMs() });
      }
      console.info("[yunix] market data loaded", { symbol: sym, timeframe: tf, bars: bars.length });
    } catch (err) {
      if (requestId !== marketRequestRef.current) return;
      const e = err as ProviderError;
      console.error("[yunix] market data load failed", e);
      const msg = e?.message ?? String(err);
      const rateLimited = /rate.?limit|429|10006|too many/i.test(msg) || e?.code === "rate_limited";
      setMarketError(e);
      // CRITICAL: never wipe existing historical bars on error. Preserve cache/current candles.
      setMarketSyncStatus({
        state: rateLimited ? "rate_limited" : "error",
        message: rateLimited
          ? `Rate limited while loading ${sym} ${tf}. Backoff active; keeping cached history.`
          : `Load failed for ${sym} ${tf}: ${msg}. Keeping cached history.`,
        atMs: nowMs(),
      });
      // Do NOT clear candles/warnings here.
    } finally {
      if (requestId === marketRequestRef.current) setMarketLoading(false);
    }
  }, [desktop, marketProvider, marketProviderId, marketSymbol, marketTimeframe, marketCategory]);

  // When series changes, hydrate from local cache FIRST (instant history), then fetch.
  useEffect(() => {
    if (!desktop) return;
    if (marketProvider && !marketProvider.enabled && marketProviderId !== "bybit") return;
    // Hydrate immediately from local daily buckets so UI never flashes empty/single-candle.
    hydrateFromCache(marketSymbol, marketTimeframe, marketCategory);
    void loadMarketData({ symbol: marketSymbol, timeframe: marketTimeframe, category: marketCategory, silent: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop, marketProvider?.enabled, marketProvider?.id, marketProviderId, marketSymbol, marketTimeframe, marketCategory]);

  const loadOlderHistory = useCallback(async () => {
    if (marketProviderId !== "bybit") return;
    const sym = activeSeriesRef.current.symbol;
    const tf = activeSeriesRef.current.timeframe;
    const cat = activeSeriesRef.current.category;
    const current = candlesRef.current;
    if (!current.length) return;
    if (marketLoadingOlder) return;
    const oldest = current[0]?.time;
    if (!Number.isFinite(oldest)) return;
    setMarketLoadingOlder(true);
    setMarketSyncStatus({ state: "loading", message: `Loading older ${sym} ${tf} history...`, atMs: nowMs() });
    try {
      const res = await fetchOlderBybitKlines({ category: cat as BybitKlineCategory, symbol: sym, interval: tf, beforeTimeSec: oldest, limit: 1000 });
      // Only apply if still same series.
      const active = activeSeriesRef.current;
      if (active.symbol !== sym || active.timeframe !== tf || active.category !== cat) return;
      if (res.candles.length > 0) {
        setMarketCandles(res.candles);
        setMarketFetchedAt(res.fetchedAtMs);
        if (res.warnings?.length) setMarketWarnings((prev) => Array.from(new Set([...prev, ...res.warnings])));
        setMarketSyncStatus({ state: "idle", message: `History extended to ${res.candles.length} candles.`, atMs: nowMs() });
      } else {
        setMarketSyncStatus({ state: "idle", message: "No older candles available.", atMs: nowMs() });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const rateLimited = /rate.?limit|429|10006|too many/i.test(msg);
      setMarketSyncStatus({ state: rateLimited ? "rate_limited" : "error", message: rateLimited ? "Rate limited loading older history. Will retry on next scroll." : `Older history load failed: ${msg}`, atMs: nowMs() });
      // preserve candles
    } finally {
      setMarketLoadingOlder(false);
    }
  }, [marketProviderId, marketLoadingOlder]);

  const marketStatusLabel = !desktop
    ? "Desktop only"
    : !marketProvider && marketProviderId !== "bybit"
      ? "No provider"
      : marketProvider && !marketProvider.enabled && marketProviderId !== "bybit"
        ? "Disabled (release gate)"
        : marketLoading
          ? "Loading"
          : marketError && marketCandles.length === 0
            ? "Error"
            : marketCandles.length > 0
              ? "Historical data loaded"
              : "Disconnected";

  const marketStatusState = !desktop || (!marketProvider && marketProviderId !== "bybit") || (marketProvider && !marketProvider.enabled && marketProviderId !== "bybit")
    ? "disconnected"
    : marketError && marketCandles.length === 0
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

  function mergeLiveBar(bar: OhlcVolumePoint) {
    // Only merge if this bar belongs to the active series context (caller ensures this, but be safe).
    setMarketCandles((prev) => {
      const active = activeSeriesRef.current;
      if (active.providerId !== "bybit") {
        // Legacy behavior for non-bybit.
        if (!prev.length) return [bar];
        const last = prev[prev.length - 1];
        if (bar.time === last.time) { const next = prev.slice(); next[next.length - 1] = bar; return next; }
        if (bar.time > last.time) return [...prev, bar].slice(-5000);
        return prev;
      }
      const merged = mergeAndPersistLiveBar(active.category as BybitKlineCategory, active.symbol, active.timeframe, bar, prev);
      if (merged.warning) {
        setMarketWarnings((w) => (w.includes(merged.warning!) ? w : [...w, merged.warning!].slice(-3)));
      }
      return merged.candles;
    });
    setMarketFetchedAt(nowMs());
  }

  function addWatchlistSymbol(symbol: string) {
    const s = symbol.trim().toUpperCase();
    if (!s) return;
    setWatchlistSymbols((prev) => prev.includes(s) ? prev : [...prev, s]);
  }
  function removeWatchlistSymbol(symbol: string) {
    setWatchlistSymbols((prev) => prev.filter((s) => s !== symbol));
  }

  return {
    // data
    marketSymbol, setMarketSymbol,
    marketTimeframe, setMarketTimeframe,
    marketChartType, setMarketChartType,
    marketCandles, setMarketCandles,
    marketProvider,
    marketProviders,
    marketProviderId, setMarketProviderId,
    marketCategory, setMarketCategory,
    marketLoading,
    marketLoadingOlder,
    marketError,
    marketFetchedAt,
    marketWarnings,
    marketSyncStatus,
    rangeStart, setRangeStart,
    rangeEnd, setRangeEnd,
    marketSeriesKey,
    marketStatusLabel,
    marketStatusState,
    desktop,
    loadMarketData,
    loadOlderHistory,
    mergeLiveBar,
    // workspace ui
    watchlistSymbols, addWatchlistSymbol, removeWatchlistSymbol,
    watchlistOpen, setWatchlistOpen,
    activeTool, setActiveTool,
    drawings, addDrawing, removeDrawing, clearDrawings,
  };
}

export type MarketWorkspace = ReturnType<typeof useMarketWorkspace>;
