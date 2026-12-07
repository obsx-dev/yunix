import React, { useEffect, useMemo, useRef, useState } from "react";
import ChartsToolbar from "../components/charts/ChartsToolbar";
import ChartsLeftTools from "../components/charts/ChartsLeftTools";
import ChartsWatchlist from "../components/charts/ChartsWatchlist";
import MarketChart, { type ChartMarker } from "../components/MarketChart";
import { DEFAULT_MARKET_SYMBOLS, TIMEFRAME_OPTIONS } from "../lib/marketTypes";
import type { MarketWorkspace } from "../hooks/useMarketWorkspace";
import type { LocalDoc } from "../hooks/useLocalData";

type SimDirection = "long" | "short";

interface SimTrade {
  id: string;
  symbol: string;
  timeframe: string;
  direction: SimDirection;
  entryPrice: number;
  exitPrice: number | null;
  size: number;
  stopLoss: number | null;
  takeProfit: number | null;
  fees: number;
  pnl: number | null;
  setup: string;
  notes: string;
  openedAt: string; // ISO
  closedAt: string | null;
  status: "open" | "closed";
}

interface BacktestSession {
  id: string;
  name: string;
  symbol: string;
  timeframe: string;
  startingBalance: number;
  riskPerTradePct: number;
  notes: string;
  trades: SimTrade[];
  createdAt: number;
  updatedAt: number;
}

interface Props {
  market: MarketWorkspace;
  localDoc: LocalDoc | null;
  onSaveDoc: (doc: LocalDoc) => Promise<void>;
  canPersist: boolean;
  saving: boolean;
}

const SPEEDS = [0.5, 1, 2, 4, 8, 16] as const;

function uid(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
}
function round2(n: number): number { return Number(n.toFixed(2)); }
function toNum(v: string): number | null { const t = v.trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : null; }
function computePnl(direction: SimDirection, entry: number, exit: number, size: number, fees: number): number {
  const raw = direction === "long" ? (exit - entry) * size : (entry - exit) * size;
  return round2(raw - fees);
}
function fmtMoney(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "-";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function fmtNum(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "-";
  return n.toLocaleString(undefined, { maximumFractionDigits: 8 });
}
function fmtTs(sec: number | null): string {
  if (sec == null) return "-";
  try { return new Date(sec * 1000).toLocaleString(); } catch { return String(sec); }
}

function normalizeSession(raw: unknown): BacktestSession | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string") return null;
  const tradesRaw = Array.isArray(r.trades) ? r.trades : [];
  const trades: SimTrade[] = tradesRaw
    .filter((t): t is Record<string, unknown> => !!t && typeof t === "object" && typeof (t as Record<string, unknown>).id === "string")
    .map((t) => {
      const direction: SimDirection = t.direction === "short" ? "short" : "long";
      const status: "open" | "closed" = t.status === "open" ? "open" : "closed";
      const entryPrice = Number(t.entryPrice) || 0;
      const exitPrice = t.exitPrice == null ? null : Number(t.exitPrice);
      const size = Number(t.size) || 0;
      const fees = Number(t.fees) || 0;
      const pnl = t.pnl == null ? (status === "closed" && exitPrice != null ? computePnl(direction, entryPrice, exitPrice, size, fees) : null) : Number(t.pnl);
      return {
        id: String(t.id),
        symbol: String(t.symbol ?? ""),
        timeframe: String(t.timeframe ?? ""),
        direction,
        entryPrice,
        exitPrice,
        size,
        stopLoss: t.stopLoss == null ? null : Number(t.stopLoss),
        takeProfit: t.takeProfit == null ? null : Number(t.takeProfit),
        fees,
        pnl,
        setup: String(t.setup ?? ""),
        notes: String(t.notes ?? ""),
        openedAt: String(t.openedAt ?? new Date().toISOString()),
        closedAt: t.closedAt == null ? null : String(t.closedAt),
        status,
      };
    });
  return {
    id: String(r.id),
    name: String(r.name ?? "Backtest session"),
    symbol: String(r.symbol ?? ""),
    timeframe: String(r.timeframe ?? ""),
    startingBalance: Number(r.startingBalance) || 10000,
    riskPerTradePct: Number(r.riskPerTradePct) || 1,
    notes: String(r.notes ?? ""),
    trades,
    createdAt: Number(r.createdAt) || Date.now(),
    updatedAt: Number(r.updatedAt) || Date.now(),
  };
}

