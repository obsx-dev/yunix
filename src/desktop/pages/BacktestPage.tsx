import React, { useEffect, useMemo, useRef, useState } from "react";
import { showConfirmCard } from "@/lib/uiDialogs";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Database,
  GripVertical,
  PanelRight,
  Pause,
  Play,
  Radio,
  Search,
  SkipForward,
} from "lucide-react";
import ChartsLeftTools from "../components/charts/ChartsLeftTools";
import MarketChart, { type ChartMarker } from "../components/MarketChart";
import { TIMEFRAME_OPTIONS } from "../lib/marketTypes";
import type { MarketChartType, MarketTimeframe, OhlcVolumePoint } from "../lib/marketTypes";
import type { MarketWorkspace } from "../hooks/useMarketWorkspace";
import type { LocalDoc } from "../hooks/useLocalData";
import { useBybitLive } from "../hooks/useBybitLive";
import { fetchBybitInstruments } from "../lib/bybitPublic";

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
  openedAt: string;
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

const SPEEDS = [0.5, 1, 2, 5, 10] as const;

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
function fmtMoneyCompact(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "";
  const abs = Math.abs(n);
  const sign = n > 0 ? "+" : n < 0 ? "-" : "";
  if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  if (abs >= 100) return `${sign}${abs.toFixed(0)}`;
  return `${sign}${abs.toFixed(abs >= 10 ? 1 : 2)}`;
}
function fmtNum(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "-";
  return n.toLocaleString(undefined, { maximumFractionDigits: 8 });
}
function fmtTs(sec: number | null): string {
  if (sec == null) return "-";
  try { return new Date(sec * 1000).toLocaleString(); } catch { return String(sec); }
}
function fmtTsShort(sec: number | null): string {
  if (sec == null) return "--";
  try {
    return new Date(sec * 1000).toLocaleString(undefined, { month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch { return String(sec); }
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
        id: String(t.id), symbol: String(t.symbol ?? ""), timeframe: String(t.timeframe ?? ""), direction,
        entryPrice, exitPrice, size,
        stopLoss: t.stopLoss == null ? null : Number(t.stopLoss),
        takeProfit: t.takeProfit == null ? null : Number(t.takeProfit),
        fees, pnl, setup: String(t.setup ?? ""), notes: String(t.notes ?? ""),
        openedAt: String(t.openedAt ?? new Date().toISOString()),
        closedAt: t.closedAt == null ? null : String(t.closedAt),
        status,
      };
    });
  return {
    id: String(r.id), name: String(r.name ?? "Backtest session"), symbol: String(r.symbol ?? ""), timeframe: String(r.timeframe ?? ""),
    startingBalance: Number(r.startingBalance) || 10000, riskPerTradePct: Number(r.riskPerTradePct) || 1,
    notes: String(r.notes ?? ""), trades, createdAt: Number(r.createdAt) || Date.now(), updatedAt: Number(r.updatedAt) || Date.now(),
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
  return { ...base, schema_version: 1, settings: { ...(base.settings ?? {}), backtestSessions: sessions }, metadata: { created_at: base.metadata?.created_at ?? now, updated_at: now } };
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
  if (curve.length < 2) return <div className="muted">No closed trades yet. Equity curve appears after a simulated trade is closed.</div>;
  const w = 640; const h = 120; const pad = 10;
  const ys = curve.map((p) => p.equity); const minY = Math.min(...ys); const maxY = Math.max(...ys); const span = maxY - minY || 1;
  const x = (i: number) => pad + (i / (curve.length - 1)) * (w - pad * 2);
  const y = (v: number) => h - pad - ((v - minY) / span) * (h - pad * 2);
  const d = curve.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.equity).toFixed(1)}`).join(" ");
  const up = curve[curve.length - 1].equity >= curve[0].equity;
  const color = up ? "#5ea078" : "#d07068";
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height="120" role="img" aria-label="Equity curve">
      <line x1={pad} x2={w - pad} y1={y(curve[0].equity)} y2={y(curve[0].equity)} stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" />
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
    marketProviders,
    marketProviderId, setMarketProviderId,
    marketCategory, setMarketCategory,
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
    mergeLiveBar,
    watchlistSymbols, addWatchlistSymbol,
    watchlistOpen, setWatchlistOpen,
    activeTool, setActiveTool,
    drawings, addDrawing, clearDrawings,
  } = market;

  const [sessions, setSessions] = useState<BacktestSession[]>(() => loadSessions(localDoc));
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<"positions" | "history" | "performance" | "session">("positions");
  const [drawerOpen, setDrawerOpen] = useState(true);

  // Replay/live state
  const [replayIndex, setReplayIndex] = useState<number>(-1);
  const [replaying, setReplaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const [isLiveMode, setIsLiveMode] = useState(true);
  const timerRef = useRef<number | null>(null);
  const [selectBarMode, setSelectBarMode] = useState(false);
  const [replayBarOpen, setReplayBarOpen] = useState(true);
  const [replayBarPos, setReplayBarPos] = useState<{ x: number; y: number }>(() => {
    try {
      const raw = localStorage.getItem("yunix.backtest.replayBarPos");
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p?.x === "number" && typeof p?.y === "number") return { x: p.x, y: p.y };
      }
    } catch { /* ignore */ }
    return { x: 16, y: 16 };
  });
  const chartFrameRef = useRef<HTMLDivElement | null>(null);
  const replayBarRef = useRef<HTMLDivElement | null>(null);
  const replayDragRef = useRef<{ dx: number; dy: number; active: boolean }>({ dx: 0, dy: 0, active: false });

  // Trade ticket
  const [entry, setEntry] = useState("");
  const [size, setSize] = useState("1");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [setup, setSetup] = useState("");
  const [tNotes, setTNotes] = useState("");
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);
  const [showMarkers, setShowMarkers] = useState(true);
  const [dataOpen, setDataOpen] = useState(false);
  const [magnet, setMagnet] = useState(false);
  const [locked, setLocked] = useState(false);

  // Watchlist / symbol search
  const [symbolQuery, setSymbolQuery] = useState("");
  const [symbolResults, setSymbolResults] = useState<{ symbol: string; status: string }[]>([]);
  const [symbolSearching, setSymbolSearching] = useState(false);
  const [symbolSearchError, setSymbolSearchError] = useState<string | null>(null);
  const [watchPrices, setWatchPrices] = useState<Record<string, { price: number; prev: number | null; changePct: number | null }>>({});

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
    setIsLiveMode(true);
    if (timerRef.current) { window.clearTimeout(timerRef.current); timerRef.current = null; }
    setReplayIndex(-1);
  }, [marketSeriesKey]);

  // When data loads/changes in live mode, snap to latest bar.
  useEffect(() => {
    if (!isLiveMode || replaying) return;
    if (marketCandles.length === 0) { setReplayIndex(-1); return; }
    setReplayIndex(marketCandles.length - 1);
  }, [marketCandles, isLiveMode, replaying]);

  // Playback loop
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

  useEffect(() => {
    if (currentPrice != null && !entry) setEntry(String(currentPrice));
  }, [currentPrice]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = useBybitLive({
    enabled: desktop && isLiveMode && !replaying && marketProviderId === "bybit",
    category: marketCategory,
    symbol: marketSymbol,
    timeframe: marketTimeframe,
    onBar: (bar) => {
      mergeLiveBar(bar);
      setWatchPrices((prev) => {
        const last = prev[marketSymbol];
        const prevClose = last?.price ?? null;
        const changePct = prevClose != null && prevClose !== 0 ? ((bar.close - prevClose) / prevClose) * 100 : (last?.changePct ?? null);
        return { ...prev, [marketSymbol]: { price: bar.close, prev: prevClose, changePct } };
      });
    },
  });


  // Polling fallback when WS is not live and live mode is active.
  useEffect(() => {
    if (!desktop || !isLiveMode || replaying || marketProviderId !== "bybit") return;
    if (live.status === "live" || live.status === "connecting") return;
    const id = window.setInterval(() => {
      void loadMarketData({ silent: true });
    }, 15000);
    return () => window.clearInterval(id);
  }, [desktop, isLiveMode, replaying, marketProviderId, live.status, loadMarketData]);

  // Seed watchlist price for current symbol from loaded candles.
  useEffect(() => {
    if (!marketCandles.length) return;
    const last = marketCandles[marketCandles.length - 1];
    const prev = marketCandles.length > 1 ? marketCandles[marketCandles.length - 2] : null;
    const changePct = prev && prev.close !== 0 ? ((last.close - prev.close) / prev.close) * 100 : null;
    setWatchPrices((p) => ({ ...p, [marketSymbol]: { price: last.close, prev: prev?.close ?? null, changePct } }));
  }, [marketCandles, marketSymbol]);

  const stats = useMemo(() => calcStats(activeSession?.trades ?? [], activeSession?.startingBalance ?? 10000), [activeSession]);
  const selectedTrade = activeSession?.trades.find((t) => t.id === selectedTradeId) ?? null;
  const openTrade = (activeSession?.trades ?? []).find((t) => t.status === "open") ?? null;
  const openPnl = openTrade && currentPrice != null ? computePnl(openTrade.direction, openTrade.entryPrice, currentPrice, openTrade.size, openTrade.fees) : null;

  const persistSessions = async (next: BacktestSession[]) => {
    setSessions(next);
    if (!canPersist) return;
    await onSaveDoc(upsertSessions(localDoc, next));
  };

  const createSession = async () => {
    const s: BacktestSession = {
      id: uid("bt"), name: `Backtest ${sessions.length + 1} - ${marketSymbol} ${marketTimeframe}`,
      symbol: marketSymbol, timeframe: marketTimeframe, startingBalance: 10000, riskPerTradePct: 1, notes: "",
      trades: [], createdAt: Date.now(), updatedAt: Date.now(),
    };
    const next = [s, ...sessions];
    await persistSessions(next);
    setActiveSessionId(s.id);
    setSelectedTradeId(null);
    setNotice("New backtest session created.");
  };
  const updateSessionLocal = (patch: Partial<BacktestSession>) => {
    if (!activeSession) return;
    setSessions((prev) => prev.map((s) => s.id === activeSession.id ? { ...s, ...patch, updatedAt: Date.now() } : s));
  };
  const saveSession = async () => { if (!activeSession) return; await persistSessions(sessions); setNotice("Backtest session saved."); };
  const deleteSession = async (id: string) => {
    const ok = await showConfirmCard({
      title: "Delete backtest session",
      message: "Delete this backtest session and its simulated trades? This cannot be undone.",
      confirmText: "Delete",
      cancelText: "Cancel",
      variant: "danger",
    });
    if (!ok) return;
    const next = sessions.filter((s) => s.id !== id);
    await persistSessions(next);
    if (activeSessionId === id) setActiveSessionId(next[0]?.id ?? null);
  };

  const addTrade = async (status: "open" | "closed", direction: SimDirection) => {
    if (!activeSession) { setNotice("Create a backtest session first."); return; }
    const entryN = toNum(entry) ?? currentPrice;
    const sizeN = toNum(size);
    const feesN = 0;
    const exitN = currentPrice;
    if (entryN == null || sizeN == null) { setNotice("Entry and size are required."); return; }
    if (status === "closed" && exitN == null) { setNotice("Exit price is required to record a closed trade."); return; }
    const pnl = status === "closed" && exitN != null ? computePnl(direction, entryN, exitN, sizeN, feesN) : null;
    const t: SimTrade = {
      id: uid("sim"), symbol: marketSymbol, timeframe: marketTimeframe, direction,
      entryPrice: entryN, exitPrice: status === "closed" ? exitN : null, size: sizeN,
      stopLoss: toNum(sl), takeProfit: toNum(tp), fees: feesN, pnl,
      setup: setup.trim(), notes: tNotes.trim(),
      openedAt: currentTime ? new Date(currentTime * 1000).toISOString() : new Date().toISOString(),
      closedAt: status === "closed" ? (currentTime ? new Date(currentTime * 1000).toISOString() : new Date().toISOString()) : null,
      status,
    };
    const next = sessions.map((s) => s.id === activeSession.id ? { ...s, trades: [...s.trades, t], updatedAt: Date.now() } : s);
    await persistSessions(next);
    setSelectedTradeId(t.id);
    setNotice(status === "open" ? `${direction === "long" ? "Long" : "Short"} position opened at replay price.` : "Closed simulated trade recorded.");
    if (status === "closed") { setSetup(""); setTNotes(""); }
  };

  const closeOpenTrade = async () => {
    if (!activeSession || !openTrade) { setNotice("No open trade to close."); return; }
    const exitN = currentPrice;
    if (exitN == null) { setNotice("No replay price available."); return; }
    const pnl = computePnl(openTrade.direction, openTrade.entryPrice, exitN, openTrade.size, openTrade.fees);
    const next = sessions.map((s) => s.id === activeSession.id ? {
      ...s,
      trades: s.trades.map((t) => t.id === openTrade.id ? { ...t, status: "closed" as const, exitPrice: exitN, pnl, closedAt: currentTime ? new Date(currentTime * 1000).toISOString() : new Date().toISOString() } : t),
      updatedAt: Date.now(),
    } : s);
    await persistSessions(next);
    setSelectedTradeId(openTrade.id);
    setNotice(`Position closed at ${fmtNum(exitN)}. P&L ${fmtMoney(pnl)}.`);
  };

  const deleteTrade = async (tradeId: string) => {
    if (!activeSession) return;
    const next = sessions.map((s) => s.id === activeSession.id ? { ...s, trades: s.trades.filter((t) => t.id !== tradeId), updatedAt: Date.now() } : s);
    await persistSessions(next);
    if (selectedTradeId === tradeId) setSelectedTradeId(null);
  };

  const enterReplayMode = () => { setIsLiveMode(false); setReplaying(false); };
  const goToLive = () => { setReplaying(false); setIsLiveMode(true); setReplayIndex(marketCandles.length > 0 ? marketCandles.length - 1 : -1); };
  const stepBack = () => { enterReplayMode(); setReplayIndex((i) => Math.max(0, i - 1)); };
  const stepForward = () => { enterReplayMode(); setReplayIndex((i) => Math.min(marketCandles.length - 1, i + 1)); };
  const togglePlay = () => {
    if (marketCandles.length === 0) return;
    if (replayIndex >= marketCandles.length - 1) { enterReplayMode(); setReplayIndex(0); setReplaying(true); return; }
    setIsLiveMode(false);
    setReplaying((p) => !p);
  };

  const onSelectBar = (time: number) => {
    const idx = marketCandles.findIndex((c) => c.time === time);
    if (idx >= 0) {
      setIsLiveMode(false);
      setReplaying(false);
      setReplayIndex(idx);
      setSelectBarMode(false);
      setNotice("Replay moved to selected bar.");
    }
  };

  const searchSymbols = async () => {
    const q = symbolQuery.trim().toUpperCase();
    setSymbolSearchError(null);
    if (!q) { setSymbolResults([]); return; }
    setSymbolSearching(true);
    try {
      const items = await fetchBybitInstruments(marketCategory, q);
      setSymbolResults(items);
      if (items.length === 0) setSymbolSearchError(`No trading symbols found for "${q}".`);
    } catch (err) {
      setSymbolResults([]);
      setSymbolSearchError(err instanceof Error ? err.message : "Symbol search failed.");
    } finally {
      setSymbolSearching(false);
    }
  };

  const selectSymbol = (sym: string) => {
    const s = sym.trim().toUpperCase();
    if (!s) return;
    addWatchlistSymbol(s);
    setMarketSymbol(s);
    setNotice(`Symbol switched to ${s}.`);
  };

  const canLoad = desktop && !!marketProvider?.enabled;

  const clampReplayBarPos = (pos: { x: number; y: number }) => {
    const frame = chartFrameRef.current;
    const bar = replayBarRef.current;
    const pad = 8;
    const fw = frame?.clientWidth ?? 800;
    const fh = frame?.clientHeight ?? 400;
    const bw = bar?.offsetWidth ?? 520;
    const bh = bar?.offsetHeight ?? 44;
    return {
      x: Math.min(Math.max(pad, pos.x), Math.max(pad, fw - bw - pad)),
      y: Math.min(Math.max(pad, pos.y), Math.max(pad, fh - bh - pad)),
    };
  };

  useEffect(() => {
    setReplayBarPos((p) => clampReplayBarPos(p));
     
  }, [replayBarOpen]);

  useEffect(() => {
    const frame = chartFrameRef.current;
    if (!frame) return;
    const ro = new ResizeObserver(() => {
      setReplayBarPos((p) => clampReplayBarPos(p));
    });
    ro.observe(frame);
    return () => ro.disconnect();
     
  }, []);

  useEffect(() => {
    try { localStorage.setItem("yunix.backtest.replayBarPos", JSON.stringify(replayBarPos)); } catch { /* ignore */ }
  }, [replayBarPos]);

  const onReplayBarPointerDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (!target.closest(".bt-replay-grip")) return;
    replayDragRef.current = { dx: e.clientX - replayBarPos.x, dy: e.clientY - replayBarPos.y, active: true };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onReplayBarPointerMove = (e: React.PointerEvent) => {
    if (!replayDragRef.current.active) return;
    setReplayBarPos(clampReplayBarPos({ x: e.clientX - replayDragRef.current.dx, y: e.clientY - replayDragRef.current.dy }));
  };
  const onReplayBarPointerUp = () => { replayDragRef.current.active = false; };

  const statusPill = <span className="market-status-pill" data-state={marketStatusState} title={marketStatusLabel}>{marketStatusLabel}</span>;
  const replayProgress = marketCandles.length > 0 && replayIndex >= 0 ? `${replayIndex + 1} / ${marketCandles.length}` : "0 / 0";
  const markers: ChartMarker[] = useMemo(() => {
    if (!showMarkers) return [];
    const list: ChartMarker[] = [];
    const visibleMax = currentTime ?? Infinity;
    const trades = activeSession?.trades ?? [];
    for (const t of trades) {
      const openTs = Math.floor(new Date(t.openedAt).getTime() / 1000);
      if (openTs <= visibleMax) {
        const isLong = t.direction === "long";
        list.push({ time: openTs, position: isLong ? "belowBar" : "aboveBar", color: isLong ? "#5ea078" : "#d07068", shape: isLong ? "arrowUp" : "arrowDown", text: isLong ? "L" : "S" });
      }
      if (t.status === "closed" && t.closedAt) {
        const closeTs = Math.floor(new Date(t.closedAt).getTime() / 1000);
        if (closeTs <= visibleMax) {
          list.push({ time: closeTs, position: t.direction === "long" ? "aboveBar" : "belowBar", color: (t.pnl ?? 0) >= 0 ? "#5ea078" : "#d07068", shape: "circle", text: fmtMoneyCompact(t.pnl) });
        }
      }
    }
    return list;
  }, [activeSession, currentTime, showMarkers]);

  const overlayDrawings = useMemo(() => {
    const base = [...drawings];
    const t = selectedTrade ?? openTrade;
    if (t?.stopLoss != null) base.push({ id: "__sl", type: "hline", price: t.stopLoss });
    if (t?.takeProfit != null) base.push({ id: "__tp", type: "hline", price: t.takeProfit });
    if (t) base.push({ id: "__entry", type: "hline", price: t.entryPrice });
    return base;
  }, [drawings, selectedTrade, openTrade]);

  return (
    <div className="page backtest-page bt-terminal-page">
      <div className="bt-terminal">
        <div className="bt-chart-card">
          <div className="bt-topbar">
            <div className="bt-topbar-left">
              <label className="bt-field">
                <select className="input bt-select" value={marketSymbol} onChange={(e) => selectSymbol(e.target.value)} aria-label="Symbol">
                  {Array.from(new Set([marketSymbol, ...watchlistSymbols])).map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <div className="bt-tf-pills" role="group" aria-label="Timeframe">
                {TIMEFRAME_OPTIONS.map((t) => (
                  <button key={t.value} type="button" className={`bt-pill${marketTimeframe === t.value ? " active" : ""}`} aria-pressed={marketTimeframe === t.value} onClick={() => setMarketTimeframe(t.value as MarketTimeframe)}>{t.label}</button>
                ))}
              </div>
              <div className="bt-style-toggle" role="group" aria-label="Chart style">
                {([["candlestick", "Candles"], ["line", "Line"], ["bar", "Bars"]] as [MarketChartType, string][]).map(([v, label]) => (
                  <button key={v} type="button" className={`bt-pill${marketChartType === v ? " active" : ""}`} aria-pressed={marketChartType === v} onClick={() => setMarketChartType(v)} title={label}>{label}</button>
                ))}
              </div>
              <div className="bt-popover-wrap">
                <button type="button" className={`btn btn-sm bt-data-btn${dataOpen ? " active" : ""}`} onClick={() => setDataOpen((v) => !v)} aria-expanded={dataOpen} aria-label="Data and dates">
                  <Database size={13} strokeWidth={1.6} aria-hidden="true" />Data<ChevronDown size={12} aria-hidden="true" />
                </button>
                {dataOpen ? (
                  <div className="bt-popover" role="dialog" aria-label="Data settings">
                    <div className="bt-popover-title">Data / Dates</div>
                    {marketProviders.length > 1 ? (
                      <label className="field"><span className="field-label">Provider</span>
                        <select className="input" value={marketProvider?.id ?? ""} onChange={(e) => setMarketProviderId(e.target.value as "local" | "bybit")}>
                          {marketProviders.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
                        </select>
                      </label>
                    ) : <div className="bt-popover-meta">Provider: {marketProvider?.displayName ?? "None"}</div>}
                    <label className="field"><span className="field-label">Category</span>
                      <select className="input" value={marketCategory} onChange={(e) => setMarketCategory(e.target.value as "linear" | "spot")}>
                        <option value="linear">Linear (perpetual)</option>
                        <option value="spot">Spot</option>
                      </select>
                    </label>
                    <label className="field"><span className="field-label">From (UTC)</span><input type="date" className="input" value={rangeStart} onChange={(e) => setRangeStart(e.target.value)} /></label>
                    <label className="field"><span className="field-label">To (UTC)</span><input type="date" className="input" value={rangeEnd} onChange={(e) => setRangeEnd(e.target.value)} /></label>
                    <div className="bt-popover-actions">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => { void loadMarketData(); }} disabled={marketLoading || !canLoad}>{marketLoading ? "Loading..." : "Load data"}</button>
                      <button type="button" className="btn btn-sm" onClick={() => setDataOpen(false)}>Close</button>
                    </div>
                    <div className="bt-popover-meta">{marketFetchedAt ? `Loaded ${new Date(marketFetchedAt).toLocaleString()}` : "Not loaded yet"}</div>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="bt-topbar-right">
              <div className="bt-kpi-pill" aria-label="Session KPIs">
                <span className="bt-kpi"><span className="bt-kpi-k">Bal</span><span className="bt-kpi-v">{stats.finalBalance.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span></span>
                <span className="bt-kpi"><span className="bt-kpi-k">Net P&L</span><span className={`bt-kpi-v ${stats.netPnl > 0 ? "is-win" : stats.netPnl < 0 ? "is-loss" : ""}`}>{fmtMoney(stats.netPnl)}</span></span>
                <span className="bt-kpi"><span className="bt-kpi-k">Win</span><span className="bt-kpi-v">{stats.winRate}%</span></span>
              </div>
              {statusPill}
              <span className={`bt-live-pill ${isLiveMode ? "live" : "replay"}`} title={live.detail}>
                <Radio size={11} aria-hidden="true" />{isLiveMode ? (live.status === "live" ? "Live" : live.status === "connecting" ? "Connecting" : "Live (poll)") : "Replay"}
              </span>
              <button type="button" className={`btn btn-sm${watchlistOpen ? " active" : ""}`} onClick={() => setWatchlistOpen((v) => !v)} aria-pressed={watchlistOpen} aria-label={watchlistOpen ? "Hide side panel" : "Show side panel"} title={watchlistOpen ? "Hide side panel" : "Show side panel"}>
                <PanelRight size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>

          {(marketProvider && !marketProvider.enabled) || marketError || marketWarnings.length > 0 || notice ? (
            <div className="bt-notices">
              {marketProvider && !marketProvider.enabled ? <div className="notice notice-warn" role="status"><span><span className="notice-strong">Release licensing gate active</span> {marketProvider.statusReason ?? "This provider is disabled until licensing is confirmed."}</span></div> : null}
              {marketError ? <div className="notice notice-error" role="alert"><span><span className="notice-strong">Market data error ({marketError.code})</span> {marketError.message}{marketError.retryAfterMs ? ` Retry after ${Math.ceil(marketError.retryAfterMs / 1000)}s.` : ""} <button type="button" className="btn btn-sm" style={{ marginLeft: 8 }} onClick={() => void loadMarketData()} disabled={marketLoading || !canLoad}>Retry</button></span></div> : null}
              {marketWarnings.length > 0 ? <div className="notice notice-warn" role="status"><span>{marketWarnings.join(" ")}</span></div> : null}
              {notice ? <div className="notice notice-info" role="status"><span>{notice}</span></div> : null}
            </div>
          ) : null}

          <div className={`bt-card-body${watchlistOpen ? "" : " watchlist-closed"}`}>
            <ChartsLeftTools activeTool={activeTool} onSelectTool={setActiveTool} onClear={clearDrawings} drawingCount={drawings.length} magnet={magnet} onToggleMagnet={() => setMagnet((v) => !v)} locked={locked} onToggleLock={() => setLocked((v) => !v)} />

            <div className="bt-main-col">
              <div className="bt-chart-area">
                <div className="bt-chart-meta">
                  <span className="bt-chart-symbol">{marketSymbol}</span>
                  <span className="bt-chart-sub">{TIMEFRAME_OPTIONS.find((t) => t.value === marketTimeframe)?.label ?? marketTimeframe} · {marketProvider?.displayName ?? "No provider"} · {visibleCandles.length}/{marketCandles.length} candles{currentPrice != null ? ` · ${fmtNum(currentPrice)}` : ""}</span>
                  <span className="bt-chart-meta-right">
                    <button type="button" className={`bt-mini-toggle${replayBarOpen ? " active" : ""}`} onClick={() => setReplayBarOpen((v) => !v)} aria-pressed={replayBarOpen} title="Toggle replay bar">Replay</button>
                    <button type="button" className={`bt-mini-toggle${showMarkers ? " active" : ""}`} onClick={() => setShowMarkers((v) => !v)} aria-pressed={showMarkers} title="Toggle trade markers">Markers</button>
                    <span className={`bt-play-state${replaying ? " live" : ""}`}>{replaying ? `Playing ${speed}x` : isLiveMode ? "Live" : "Replay"}</span>
                  </span>
                </div>
                <div className="bt-chart-frame" ref={chartFrameRef}>
                  {visibleCandles.length === 0 ? (
                    <div className="market-chart-empty">
                      <div className="market-chart-empty-title">{!desktop ? "Desktop app required" : !marketProvider?.enabled ? "Market provider disabled" : marketLoading ? "Loading historical candles..." : marketError ? "Could not load market data" : "No historical data loaded"}</div>
                      <div className="market-chart-empty-sub">{!desktop ? "Open the Yunix desktop app to load market data." : !marketProvider?.enabled ? (marketProvider?.statusReason ?? "Provider disabled by release gate.") : marketLoading ? "Fetching real historical candles from the configured provider." : "Select symbol/timeframe and load data. Use Live mode for latest candles or Replay to step through history."}</div>
                      {canLoad && !marketLoading ? <button type="button" className="btn btn-primary" style={{ marginTop: 12, pointerEvents: "auto" }} onClick={() => void loadMarketData()}>Load historical data</button> : null}
                    </div>
                  ) : null}
                  <MarketChart candles={visibleCandles} chartType={marketChartType} seriesKey={marketSeriesKey} height="fill" activeTool={activeTool} drawings={overlayDrawings} markers={markers} onAddDrawing={locked ? undefined : addDrawing} selectBarMode={selectBarMode} onSelectBar={onSelectBar} />

                  {replayBarOpen ? (
                    <div
                      ref={replayBarRef}
                      className="bt-replay-float"
                      style={{ left: replayBarPos.x, top: replayBarPos.y }}
                      onPointerDown={onReplayBarPointerDown}
                      onPointerMove={onReplayBarPointerMove}
                      onPointerUp={onReplayBarPointerUp}
                      onPointerCancel={onReplayBarPointerUp}
                    >
                      <div className="bt-replay-grip" title="Drag replay bar" aria-label="Drag replay bar">
                        <GripVertical size={14} aria-hidden="true" />
                      </div>
                      <button type="button" className={`bt-replay-btn${selectBarMode ? " active" : ""}`} onClick={() => setSelectBarMode((v) => !v)} title="Select bar on chart" aria-pressed={selectBarMode}>
                        <Crosshair size={13} aria-hidden="true" /><span>Select bar</span>
                      </button>
                      <div className="bt-replay-sep" />
                      <button type="button" className="bt-replay-btn" onClick={stepBack} disabled={marketCandles.length === 0 || replayIndex <= 0} title="Previous candle">
                        <ChevronLeft size={14} aria-hidden="true" />
                      </button>
                      <button type="button" className="bt-replay-btn bt-replay-play" onClick={togglePlay} disabled={marketCandles.length === 0} title={replaying ? "Pause" : "Play"}>
                        {replaying ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                      </button>
                      <button type="button" className="bt-replay-btn" onClick={stepForward} disabled={marketCandles.length === 0 || replayIndex >= marketCandles.length - 1} title="Next candle">
                        <ChevronRight size={14} aria-hidden="true" />
                      </button>
                      <div className="bt-replay-sep" />
                      <label className="bt-speed"><span>Speed</span>
                        <select className="input bt-select bt-select-speed" value={String(speed)} onChange={(e) => setSpeed(Number(e.target.value))} aria-label="Playback speed">
                          {SPEEDS.map((s) => <option key={s} value={s}>{s}x</option>)}
                        </select>
                      </label>
                      <span className="bt-replay-time" title={fmtTs(currentTime)}>{fmtTsShort(currentTime)}</span>
                      <span className="bt-progress-pill" title="Replay progress">{replayProgress}</span>
                      <button type="button" className={`bt-replay-btn bt-replay-live${isLiveMode ? " active" : ""}`} onClick={goToLive} title="Exit replay / jump to live">
                        <SkipForward size={13} aria-hidden="true" /><span>{isLiveMode ? "Live" : "Go Live"}</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className={`bt-drawer${drawerOpen ? " open" : " collapsed"}`}>
                <div className="bt-drawer-bar">
                  <div className="bt-drawer-tabs">
                    {([["positions", `Positions${openTrade ? " (1)" : ""}`], ["history", `Trade History (${activeSession?.trades.length ?? 0})`], ["performance", "Performance"], ["session", "Session"]] as [typeof drawerTab, string][]).map(([id, label]) => (
                      <button key={id} type="button" className={`bt-drawer-tab${drawerTab === id ? " active" : ""}`} onClick={() => { setDrawerTab(id); setDrawerOpen(true); }}>{label}</button>
                    ))}
                  </div>
                  <div className="bt-drawer-actions">
                    <button type="button" className="bt-mini-toggle" onClick={() => void saveSession()} disabled={saving || !canPersist || !activeSession}>Save</button>
                    <button type="button" className="bt-mini-toggle" onClick={() => setDrawerOpen((v) => !v)} aria-label={drawerOpen ? "Collapse drawer" : "Expand drawer"}>{drawerOpen ? "Collapse" : "Expand"}</button>
                  </div>
                </div>
                {drawerOpen ? (
                  <div className="bt-drawer-body">
                    {drawerTab === "positions" ? (
                      <div className="bt-drawer-pane">
                        {!openTrade ? <div className="empty-row">No open position. Use Buy/Long or Sell/Short in the trade ticket.</div> : (
                          <div className="table-wrap"><table className="table table-wide"><thead><tr><th>Symbol</th><th>Dir</th><th className="num">Entry</th><th className="num">Current</th><th className="num">SL</th><th className="num">TP</th><th className="num">Size</th><th className="num">uP&L</th><th /></tr></thead><tbody><tr><td>{openTrade.symbol}</td><td className="dir">{openTrade.direction === "long" ? "Long" : "Short"}</td><td className="num">{fmtNum(openTrade.entryPrice)}</td><td className="num">{fmtNum(currentPrice)}</td><td className="num">{fmtNum(openTrade.stopLoss)}</td><td className="num">{fmtNum(openTrade.takeProfit)}</td><td className="num">{fmtNum(openTrade.size)}</td><td className="num" style={{ color: (openPnl ?? 0) >= 0 ? "var(--desktop-win)" : "var(--desktop-loss)" }}>{fmtMoney(openPnl)}</td><td className="cell-actions"><button type="button" className="btn btn-sm btn-primary" onClick={() => void closeOpenTrade()} disabled={saving}>Close</button></td></tr></tbody></table></div>
                        )}
                      </div>
                    ) : null}
                    {drawerTab === "history" ? (
                      <div className="bt-drawer-pane">
                        {!activeSession || activeSession.trades.length === 0 ? <div className="empty-row">No simulated trades yet.</div> : (
                          <div className="table-wrap"><table className="table table-wide"><thead><tr><th>#</th><th>Time</th><th>Dir</th><th>Status</th><th className="num">Entry</th><th className="num">Exit</th><th className="num">P&L</th><th /></tr></thead><tbody>{[...activeSession.trades].slice().reverse().map((t, revIdx) => { const i = activeSession.trades.length - revIdx; return (
                            <tr key={t.id} onClick={() => setSelectedTradeId(t.id)} style={{ cursor: "pointer", background: selectedTradeId === t.id ? "rgba(255,255,255,0.04)" : undefined }}>
                              <td className="num">{i}</td><td>{fmtTsShort(Math.floor(new Date(t.openedAt).getTime() / 1000))}</td><td className="dir">{t.direction === "long" ? "Long" : "Short"}</td><td>{t.status}</td><td className="num">{fmtNum(t.entryPrice)}</td><td className="num">{fmtNum(t.exitPrice)}</td><td className="num" style={{ color: (t.pnl ?? 0) > 0 ? "var(--desktop-win)" : (t.pnl ?? 0) < 0 ? "var(--desktop-loss)" : "var(--desktop-text-secondary)" }}>{fmtMoney(t.pnl)}</td>
                            </tr>
                          ); })}</tbody></table></div>
                        )}
                      </div>
                    ) : null}
                    {drawerTab === "performance" ? (
                      <div className="bt-drawer-pane bt-perf-pane">
                        <div className="bt-perf-chart"><div className="card-meta" style={{ marginBottom: 8 }}>Equity curve (closed trades only).</div><EquityCurve curve={stats.curve} /></div>
                        <div className="bt-perf-stats">
                          {[ ["Net P&L", fmtMoney(stats.netPnl)], ["Win rate", `${stats.winRate}%`], ["Trades", `${stats.total} closed / ${stats.openCount} open`], ["Profit factor", String(stats.profitFactor ?? "-")], ["Max DD", `${fmtMoney(-stats.maxDrawdown)} (${stats.maxDrawdownPct}%)`], ["Avg W/L", `${fmtMoney(stats.avgWin)} / ${fmtMoney(stats.avgLoss)}`], ["Expectancy", fmtMoney(stats.expectancy)], ["Gross P/L", `${fmtMoney(stats.grossProfit)} / ${fmtMoney(stats.grossLoss)}`] ].map(([k, v]) => (<div key={k} className="bt-perf-stat"><span className="k">{k}</span><span className="v">{v}</span></div>))}
                        </div>
                      </div>
                    ) : null}
                    {drawerTab === "session" ? (
                      <div className="bt-drawer-pane bt-session-pane">
                        <div className="bt-session-grid">
                          <label className="field"><span className="field-label">Session</span><select className="input" value={activeSession?.id ?? ""} onChange={(e) => setActiveSessionId(e.target.value)} disabled={sessions.length === 0}>{sessions.length === 0 ? <option value="">No session</option> : sessions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
                          <label className="field"><span className="field-label">Session name</span><input className="input" value={activeSession?.name ?? ""} onChange={(e) => updateSessionLocal({ name: e.target.value })} disabled={!activeSession} /></label>
                          <label className="field"><span className="field-label">Starting balance</span><input type="number" className="input" value={activeSession?.startingBalance ?? 10000} onChange={(e) => updateSessionLocal({ startingBalance: toNum(e.target.value) ?? 0 })} disabled={!activeSession} /></label>
                          <label className="field"><span className="field-label">Risk %</span><input type="number" step="0.1" className="input" value={activeSession?.riskPerTradePct ?? 1} onChange={(e) => updateSessionLocal({ riskPerTradePct: toNum(e.target.value) ?? 0 })} disabled={!activeSession} /></label>
                          <label className="field bt-session-notes"><span className="field-label">Notes</span><input className="input" value={activeSession?.notes ?? ""} onChange={(e) => updateSessionLocal({ notes: e.target.value })} disabled={!activeSession} placeholder="Strategy/rules being tested" /></label>
                          <div className="bt-session-actions"><button type="button" className="btn btn-sm" onClick={() => void createSession()} disabled={saving}>New session</button><button type="button" className="btn btn-sm btn-primary" onClick={() => void saveSession()} disabled={saving || !canPersist || !activeSession}>Save</button>{activeSession ? <button type="button" className="btn btn-sm btn-danger btn-quiet" onClick={() => void deleteSession(activeSession.id)} disabled={saving}>Delete</button> : null}</div>
                        </div>
                        <div className="muted" style={{ marginTop: 8, fontSize: 12 }}>Data source: {marketProvider?.displayName ?? "none"} ({marketProvider?.licenseNote ?? "no provider"}). Replay hides future candles and pauses live ticks. Live mode resumes updates on latest candle.</div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            {watchlistOpen ? (
              <aside className="bt-right-panel" aria-label="Watchlist and trade ticket">
                <div className="bt-watchlist-pane">
                  <div className="bt-pane-head">
                    <span className="bt-pane-title">Watchlist</span>
                    <span className="bt-pane-meta">{watchlistSymbols.length}</span>
                  </div>
                  <div className="bt-symbol-search">
                    <input className="input bt-symbol-input" value={symbolQuery} onChange={(e) => setSymbolQuery(e.target.value)} placeholder="Search/add symbol (e.g. SOLUSDT)" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void searchSymbols(); } }} />
                    <button type="button" className="btn btn-sm" onClick={() => void searchSymbols()} disabled={symbolSearching} aria-label="Search symbols"><Search size={13} aria-hidden="true" /></button>
                  </div>
                  {symbolSearchError ? <div className="bt-inline-error">{symbolSearchError}</div> : null}
                  {symbolResults.length > 0 ? (
                    <div className="bt-search-results">
                      {symbolResults.map((r) => (
                        <button key={r.symbol} type="button" className="bt-search-result" onClick={() => { selectSymbol(r.symbol); setSymbolResults([]); setSymbolQuery(""); }}>
                          <span>{r.symbol}</span><span className="muted">Add</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="bt-watchlist-list">
                    {watchlistSymbols.map((s) => {
                      const p = watchPrices[s];
                      const active = s === marketSymbol;
                      const change = p?.changePct;
                      return (
                        <button key={s} type="button" className={`bt-watch-item${active ? " active" : ""}`} onClick={() => selectSymbol(s)} aria-pressed={active}>
                          <span className="bt-watch-sym">{s}</span>
                          <span className="bt-watch-price">{p ? fmtNum(p.price) : "-"}</span>
                          <span className={`bt-watch-chg ${change != null ? (change >= 0 ? "is-win" : "is-loss") : ""}`}>{change != null ? `${change >= 0 ? "+" : ""}${change.toFixed(2)}%` : ""}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="bt-ticket-pane">
                  <div className="bt-pane-head">
                    <span className="bt-pane-title">Trade Ticket</span>
                    <span className="bt-pane-meta">{openTrade ? "Position open" : "Flat"}</span>
                  </div>

                  <div className="bt-ticket-body">
                    <div className="bt-ticket-row">
                      <button type="button" className="bt-exec-btn sell" onClick={() => { setEntry(currentPrice != null ? String(currentPrice) : entry); void addTrade("open", "short"); }} disabled={saving || !currentPrice || !!openTrade} title="Open short at replay price">Sell / Short</button>
                      <button type="button" className="bt-exec-btn buy" onClick={() => { setEntry(currentPrice != null ? String(currentPrice) : entry); void addTrade("open", "long"); }} disabled={saving || !currentPrice || !!openTrade} title="Open long at replay price">Buy / Long</button>
                    </div>
                    <div className="bt-ticket-grid">
                      <label className="bt-exec-field"><span>Size</span><input type="number" step="any" className="input bt-exec-input" value={size} onChange={(e) => setSize(e.target.value)} /></label>
                      <label className="bt-exec-field"><span>Entry</span><input type="number" step="any" className="input bt-exec-input" value={entry} onChange={(e) => setEntry(e.target.value)} placeholder={currentPrice != null ? String(currentPrice) : ""} /></label>
                      <label className="bt-exec-field"><span>SL</span><input type="number" step="any" className="input bt-exec-input" value={sl} onChange={(e) => setSl(e.target.value)} placeholder="optional" /></label>
                      <label className="bt-exec-field"><span>TP</span><input type="number" step="any" className="input bt-exec-input" value={tp} onChange={(e) => setTp(e.target.value)} placeholder="optional" /></label>
                    </div>
                    <button type="button" className="bt-exec-btn flat bt-close-full" onClick={() => void closeOpenTrade()} disabled={saving || !openTrade} title="Close open position at replay price">Close / Flatten</button>
                    <div className="bt-exec-status">
                      {openTrade ? (
                        <>
                          <span className={`bt-pos-badge ${openTrade.direction}`}>{openTrade.direction.toUpperCase()}</span>
                          <span>{openTrade.symbol} @ {fmtNum(openTrade.entryPrice)}</span>
                          <span className={openPnl != null && openPnl >= 0 ? "is-win" : "is-loss"}>uP&L {fmtMoney(openPnl)}</span>
                        </>
                      ) : <span className="muted">No open position</span>}
                    </div>


                  </div>
                </div>
              </aside>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