function loadSessions(doc: LocalDoc | null): BacktestSession[] {
  const raw = (doc?.settings as Record<string, unknown> | undefined)?.backtestSessions;
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeSession).filter((s): s is BacktestSession => s !== null);
}
function upsertSessions(doc: LocalDoc | null, sessions: BacktestSession[]): LocalDoc {
  const now = Date.now();
  const base: LocalDoc = doc ?? { schema_version: 1, trades: [], settings: {}, metadata: { created_at: now, updated_at: now } };
  return {
    ...base,
    schema_version: 1,
    settings: { ...(base.settings ?? {}), backtestSessions: sessions },
    metadata: { created_at: base.metadata?.created_at ?? now, updated_at: now },
  };
}

function calcStats(trades: SimTrade[], startingBalance: number) {
  let equity = startingBalance; let peak = startingBalance; let maxDrawdown = 0; let maxDrawdownPct = 0;
  let grossProfit = 0; let grossLoss = 0; let wins = 0; let losses = 0; let breakeven = 0;
  const curve: { i: number; equity: number }[] = [{ i: 0, equity: startingBalance }];
  const closed = trades.filter((t) => t.status === "closed" && t.pnl != null);
  closed.forEach((t, idx) => {
    const pnl = t.pnl ?? 0;
    equity = round2(equity + pnl);
    if (pnl > 0) { wins++; grossProfit += pnl; } else if (pnl < 0) { losses++; grossLoss += pnl; } else { breakeven++; }
    if (equity > peak) peak = equity;
    const dd = peak - equity; const ddPct = peak > 0 ? (dd / peak) * 100 : 0;
    if (dd > maxDrawdown) maxDrawdown = dd; if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    curve.push({ i: idx + 1, equity });
  });
  const total = closed.length;
  const netPnl = round2(equity - startingBalance);
  const profitFactor = grossLoss < 0 ? Number((grossProfit / Math.abs(grossLoss)).toFixed(2)) : (grossProfit > 0 ? null : null);
  const winRate = total > 0 ? Number(((wins / total) * 100).toFixed(2)) : 0;
  const avgWin = wins > 0 ? round2(grossProfit / wins) : 0;
  const avgLoss = losses > 0 ? round2(grossLoss / losses) : 0;
  const expectancy = total > 0 ? round2(netPnl / total) : 0;
  const openCount = trades.filter((t) => t.status === "open").length;
  return { total, wins, losses, breakeven, winRate, netPnl, grossProfit: round2(grossProfit), grossLoss: round2(grossLoss), profitFactor, avgWin, avgLoss, expectancy, maxDrawdown: round2(maxDrawdown), maxDrawdownPct: round2(maxDrawdownPct), finalBalance: round2(equity), curve, openCount };
}

function EquityCurve({ curve }: { curve: { i: number; equity: number }[] }) {
  if (curve.length < 2) return <div className="muted">No closed trades yet. The equity curve will appear after you close a simulated trade.</div>;
  const w = 640; const h = 150; const pad = 12;
  const ys = curve.map((p) => p.equity); const minY = Math.min(...ys); const maxY = Math.max(...ys); const span = maxY - minY || 1;
  const x = (i: number) => pad + (i / (curve.length - 1)) * (w - pad * 2);
  const y = (v: number) => h - pad - ((v - minY) / span) * (h - pad * 2);
  const d = curve.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.equity).toFixed(1)}`).join(" ");
  const up = curve[curve.length - 1].equity >= curve[0].equity;
  const color = up ? "#5ea078" : "#d07068";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="150" role="img" aria-label="Equity curve">
      <line x1={pad} x2={w - pad} y1={y(curve[0].equity)} y2={y(curve[0].equity)} stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" />
      {curve.map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.equity)} r="2.5" fill={color} />)}
    </svg>
  );
}

export default function BacktestPage({ market, localDoc, onSaveDoc, canPersist, saving }: Props) {
  const {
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
    watchlistOpen, setWatchlistOpen,
    activeTool, setActiveTool,
    drawings, addDrawing, clearDrawings,
  } = market;

  const [sessions, setSessions] = useState<BacktestSession[]>(() => loadSessions(localDoc));
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<"session" | "history" | "performance">("session");

  // Replay state
  const [replayIndex, setReplayIndex] = useState<number>(-1);
  const [replaying, setReplaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const timerRef = useRef<number | null>(null);

  // Manual trade form
  const [dir, setDir] = useState<SimDirection>("long");
  const [entry, setEntry] = useState("");
  const [exit, setExit] = useState("");
  const [size, setSize] = useState("1");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [fees, setFees] = useState("0");
  const [setup, setSetup] = useState("");
  const [tNotes, setTNotes] = useState("");
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);

  // Load sessions from doc once/when doc arrives (do not overwrite local edits)
  useEffect(() => {
    const loaded = loadSessions(localDoc);
    setSessions((prev) => (prev.length === 0 ? loaded : prev));
     
  }, [localDoc]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null;
  useEffect(() => {
    if (!activeSessionId && sessions.length > 0) setActiveSessionId(sessions[0].id);
  }, [activeSessionId, sessions]);

  // Reset replay when data series changes
  useEffect(() => {
    setReplaying(false);
    if (timerRef.current) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    setReplayIndex(marketCandles.length > 0 ? marketCandles.length - 1 : -1);
  }, [marketSeriesKey, marketCandles.length]);

  // Playback loop (no leaked intervals)
  useEffect(() => {
    if (!replaying) return;
    if (marketCandles.length === 0) { setReplaying(false); return; }
    if (replayIndex >= marketCandles.length - 1) { setReplaying(false); return; }
    const ms = Math.max(50, Math.round(1000 / speed));
    timerRef.current = window.setTimeout(() => {
      setReplayIndex((i) => {
        const next = Math.min(i + 1, marketCandles.length - 1);
        if (next >= marketCandles.length - 1) setReplaying(false);
        return next;
      });
    }, ms);
    return () => { if (timerRef.current) { window.clearTimeout(timerRef.current); timerRef.current = null; } };
  }, [replaying, replayIndex, speed, marketCandles.length]);

  const visibleCandles = useMemo(() => {
    if (marketCandles.length === 0) return [];
    const idx = Math.max(0, Math.min(replayIndex, marketCandles.length - 1));
    return marketCandles.slice(0, idx + 1);
  }, [marketCandles, replayIndex]);

  const currentCandle = visibleCandles.length > 0 ? visibleCandles[visibleCandles.length - 1] : null;
  const currentPrice = currentCandle?.close ?? null;
  const currentTime = currentCandle?.time ?? null;

  // Keep entry/exit defaults in sync with replay position (only when empty)
  useEffect(() => {
    if (currentPrice != null && !entry) setEntry(String(currentPrice));
  }, [currentPrice]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = useMemo(() => calcStats(activeSession?.trades ?? [], activeSession?.startingBalance ?? 10000), [activeSession]);
  const selectedTrade = activeSession?.trades.find((t) => t.id === selectedTradeId) ?? null;
  const openTrade = (activeSession?.trades ?? []).find((t) => t.status === "open") ?? null;

  const persistSessions = async (next: BacktestSession[]) => {
    setSessions(next);
    if (!canPersist) return;
    const nextDoc = upsertSessions(localDoc, next);
    await onSaveDoc(nextDoc);
  };

  const createSession = async () => {
    const s: BacktestSession = {
      id: uid("bt"),
      name: `Backtest ${sessions.length + 1} - ${marketSymbol} ${marketTimeframe}`,
      symbol: marketSymbol,
      timeframe: marketTimeframe,
      startingBalance: 10000,
      riskPerTradePct: 1,
      notes: "",
      trades: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const next = [s, ...sessions];
    await persistSessions(next);
    setActiveSessionId(s.id);
    setSelectedTradeId(null);
    setNotice("New backtest session created. No trades recorded yet.");
  };

  const updateSessionLocal = (patch: Partial<BacktestSession>) => {
    if (!activeSession) return;
    setSessions((prev) => prev.map((s) => s.id === activeSession.id ? { ...s, ...patch, updatedAt: Date.now() } : s));
  };
  const saveSession = async () => {
    if (!activeSession) return;
    await persistSessions(sessions);
    setNotice("Backtest session saved.");
  };
  const deleteSession = async (id: string) => {
    if (!window.confirm("Delete this backtest session and its simulated trades?")) return;
    const next = sessions.filter((s) => s.id !== id);
    await persistSessions(next);
    if (activeSessionId === id) setActiveSessionId(next[0]?.id ?? null);
  };

  const addTrade = async (status: "open" | "closed") => {
    if (!activeSession) { setNotice("Create a backtest session first."); return; }
    const entryN = toNum(entry);
    const sizeN = toNum(size);
    const feesN = toNum(fees) ?? 0;
    const exitN = toNum(exit);
    if (entryN == null || sizeN == null) { setNotice("Entry and size are required."); return; }
    if (status === "closed" && exitN == null) { setNotice("Exit price is required to record a closed trade."); return; }
    const pnl = status === "closed" && exitN != null ? computePnl(dir, entryN, exitN, sizeN, feesN) : null;
    const t: SimTrade = {
      id: uid("sim"),
      symbol: marketSymbol,
      timeframe: marketTimeframe,
      direction: dir,
      entryPrice: entryN,
      exitPrice: status === "closed" ? exitN : null,
      size: sizeN,
      stopLoss: toNum(sl),
      takeProfit: toNum(tp),
      fees: feesN,
      pnl,
      setup: setup.trim(),
      notes: tNotes.trim(),
      openedAt: currentTime ? new Date(currentTime * 1000).toISOString() : new Date().toISOString(),
      closedAt: status === "closed" ? (currentTime ? new Date(currentTime * 1000).toISOString() : new Date().toISOString()) : null,
      status,
    };
    const next = sessions.map((s) => s.id === activeSession.id ? { ...s, trades: [...s.trades, t], updatedAt: Date.now() } : s);
    await persistSessions(next);
    setSelectedTradeId(t.id);
    setNotice(status === "open" ? "Open simulated trade recorded at the current replay position." : "Closed simulated trade recorded.");
    if (status === "closed") { setExit(""); setSetup(""); setTNotes(""); }
  };

  const closeOpenTrade = async () => {
    if (!activeSession || !openTrade) { setNotice("No open trade to close."); return; }
    const exitN = toNum(exit) ?? currentPrice;
    if (exitN == null) { setNotice("Exit price is required."); return; }
    const pnl = computePnl(openTrade.direction, openTrade.entryPrice, exitN, openTrade.size, openTrade.fees);
    const next = sessions.map((s) => s.id === activeSession.id ? {
      ...s,
      trades: s.trades.map((t) => t.id === openTrade.id ? { ...t, status: "closed" as const, exitPrice: exitN, pnl, closedAt: currentTime ? new Date(currentTime * 1000).toISOString() : new Date().toISOString() } : t),
      updatedAt: Date.now(),
    } : s);
    await persistSessions(next);
    setSelectedTradeId(openTrade.id);
    setNotice(`Trade closed at ${fmtNum(exitN)}. P&L ${fmtMoney(pnl)}.`);
    setExit("");
  };

  const deleteTrade = async (tradeId: string) => {
    if (!activeSession) return;
    const next = sessions.map((s) => s.id === activeSession.id ? { ...s, trades: s.trades.filter((t) => t.id !== tradeId), updatedAt: Date.now() } : s);
    await persistSessions(next);
    if (selectedTradeId === tradeId) setSelectedTradeId(null);
  };

  const goToStart = () => { setReplaying(false); setReplayIndex(marketCandles.length > 0 ? 0 : -1); };
  const goToEnd = () => { setReplaying(false); setReplayIndex(marketCandles.length > 0 ? marketCandles.length - 1 : -1); };
  const stepBack = () => { setReplaying(false); setReplayIndex((i) => Math.max(0, i - 1)); };
  const stepForward = () => { setReplaying(false); setReplayIndex((i) => Math.min(marketCandles.length - 1, i + 1)); };
  const togglePlay = () => {
    if (marketCandles.length === 0) return;
    if (replayIndex >= marketCandles.length - 1) setReplayIndex(0);
    setReplaying((p) => !p);
  };

  const hasVolume = visibleCandles.some((c) => c.volume != null && Number.isFinite(c.volume));
  const canLoad = desktop && !!marketProvider?.enabled;

  // Markers for trades (only those whose time is visible in replay)
  const markers: ChartMarker[] = useMemo(() => {
    const list: ChartMarker[] = [];
    const visibleMax = currentTime ?? Infinity;
    const trades = activeSession?.trades ?? [];
    for (const t of trades) {
      const openTs = Math.floor(new Date(t.openedAt).getTime() / 1000);
      if (openTs <= visibleMax) {
        const isLong = t.direction === "long";
        list.push({ time: openTs, position: isLong ? "belowBar" : "aboveBar", color: isLong ? "#5ea078" : "#d07068", shape: isLong ? "arrowUp" : "arrowDown", text: `${isLong ? "B" : "S"}` });
      }
      if (t.status === "closed" && t.closedAt) {
        const closeTs = Math.floor(new Date(t.closedAt).getTime() / 1000);
        if (closeTs <= visibleMax) {
          list.push({ time: closeTs, position: t.direction === "long" ? "aboveBar" : "belowBar", color: (t.pnl ?? 0) >= 0 ? "#5ea078" : "#d07068", shape: "circle", text: fmtMoney(t.pnl) });
        }
      }
    }
    return list;
  }, [activeSession, currentTime]);

  const overlayDrawings = useMemo(() => {
    const base = [...drawings];
    const t = selectedTrade ?? openTrade;
    if (t?.stopLoss != null) base.push({ id: "__sl", type: "hline", price: t.stopLoss });
    if (t?.takeProfit != null) base.push({ id: "__tp", type: "hline", price: t.takeProfit });
    if (t) base.push({ id: "__entry", type: "hline", price: t.entryPrice });
    return base;
  }, [drawings, selectedTrade, openTrade]);

  const replayProgress = marketCandles.length > 0 && replayIndex >= 0 ? `${replayIndex + 1} / ${marketCandles.length}` : "-";

  return (
    <div className="page charts-page">
      <div className="charts-shell">
        <div className="charts-page-head">
          <div>
            <h1 className="page-title">Backtest</h1>
            <p className="page-sub">Historical replay and manual trade simulation. Load real market data, replay candles, and record your own trades.</p>
          </div>
        </div>

        <ChartsToolbar
          symbols={DEFAULT_MARKET_SYMBOLS}
          symbol={marketSymbol}
          onSymbolChange={setMarketSymbol}
          timeframe={marketTimeframe}
          onTimeframeChange={setMarketTimeframe}
          chartType={marketChartType}
          onChartTypeChange={setMarketChartType}
          rangeStart={rangeStart}
          rangeEnd={rangeEnd}
          onRangeStartChange={setRangeStart}
          onRangeEndChange={setRangeEnd}
          provider={marketProvider}
          statusLabel={marketStatusLabel}
          statusState={marketStatusState}
          watchlistOpen={watchlistOpen}
          onToggleWatchlist={() => setWatchlistOpen((v) => !v)}
          onLoad={() => { void loadMarketData(); }}
          loading={marketLoading}
          canLoad={canLoad}
        />

        <div className="backtest-replay-bar" aria-label="Replay controls">
          <div className="backtest-replay-left">
            <button type="button" className="btn btn-sm" onClick={goToStart} disabled={marketCandles.length === 0}>Start</button>
            <button type="button" className="btn btn-sm" onClick={stepBack} disabled={marketCandles.length === 0 || replayIndex <= 0}>Step back</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={togglePlay} disabled={marketCandles.length === 0}>
              {replaying ? "Pause" : "Play"}
            </button>
            <button type="button" className="btn btn-sm" onClick={stepForward} disabled={marketCandles.length === 0 || replayIndex >= marketCandles.length - 1}>Step forward</button>
            <button type="button" className="btn btn-sm" onClick={goToEnd} disabled={marketCandles.length === 0}>End</button>
            <span className="backtest-replay-label">Speed</span>
            <select className="input market-select" value={String(speed)} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed" style={{ width: 84 }}>
              {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
            </select>
          </div>
          <div className="backtest-replay-right">
            <span className="backtest-replay-label">Replay time</span>
            <span className="backtest-replay-time">{fmtTs(currentTime)}</span>
            <span className="backtest-replay-label">Progress</span>
            <span className="backtest-replay-time" style={{ minWidth: 90 }}>{replayProgress}</span>
          </div>
        </div>

        {marketProvider && !marketProvider.enabled ? (
          <div className="notice notice-warn" role="status">
            <span><span className="notice-strong">Release licensing gate active</span><br />{marketProvider.statusReason ?? "This provider is disabled until licensing is confirmed."}</span>
          </div>
        ) : null}
        {marketError ? (
          <div className="notice notice-error" role="alert">
            <span>
              <span className="notice-strong">Market data error ({marketError.code})</span><br />
              {marketError.message}
              {marketError.retryAfterMs ? ` Retry after ${Math.ceil(marketError.retryAfterMs / 1000)}s.` : ""}
              {" "}
              <button type="button" className="btn btn-sm" style={{ marginLeft: 8 }} onClick={() => void loadMarketData()} disabled={marketLoading || !canLoad}>Retry</button>
            </span>
          </div>
        ) : null}
        {marketWarnings.length > 0 ? <div className="notice notice-warn" role="status"><span>{marketWarnings.join(" ")}</span></div> : null}
        {notice ? <div className="notice notice-info" role="status"><span>{notice}</span></div> : null}

        <div className={`charts-workspace${watchlistOpen ? "" : " watchlist-closed"}`}>
          <ChartsLeftTools activeTool={activeTool} onSelectTool={setActiveTool} onClear={clearDrawings} drawingCount={drawings.length} />
          <div className="charts-main">
            <div className="charts-main-meta">
              <span className="charts-main-symbol">{marketSymbol}</span>
              <span className="charts-main-sub">
                {TIMEFRAME_OPTIONS.find((t) => t.value === marketTimeframe)?.label ?? marketTimeframe}
                {" · "}{marketProvider?.displayName ?? "No provider"}
                {" · "}{marketFetchedAt ? `Loaded ${new Date(marketFetchedAt).toLocaleString()}` : "Not loaded"}
                {" · "}{visibleCandles.length} / {marketCandles.length} candles visible
              </span>
            </div>
            <div className="charts-chart-frame">
              {visibleCandles.length === 0 ? (
                <div className="market-chart-empty">
                  <div className="market-chart-empty-title">
                    {!desktop ? "Desktop app required"
                      : !marketProvider?.enabled ? "Market provider disabled"
                      : marketLoading ? "Loading historical candles..."
                      : marketError ? "Could not load market data"
                      : "No historical data loaded"}
                  </div>
                  <div className="market-chart-empty-sub">
                    {!desktop ? "Open the Yunix desktop app to load market data."
                      : !marketProvider?.enabled ? (marketProvider?.statusReason ?? "Provider disabled by release gate.")
                      : marketLoading ? "Fetching real historical candles from the configured provider."
                      : "Select symbol/timeframe and click Load data. Use a UTC date range if needed. No synthetic candles are shown."}
                  </div>
                  {canLoad && !marketLoading ? <button type="button" className="btn btn-primary" style={{ marginTop: 12, pointerEvents: "auto" }} onClick={() => void loadMarketData()}>Load historical data</button> : null}
                </div>
              ) : null}
              <MarketChart
                candles={visibleCandles}
                chartType={marketChartType}
                seriesKey={marketSeriesKey}
                height="fill"
                activeTool={activeTool}
                drawings={overlayDrawings}
                markers={markers}
                onAddDrawing={addDrawing}
              />
            </div>
            <div className="charts-bottom-bar">
              <span>{hasVolume ? "Volume: shown" : "Volume: not available"}</span>
              <span>Replay: {replaying ? `Playing ${speed}x` : "Paused"} · {replayProgress}</span>
              <span>{currentPrice != null ? `Price ${fmtNum(currentPrice)}` : "No price"}</span>
            </div>
          </div>
          {watchlistOpen ? <ChartsWatchlist symbols={DEFAULT_MARKET_SYMBOLS} selected={marketSymbol} onSelect={setMarketSymbol} /> : null}
        </div>

        <div className="backtest-stats-grid">
          {[
            ["Net P&L", fmtMoney(stats.netPnl)],
            ["Win rate", `${stats.winRate}%`],
            ["Closed trades", String(stats.total)],
            ["Open trades", String(stats.openCount)],
            ["Max drawdown", `${fmtMoney(-stats.maxDrawdown)} (${stats.maxDrawdownPct}%)`],
            ["Balance", stats.finalBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })],
          ].map(([k, v]) => (
            <div key={k} className="backtest-stat">
              <div className="backtest-stat-label">{k}</div>
              <div className="backtest-stat-value">{v}</div>
            </div>
          ))}
        </div>

        <div className="backtest-panels">
          <div className="backtest-panel">
            <div className="backtest-panel-head">
              <div>
                <div className="backtest-panel-title">Manual trade simulation</div>
                <div className="card-meta">Trades are recorded only when you click a trade action. Uses the current replay candle/time.</div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="btn btn-sm" onClick={() => void createSession()} disabled={saving}>New session</button>
                {activeSession ? <button type="button" className="btn btn-sm" onClick={() => void saveSession()} disabled={saving || !canPersist}>Save</button> : null}
                {activeSession ? <button type="button" className="btn btn-sm btn-danger btn-quiet" onClick={() => void deleteSession(activeSession.id)} disabled={saving}>Delete</button> : null}
              </div>
            </div>

            {!activeSession ? (
              <div className="empty-row">No backtest session. Create one to start manual replay trading.</div>
            ) : (
              <>
                <div className="form-grid" style={{ marginBottom: 10 }}>
                  <label className="field" style={{ gridColumn: "span 2" }}>
                    <span className="field-label">Session</span>
                    <select className="input" value={activeSession.id} onChange={(e) => setActiveSessionId(e.target.value)}>
                      {sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span className="field-label">Starting balance</span>
                    <input type="number" className="input" value={activeSession.startingBalance} onChange={(e) => updateSessionLocal({ startingBalance: toNum(e.target.value) ?? 0 })} />
                  </label>
                  <label className="field">
                    <span className="field-label">Risk %</span>
                    <input type="number" step="0.1" className="input" value={activeSession.riskPerTradePct} onChange={(e) => updateSessionLocal({ riskPerTradePct: toNum(e.target.value) ?? 0 })} />
                  </label>
                </div>

                <div className="form-grid">
                  <label className="field"><span className="field-label">Direction</span>
                    <select className="input" value={dir} onChange={(e) => setDir(e.target.value as SimDirection)}>
                      <option value="long">Long</option><option value="short">Short</option>
                    </select>
                  </label>
                  <label className="field"><span className="field-label">Entry</span><input type="number" step="any" className="input" value={entry} onChange={(e) => setEntry(e.target.value)} placeholder={currentPrice != null ? String(currentPrice) : ""} /></label>
                  <label className="field"><span className="field-label">Exit</span><input type="number" step="any" className="input" value={exit} onChange={(e) => setExit(e.target.value)} placeholder={currentPrice != null ? String(currentPrice) : ""} /></label>
                  <label className="field"><span className="field-label">Size</span><input type="number" step="any" className="input" value={size} onChange={(e) => setSize(e.target.value)} /></label>
                  <label className="field"><span className="field-label">Stop loss</span><input type="number" step="any" className="input" value={sl} onChange={(e) => setSl(e.target.value)} /></label>
                  <label className="field"><span className="field-label">Take profit</span><input type="number" step="any" className="input" value={tp} onChange={(e) => setTp(e.target.value)} /></label>
                  <label className="field"><span className="field-label">Fees</span><input type="number" step="any" className="input" value={fees} onChange={(e) => setFees(e.target.value)} /></label>
                  <label className="field"><span className="field-label">Setup</span><input className="input" value={setup} onChange={(e) => setSetup(e.target.value)} /></label>
                  <label className="field" style={{ gridColumn: "span 4" }}><span className="field-label">Notes</span><input className="input" value={tNotes} onChange={(e) => setTNotes(e.target.value)} placeholder="Reason for trade / replay observation" /></label>
                </div>

                <div className="form-actions" style={{ marginTop: 10 }}>
                  <button type="button" className="btn" onClick={() => { setDir("long"); setEntry(currentPrice != null ? String(currentPrice) : entry); void addTrade("open"); }} disabled={saving || !currentPrice}>Buy / Long (open)</button>
                  <button type="button" className="btn" onClick={() => { setDir("short"); setEntry(currentPrice != null ? String(currentPrice) : entry); void addTrade("open"); }} disabled={saving || !currentPrice}>Sell / Short (open)</button>
                  <button type="button" className="btn btn-primary" onClick={() => void closeOpenTrade()} disabled={saving || !openTrade}>Close open trade @ replay price</button>
                  <button type="button" className="btn btn-quiet" onClick={() => void addTrade("closed")} disabled={saving}>Record closed trade</button>
                </div>
                <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>
                  Current replay: {fmtTs(currentTime)} {currentPrice != null ? `· ${fmtNum(currentPrice)}` : ""} {openTrade ? `· Open: ${openTrade.direction} ${openTrade.symbol} @ ${fmtNum(openTrade.entryPrice)}` : "· No open trade"}
                </div>
              </>
            )}
          </div>

          <div className="backtest-panel">
            <div className="backtest-tabs">
              <button type="button" className={`backtest-tab${panelTab === "session" ? " active" : ""}`} onClick={() => setPanelTab("session")}>Performance</button>
              <button type="button" className={`backtest-tab${panelTab === "history" ? " active" : ""}`} onClick={() => setPanelTab("history")}>Trade history ({activeSession?.trades.length ?? 0})</button>
              <button type="button" className={`backtest-tab${panelTab === "performance" ? " active" : ""}`} onClick={() => setPanelTab("performance")}>Session</button>
            </div>

            {panelTab === "session" ? (
              <>
                <div className="card-meta" style={{ marginBottom: 8 }}>Equity curve from closed simulated trades only.</div>
                <EquityCurve curve={stats.curve} />
                <div className="muted" style={{ marginTop: 10, fontSize: 12 }}>
                  Gross profit {fmtMoney(stats.grossProfit)} · Gross loss {fmtMoney(stats.grossLoss)} · Profit factor {stats.profitFactor ?? "-"} · Avg win {fmtMoney(stats.avgWin)} · Avg loss {fmtMoney(stats.avgLoss)} · Expectancy {fmtMoney(stats.expectancy)}
                </div>
              </>
            ) : null}

            {panelTab === "performance" ? (
              <div className="kv-grid">
                {[
                  ["Session", activeSession?.name ?? "-"],
                  ["Symbol / TF", `${activeSession?.symbol ?? marketSymbol} ${activeSession?.timeframe ?? marketTimeframe}`],
                  ["Starting balance", String(activeSession?.startingBalance ?? "-")],
                  ["Risk per trade", `${activeSession?.riskPerTradePct ?? "-"}%`],
                  ["Trades (total)", String(activeSession?.trades.length ?? 0)],
                  ["Data source", marketProvider?.displayName ?? "No provider"],
                ].map(([k, v]) => (
                  <React.Fragment key={k}><span className="kv-key">{k}</span><span className="kv-val">{v}</span></React.Fragment>
                ))}
                <div style={{ gridColumn: "1 / -1", marginTop: 8 }}>
                  <label className="field">
                    <span className="field-label">Session name</span>
                    <input className="input" value={activeSession?.name ?? ""} onChange={(e) => updateSessionLocal({ name: e.target.value })} disabled={!activeSession} />
                  </label>
                  <label className="field" style={{ marginTop: 8 }}>
                    <span className="field-label">Notes</span>
                    <input className="input" value={activeSession?.notes ?? ""} onChange={(e) => updateSessionLocal({ notes: e.target.value })} disabled={!activeSession} placeholder="Strategy/rules being tested" />
                  </label>
                </div>
              </div>
            ) : null}

            {panelTab === "history" ? (
              !activeSession || activeSession.trades.length === 0 ? (
                <div className="empty-row">No simulated trades yet. Use Buy/Sell or Record closed trade.</div>
              ) : (
                <div className="table-wrap">
                  <table className="table table-wide">
                    <thead><tr><th>#</th><th>Dir</th><th>Status</th><th className="num">Entry</th><th className="num">Exit</th><th className="num">SL</th><th className="num">TP</th><th className="num">P&amp;L</th><th /></tr></thead>
                    <tbody>
                      {activeSession.trades.map((t, i) => (
                        <tr key={t.id} onClick={() => setSelectedTradeId(t.id)} style={{ cursor: "pointer", background: selectedTradeId === t.id ? "rgba(255,255,255,0.04)" : undefined }}>
                          <td className="num">{i + 1}</td>
                          <td className="dir">{t.direction === "long" ? "Long" : "Short"}</td>
                          <td>{t.status}</td>
                          <td className="num">{fmtNum(t.entryPrice)}</td>
                          <td className="num">{fmtNum(t.exitPrice)}</td>
                          <td className="num">{fmtNum(t.stopLoss)}</td>
                          <td className="num">{fmtNum(t.takeProfit)}</td>
                          <td className="num" style={{ color: (t.pnl ?? 0) > 0 ? "var(--desktop-win)" : (t.pnl ?? 0) < 0 ? "var(--desktop-loss)" : "var(--desktop-text-secondary)" }}>{fmtMoney(t.pnl)}</td>
                          <td className="cell-actions"><button type="button" className="btn btn-quiet btn-sm btn-danger" onClick={(e) => { e.stopPropagation(); void deleteTrade(t.id); }}>Delete</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : null}
          </div>
        </div>

        <div className="muted" style={{ marginTop: 10, fontSize: 12 }}>
          Historical data source: {marketProvider?.displayName ?? "none"} ({marketProvider?.licenseNote ?? "no provider"}). Replay uses loaded historical candles only; future candles stay hidden until replay advances. Trades are manual and stored locally.
        </div>
      </div>
    </div>
  );
}
