import React, { useMemo, useState } from "react";
import { X } from "lucide-react";
import { showConfirmCard } from "@/lib/uiDialogs";
import {
  createAccountId,
  normalizeAccount,
  type AccountMarketType,
  type AccountStatus,
  type AccountType,
  type TradingAccount,
} from "../lib/accounts";
import type { Trade } from "../lib/tradeTypes";
import { computeTradeStats, sortByTradeTime } from "../lib/metrics";

interface Props {
  accounts: TradingAccount[];
  trades: Trade[];
  onSave: (accounts: TradingAccount[]) => Promise<void> | void;
  onSaveTrades: (trades: Trade[]) => Promise<void> | void;
  saving: boolean;
  canPersist: boolean;
  onOpenOverview: (accountId: string) => void;
  onNavigate: (page: "trade-journal") => void;
}

const STATUS_TABS: { key: "all" | AccountStatus; label: string }[] = [
  { key: "active", label: "Active" },
  { key: "waiting", label: "Waiting" },
  { key: "failed", label: "Failed" },
  { key: "tournament", label: "Tournament" },
  { key: "all", label: "All" },
];
const MARKET_TABS: { key: "all" | AccountMarketType; label: string }[] = [
  { key: "all", label: "All" },
  { key: "cfds", label: "CFDs" },
  { key: "futures", label: "Futures" },
  { key: "perpetuals", label: "Perpetuals" },
];

type Draft = {
  name: string;
  type: AccountType;
  status: AccountStatus;
  marketType: AccountMarketType;
  currency: string;
  startingBalance: string;
  accountNumber: string;
  platform: string;
  phase: string;
  startDate: string;
  notes: string;
  profitTargetPct: string;
  maxDailyLossPct: string;
  maxTotalDrawdownPct: string;
  minTradingDays: string;
};

const EMPTY_DRAFT: Draft = {
  name: "",
  type: "prop",
  status: "active",
  marketType: "cfds",
  currency: "USD",
  startingBalance: "10000",
  accountNumber: "",
  platform: "",
  phase: "",
  startDate: "",
  notes: "",
  profitTargetPct: "",
  maxDailyLossPct: "",
  maxTotalDrawdownPct: "",
  minTradingDays: "",
};

function money(n: number, currency = "USD"): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  try {
    return sign + new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: abs >= 1000 ? 0 : 2 }).format(abs);
  } catch {
    return `${sign}$${abs.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  }
}
function compact(n: number): string {
  const sign = n < 0 ? "-" : n > 0 ? "+" : "";
  const abs = Math.abs(n);
  return `${sign}$${abs.toLocaleString(undefined, { maximumFractionDigits: abs >= 100 ? 0 : 2 })}`;
}

function monthLabel(d: Date): string {
  return d.toLocaleString(undefined, { month: "long" }).toUpperCase();
}

function accountBannerStyle(name: string): React.CSSProperties {
  // deterministic gradient from name (no snow/particles)
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  const h1 = hash % 360;
  const h2 = (h1 + 40 + (hash % 30)) % 360;
  return {
    background: `linear-gradient(135deg, hsla(${h1}, 28%, 20%, 0.95) 0%, hsla(${h2}, 35%, 18%, 0.95) 55%, #111318 100%)`,
  };
}

function statusLabel(s: AccountStatus): string {
  return s === "active" ? "Active" : s === "waiting" ? "Waiting" : s === "failed" ? "Failed" : "Tournament";
}
function marketLabel(m: AccountMarketType): string {
  return m === "cfds" ? "CFDs" : m === "futures" ? "Futures" : "Perpetuals";
}

function computeAccountPnl(trades: Trade[], accountId: string): number {
  return trades.filter((t) => t.accountId === accountId).reduce((sum, t) => sum + (t.pnl ?? 0), 0);
}

function sessionOfTrade(t: Trade): "Asia" | "London" | "NY AM" | "NY PM" | "Night" {
  const s = (t.session ?? "").toLowerCase();
  if (s.includes("asia")) return "Asia";
  if (s.includes("london")) return "London";
  if (s.includes("ny am") || s.includes("new york am") || s === "nyam") return "NY AM";
  if (s.includes("ny pm") || s.includes("new york pm") || s === "nypm") return "NY PM";
  if (s.includes("night") || s.includes("late")) return "Night";
  // fallback from time if present
  const hour = Number((t.time || "00:00").slice(0, 2));
  if (Number.isFinite(hour)) {
    if (hour >= 0 && hour < 6) return "Asia";
    if (hour >= 6 && hour < 12) return "London";
    if (hour >= 12 && hour < 16) return "NY AM";
    if (hour >= 16 && hour < 20) return "NY PM";
  }
  return "Night";
}

function radarPoints(values: number[], cx: number, cy: number, radius: number): string {
  const n = values.length;
  return values.map((v, i) => {
    const angle = -Math.PI / 2 + (i * Math.PI * 2) / n;
    const r = radius * Math.max(0, Math.min(1, v));
    return `${cx + Math.cos(angle) * r},${cy + Math.sin(angle) * r}`;
  }).join(" ");
}

function isUnassignedTrade(t: Trade): boolean {
  const rec = t as unknown as Record<string, unknown>;
  const id = rec.accountId ?? rec.account_id;
  const name = rec.accountName ?? rec.account_name;
  return !(typeof id === "string" && id.trim()) && !(typeof name === "string" && name.trim());
}

type ParsedImportTrade = Partial<Trade> & { id: string; symbol: string; direction: "long" | "short"; pnl: number | null; date: string; time: string; notes: string; tags: string[]; createdAt: number; updatedAt: number };

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; } else { inQuotes = !inQuotes; }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function toNumMaybe(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseMtDateTime(raw: string): { date: string; time: string } | null {
  const t = (raw || "").trim();
  if (!t) return null;
  const m = t.match(/^(\d{4})[.-](\d{2})[.-](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : "00:00" };
  const d = new Date(t);
  if (!Number.isNaN(d.getTime())) {
    const pad = (n: number) => String(n).padStart(2, "0");
    return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
  }
  return null;
}

function isMtSectionMarker(cells: string[]): string | null {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length !== 1) return null;
  const v = nonEmpty[0].toLowerCase();
  if (v === "positions" || v === "orders" || v === "deals" || v === "working orders" || v === "open positions" || v === "closed positions") return v;
  if (v === "trade history report" || v.startsWith("balance:") || v.startsWith("summary:")) return v;
  return null;
}

function parseMetaTraderReport(rawText: string): ParsedImportTrade[] | null {
  const lines = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const hasPositions = lines.some((l) => {
    const cells = splitCsvLine(l);
    const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
    return nonEmpty.length === 1 && ["positions", "closed positions", "trade history report"].includes(nonEmpty[0].toLowerCase());
  });
  // Also detect MT header style (Time,Position,Symbol,Type,Volume,...,Profit)
  const hasMtHeader = lines.some((l) => {
    const h = splitCsvLine(l).map((x) => x.trim().toLowerCase());
    return h.includes("symbol") && h.includes("profit") && (h.includes("position") || h.includes("deal")) && h.filter((x) => x === "time").length >= 1;
  });
  if (!hasPositions && !hasMtHeader) return null;

  // find Positions section (preferred)
  let i = 0;
  let foundPositions = false;
  while (i < lines.length) {
    const marker = isMtSectionMarker(splitCsvLine(lines[i]));
    if (marker === "positions" || marker === "closed positions") { foundPositions = true; i++; break; }
    i++;
  }
  // If no explicit Positions section but MT header exists, scan for header
  if (!foundPositions) {
    i = 0;
  }

  // find header row
  let header: string[] = [];
  for (; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]);
    const lower = cells.map((c) => c.trim().toLowerCase());
    const marker = isMtSectionMarker(cells);
    if (marker && marker !== "positions" && marker !== "closed positions") {
      if (foundPositions) break; // next section
      continue;
    }
    if (lower.includes("symbol") && (lower.includes("type") || lower.includes("direction")) && (lower.includes("profit") || lower.includes("volume") || lower.includes("lots"))) {
      header = cells.map((c) => c.trim());
      i++;
      break;
    }
  }
  if (header.length === 0) return foundPositions ? [] : null;

  const idx = (name: string): number => header.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const colSymbol = idx("symbol");
  const colType = idx("type") >= 0 ? idx("type") : idx("direction");
  const colVolume = idx("volume") >= 0 ? idx("volume") : idx("lots");
  const colPosition = idx("position") >= 0 ? idx("position") : idx("deal");
  const colSL = header.findIndex((h) => h.toLowerCase().replace(/\s+/g, "") === "s/l" || h.toLowerCase() === "sl");
  const colTP = header.findIndex((h) => h.toLowerCase().replace(/\s+/g, "") === "t/p" || h.toLowerCase() === "tp");
  const colCommission = idx("commission");
  const colSwap = idx("swap");
  const colProfit = idx("profit");

  // duplicate Time/Price
  let colTimeOpen = -1, colTimeClose = -1, colPriceOpen = -1, colPriceClose = -1;
  let seenTime = 0, seenPrice = 0;
  header.forEach((h, k) => {
    const hl = h.toLowerCase();
    if (hl === "time") { seenTime++; if (seenTime === 1) colTimeOpen = k; if (seenTime === 2) colTimeClose = k; }
    if (hl === "price") { seenPrice++; if (seenPrice === 1) colPriceOpen = k; if (seenPrice === 2) colPriceClose = k; }
  });
  // Deals section variant
  if (colTimeClose < 0) colTimeClose = colTimeOpen;

  const trades: ParsedImportTrade[] = [];
  for (; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine || !rawLine.trim()) { if (foundPositions && trades.length > 0) break; continue; }
    const cells = splitCsvLine(rawLine);
    if (cells.map((c) => c.trim()).every((c) => !c)) { if (foundPositions && trades.length > 0) break; continue; }
    const marker = isMtSectionMarker(cells);
    if (marker) { if (foundPositions) break; continue; }

    // detect shifted MT row (extra empty columns before actual numeric block)
    let shift = 0;
    if (colVolume >= 0) {
      const atHeader = (cells[colVolume] ?? "").trim();
      const atShift8 = (cells[colVolume + 8] ?? "").trim();
      if (!atHeader && atShift8 && toNumMaybe(atShift8) !== null) shift = 8;
    }
    const getFixed = (col: number): string => {
      if (col < 0) return "";
      const actual = col >= 4 ? col + shift : col;
      return (cells[actual] ?? "").trim();
    };

    const symbol = getFixed(colSymbol).toUpperCase();
    const typeRaw = getFixed(colType).toLowerCase();
    if (!symbol && !typeRaw) continue;
    // skip balance rows / non-trade rows
    if (typeRaw === "balance" || typeRaw === "credit") continue;

    const openDt = parseMtDateTime(getFixed(colTimeOpen));
    const closeDt = parseMtDateTime(getFixed(colTimeClose));
    if (!openDt && !closeDt) continue;

    const direction: "long" | "short" = (typeRaw === "sell" || typeRaw === "short") ? "short" : "long";
    const volume = toNumMaybe(getFixed(colVolume));
    const entryPrice = toNumMaybe(getFixed(colPriceOpen));
    const exitPrice = toNumMaybe(getFixed(colPriceClose));
    const commission = toNumMaybe(getFixed(colCommission));
    const swap = toNumMaybe(getFixed(colSwap));
    const profit = toNumMaybe(getFixed(colProfit));
    const sl = toNumMaybe(getFixed(colSL));
    const tp = toNumMaybe(getFixed(colTP));

    if (!symbol || (volume == null && entryPrice == null && exitPrice == null && profit == null)) continue;

    const feesRaw = (commission ?? 0) + (swap ?? 0);
    const fees = (commission == null && swap == null) ? null : Number(feesRaw.toFixed(10));
    const dt = closeDt ?? openDt!;
    const notesParts: string[] = [];
    if (openDt) notesParts.push(`Open: ${openDt.date} ${openDt.time}`.trim());
    if (closeDt) notesParts.push(`Close: ${closeDt.date} ${closeDt.time}`.trim());
    if (sl != null) notesParts.push(`SL: ${sl}`);
    if (tp != null) notesParts.push(`TP: ${tp}`);
    if (commission != null) notesParts.push(`Commission: ${commission}`);
    if (swap != null) notesParts.push(`Swap: ${swap}`);
    const posId = getFixed(colPosition);

    trades.push({
      id: posId ? `mt_${posId}_${i}` : `imp_${Date.now()}_${i}`,
      date: dt.date,
      time: dt.time || "00:00",
      symbol,
      direction,
      entryPrice,
      exitPrice,
      size: volume,
      fees,
      pnl: profit,
      setup: "",
      notes: notesParts.join(" | "),
      tags: ["mt-import"],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }

  return trades;
}

function normalizeImportedTrade(raw: unknown, idx: number): ParsedImportTrade | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const get = (...keys: string[]) => {
    for (const k of keys) {
      if (raw[k] != null && raw[k] !== "") return raw[k];
      const lower = k.toLowerCase();
      for (const rk of Object.keys(raw)) {
        if (rk.toLowerCase().replace(/[^a-z0-9]/g, "") === lower) return raw[rk];
      }
    }
    return undefined;
  };

  const symbol = String(get("symbol", "pair", "instrument", "ticker") ?? "").trim().toUpperCase() || "UNKNOWN";
  const sideRaw = String(get("side", "direction", "type") ?? "").trim().toLowerCase();
  const direction: "long" | "short" = sideRaw.startsWith("sell") || sideRaw.startsWith("short") ? "short" : "long";
  const entryPrice = toNumMaybe(get("entryPrice", "entry", "openprice", "openPrice", "entry_price"));
  const exitPrice = toNumMaybe(get("exitPrice", "exit", "closeprice", "closePrice", "exit_price"));
  const size = toNumMaybe(get("size", "lots", "volume", "qty", "quantity", "positionSize"));
  const fees = toNumMaybe(get("fees", "commission", "fee", "swap"));
  const pnlRaw = get("pnl", "profit", "netpnl", "realizedpnl", "pl", "netProfit");
  let pnl = toNumMaybe(pnlRaw);
  if (pnl == null && entryPrice != null && exitPrice != null && size != null) {
    const rawPnl = direction === "long" ? (exitPrice - entryPrice) * size : (entryPrice - exitPrice) * size;
    pnl = Number((rawPnl - (fees ?? 0)).toFixed(2));
  }

  const dtRaw = String(get("closedAt", "closetime", "exitTime", "date", "time", "openTime", "entryTime", "datetime") ?? "").trim();
  let date = "";
  let time = "";
  if (dtRaw) {
    const d = new Date(dtRaw);
    if (!Number.isNaN(d.getTime())) {
      const pad = (n: number) => String(n).padStart(2, "0");
      date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } else {
      const m = dtRaw.match(/(\d{4}-\d{2}-\d{2})/);
      if (m) date = m[1];
      const tm = dtRaw.match(/(\d{2}:\d{2})/);
      if (tm) time = tm[1];
    }
  }
  if (!date) {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
  if (!time) time = "00:00";

  const notes = String(get("notes", "comment", "note", "description") ?? "").trim();
  const now = Date.now();
  return {
    id: String(get("id") ?? `imp_${now}_${idx}_${Math.random().toString(16).slice(2, 7)}`),
    date,
    time,
    symbol,
    direction,
    entryPrice,
    exitPrice,
    size,
    fees,
    pnl,
    setup: String(get("setup", "strategy", "tag") ?? "").trim(),
    notes,
    tags: [],
    createdAt: now,
    updatedAt: now,
  };
}

function parseTradeFileContent(fileName = "", rawText = ""): ParsedImportTrade[] {
  const lower = fileName.toLowerCase();
  const trimmed = rawText.trim();
  let rows: unknown[] = [];
  if (lower.endsWith(".json") || trimmed.startsWith("[") || trimmed.startsWith("{")) {
    const parsed = JSON.parse(rawText);
    const obj = parsed as { trades?: unknown } | null;
    const list = Array.isArray(parsed) ? parsed : Array.isArray(obj?.trades) ? obj.trades : null;
    if (!list) throw new Error('JSON must be an array of trades or contain a "trades" array.');
    rows = list;
  } else {
    // MT5 / MetaTrader report support (preamble + Positions section + duplicate Time/Price columns)
    const mt = parseMetaTraderReport(rawText);
    if (mt && mt.length > 0) {
      return mt.filter((t) => {
        const hasSymbol = !!t.symbol && t.symbol !== "UNKNOWN";
        const hasPrices = t.entryPrice != null || t.exitPrice != null;
        const hasSize = t.size != null;
        const hasPnl = t.pnl != null;
        const hasNotes = !!(t.notes && t.notes.trim());
        return hasSymbol || hasPrices || hasSize || hasPnl || hasNotes;
      });
    }
    if (mt && mt.length === 0) {
      throw new Error("MetaTrader report detected, but no valid position rows could be imported.");
    }

    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) throw new Error("CSV must include a header row and at least one trade row.");

    // Find the real header row (skip preamble/metadata)
    let headerIdx = 0;
    for (let li = 0; li < Math.min(lines.length, 20); li++) {
      const lowerCells = splitCsvLine(lines[li]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
      const hasSymbol = lowerCells.some((h) => ["symbol", "pair", "instrument", "ticker"].includes(h));
      const hasTradeField = lowerCells.some((h) => ["pnl", "profit", "type", "side", "direction", "volume", "lots", "size", "entryprice", "closeprice"].includes(h));
      if (hasSymbol && hasTradeField) { headerIdx = li; break; }
    }

    const headers = splitCsvLine(lines[headerIdx]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
    rows = lines.slice(headerIdx + 1).map((line) => {
      const cols = splitCsvLine(line);
      const row: Record<string, string> = {};
      headers.forEach((h, i) => { row[h] = cols[i] ?? ""; });
      return row;
    });
  }
  const normalized = rows
    .map((r, i) => normalizeImportedTrade(r, i))
    .filter((t): t is ParsedImportTrade => {
      if (!t) return false;
      const hasSymbol = !!t.symbol && t.symbol !== "UNKNOWN";
      const hasPrices = t.entryPrice != null || t.exitPrice != null;
      const hasSize = t.size != null;
      const hasPnl = t.pnl != null;
      const hasNotes = !!(t.notes && t.notes.trim());
      return hasSymbol || hasPrices || hasSize || hasPnl || hasNotes;
    });
  if (normalized.length === 0) throw new Error("No valid trades found in file.");
  return normalized;
}

export default function AccountsPage({ accounts, trades, onSave, onSaveTrades, saving, canPersist, onOpenOverview, onNavigate }: Props) {
  const [notice, setNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | AccountStatus>("active");
  const [marketFilter, setMarketFilter] = useState<"all" | AccountMarketType>("all");
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [importFileName, setImportFileName] = useState<string>("");
  const [importTrades, setImportTrades] = useState<ParsedImportTrade[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  const [importParsing, setImportParsing] = useState(false);
  const [importInputKey, setImportInputKey] = useState(0);
  const [assignAccountId, setAssignAccountId] = useState<string>("");

  const sorted = useMemo(() => [...accounts].sort((a, b) => b.updatedAt - a.updatedAt), [accounts]);

  const filtered = useMemo(() => {
    return sorted.filter((a) => {
      const st = (a.status ?? "active") as AccountStatus;
      const mk = (a.marketType ?? "cfds") as AccountMarketType;
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (marketFilter !== "all" && mk !== marketFilter) return false;
      return true;
    });
  }, [sorted, statusFilter, marketFilter]);

  // Stats from trades
  const closedTrades = useMemo(() => trades.filter((t) => t.pnl != null).sort(sortByTradeTime), [trades]);
  const stats = useMemo(() => computeTradeStats(trades), [trades]);
  const netPnl = stats.net;
  const equity = accounts.reduce((s, a) => s + a.startingBalance, 0) + netPnl;

  const activeCapital = useMemo(() => {
    return accounts
      .filter((a) => (a.status ?? "active") === "active")
      .reduce((s, a) => s + (Number.isFinite(a.startingBalance) ? a.startingBalance : 0), 0);
  }, [accounts]);
  const liveCount = accounts.filter((a) => (a.status ?? "active") === "active").length; // local workspace accounts

  // Calendar (current month)
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const startWeekday = monthStart.getDay(); // 0 Sun
  const daysInMonth = monthEnd.getDate();

  const pnlByDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of closedTrades) {
      if (!t.date) continue;
      const d = new Date(t.date + "T00:00:00");
      if (d.getFullYear() !== now.getFullYear() || d.getMonth() !== now.getMonth()) continue;
      m.set(t.date, (m.get(t.date) ?? 0) + (t.pnl ?? 0));
    }
    return m;
  }, [closedTrades, now]);

  const monthPnl = Array.from(pnlByDay.values()).reduce((s, v) => s + v, 0);
  const monthWins = Array.from(pnlByDay.values()).filter((v) => v > 0).length;
  const monthLosses = Array.from(pnlByDay.values()).filter((v) => v < 0).length;

  // Week pnl (Mon-Sun containing today)
  const dayOfWeek = (now.getDay() + 6) % 7; // Mon=0
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek);
  const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6);
  const weekPnl = closedTrades.reduce((s, t) => {
    const d = new Date(t.date + "T00:00:00");
    if (d >= new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate()) && d <= new Date(weekEnd.getFullYear(), weekEnd.getMonth(), weekEnd.getDate(), 23, 59, 59)) {
      return s + (t.pnl ?? 0);
    }
    return s;
  }, 0);
  const worstDay = Array.from(pnlByDay.values()).length ? Math.min(...Array.from(pnlByDay.values())) : 0;

  // Session win rate
  const sessionStats = useMemo(() => {
    const keys: Array<"Asia" | "London" | "NY AM" | "NY PM" | "Night"> = ["Asia", "London", "NY AM", "NY PM", "Night"];
    const base = Object.fromEntries(keys.map((k) => [k, { wins: 0, total: 0 }])) as Record<string, { wins: number; total: number }>;
    for (const t of closedTrades) {
      const k = sessionOfTrade(t);
      base[k].total += 1;
      if ((t.pnl ?? 0) > 0) base[k].wins += 1;
    }
    return keys.map((k) => {
      const v = base[k];
      const rate = v.total > 0 ? v.wins / v.total : 0;
      return { key: k, rate, total: v.total };
    });
  }, [closedTrades]);

  const bestSession = [...sessionStats].filter((s) => s.total > 0).sort((a, b) => b.rate - a.rate)[0];
  const worstSession = [...sessionStats].filter((s) => s.total > 0).sort((a, b) => a.rate - b.rate)[0];

  // Capital flow (simple bars from last 8 closed trades equity deltas)
  const flowBars = useMemo(() => {
    const last = closedTrades.slice(-8);
    if (last.length === 0) return [0.2, 0.35, 0.25, 0.45, 0.3, 0.5, 0.4, 0.6]; // neutral placeholder shape
    const max = Math.max(1, ...last.map((t) => Math.abs(t.pnl ?? 0)));
    return last.map((t) => Math.max(0.12, Math.abs(t.pnl ?? 0) / max));
  }, [closedTrades]);
  const flowPositive = useMemo(() => {
    const last = closedTrades.slice(-8);
    if (last.length === 0) return [true, true, false, true, false, true, true, true];
    return last.map((t) => (t.pnl ?? 0) >= 0);
  }, [closedTrades]);

  const lastTrade = closedTrades.length ? closedTrades[closedTrades.length - 1] : null;

  const unassignedTrades = useMemo(() => trades.filter(isUnassignedTrade), [trades]);
  const unassignedNet = useMemo(() => unassignedTrades.reduce((s, t) => s + (t.pnl ?? 0), 0), [unassignedTrades]);

  const assignUnassigned = async () => {
    if (!assignAccountId) { setNotice("Select an account to assign unassigned trades."); return; }
    const count = unassignedTrades.length;
    if (count === 0) { setNotice("No unassigned trades to assign."); return; }
    const next = trades.map((t) => (isUnassignedTrade(t) ? { ...t, accountId: assignAccountId } : t));
    await onSaveTrades(next);
    setNotice(`Assigned ${count} unassigned trade${count === 1 ? "" : "s"} to the selected account.`);
  };

  const resetImport = () => {
    setImportFileName("");
    setImportTrades([]);
    setImportError(null);
    setImportParsing(false);
    setImportInputKey((k) => k + 1);
  };

  const openAdd = () => {
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    resetImport();
    setShowModal(true);
  };
  const openEdit = (a: TradingAccount) => {
    setEditingId(a.id);
    resetImport();
    setDraft({
      name: a.name,
      type: a.type,
      status: (a.status ?? "active") as AccountStatus,
      marketType: (a.marketType ?? "cfds") as AccountMarketType,
      currency: a.currency || "USD",
      startingBalance: String(a.startingBalance ?? 0),
      accountNumber: a.accountNumber ?? "",
      platform: a.platform ?? "",
      phase: a.phase ?? "",
      startDate: a.startDate ?? "",
      notes: a.notes ?? "",
      profitTargetPct: a.propRules?.profitTargetPct != null ? String(a.propRules.profitTargetPct) : "",
      maxDailyLossPct: a.propRules?.maxDailyLossPct != null ? String(a.propRules.maxDailyLossPct) : "",
      maxTotalDrawdownPct: a.propRules?.maxTotalDrawdownPct != null ? String(a.propRules.maxTotalDrawdownPct) : "",
      minTradingDays: a.propRules?.minTradingDays != null ? String(a.propRules.minTradingDays) : "",
    });
    setShowModal(true);
  };

  const handleImportFile = async (file: File | null) => {
    if (!file) return;
    setImportParsing(true);
    setImportError(null);
    setImportTrades([]);
    setImportFileName(file.name);
    try {
      const text = await file.text();
      const parsed = parseTradeFileContent(file.name, text);
      setImportTrades(parsed);
      setImportError(null);
    } catch (err) {
      setImportTrades([]);
      setImportError(err instanceof Error ? err.message : "Could not parse file.");
    } finally {
      setImportParsing(false);
    }
  };

  const clearImport = () => {
    resetImport();
  };

  const saveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = draft.name.trim();
    if (!name) { setNotice("Account name is required."); return; }
    const nowMs = Date.now();
    const base: TradingAccount = {
      id: editingId ?? createAccountId(),
      name,
      type: draft.type,
      currency: draft.currency.trim().toUpperCase() || "USD",
      startingBalance: Number(draft.startingBalance) || 0,
      currentBalance: null,
      createdAt: editingId ? (accounts.find((a) => a.id === editingId)?.createdAt ?? nowMs) : nowMs,
      updatedAt: nowMs,
      notes: draft.notes.trim(),
      status: draft.status,
      marketType: draft.marketType,
      accountNumber: draft.accountNumber.trim(),
      platform: draft.platform.trim(),
      phase: draft.phase.trim(),
      startDate: draft.startDate,
      propRules: draft.type === "prop" ? {
        profitTargetPct: draft.profitTargetPct ? Number(draft.profitTargetPct) : null,
        maxDailyLossPct: draft.maxDailyLossPct ? Number(draft.maxDailyLossPct) : null,
        maxTotalDrawdownPct: draft.maxTotalDrawdownPct ? Number(draft.maxTotalDrawdownPct) : null,
        minTradingDays: draft.minTradingDays ? Number(draft.minTradingDays) : null,
        consistencyPct: null,
      } : undefined,
    };
    const normalized = normalizeAccount(base);
    if (!normalized) { setNotice("Account could not be saved."); return; }
    const next = editingId ? accounts.map((a) => (a.id === editingId ? { ...a, ...normalized } : a)) : [normalized, ...accounts];
    await onSave(next);

    let importedCount = 0;
    if (importTrades.length > 0) {
      const accountId = normalized.id;
      const accountName = normalized.name;
      const tradesToAdd: Trade[] = importTrades.map((t, i) => ({
        ...t,
        id: t.id || `imp_${Date.now()}_${i}`,
        accountId,
        // keep name in notes metadata only if needed; schema uses accountId
        notes: t.notes || "",
        tags: Array.isArray(t.tags) ? t.tags : [],
        date: t.date,
        time: t.time || "00:00",
        symbol: t.symbol || "UNKNOWN",
        direction: t.direction === "short" ? "short" : "long",
        entryPrice: t.entryPrice ?? null,
        exitPrice: t.exitPrice ?? null,
        size: t.size ?? null,
        fees: t.fees ?? null,
        pnl: t.pnl ?? null,
        setup: t.setup || "",
        createdAt: t.createdAt || Date.now(),
        updatedAt: Date.now(),
        accountName: accountName, // harmless extra field if ignored; helps legacy matching
      } as Trade & { accountName?: string }));
      await onSaveTrades([...(trades ?? []), ...tradesToAdd]);
      importedCount = tradesToAdd.length;
    }

    setShowModal(false);
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    resetImport();
    // Make sure the newly added/edited account is visible (filter may be hiding it).
    setStatusFilter((normalized.status as "active" | "funded" | "phase1" | "phase2" | "breached" | "paused" | "archived") || "all");
    setMarketFilter("all");
    setNotice(
      editingId
        ? `Account "${normalized.name}" updated${importedCount ? ` and ${importedCount} trade${importedCount === 1 ? "" : "s"} imported.` : "."}`
        : `Account "${normalized.name}" added${importedCount ? ` with ${importedCount} imported trade${importedCount === 1 ? "" : "s"}.` : "."}`
    );
  };

  const remove = async (id: string) => {
    const acc = accounts.find((a) => a.id === id);
    const ok = await showConfirmCard({
      title: "Delete account",
      message: `Delete "${acc?.name ?? "this account"}"? Trades will keep their data but may reference a missing account.`,
      confirmText: "Delete",
      cancelText: "Cancel",
      variant: "danger",
    });
    if (!ok) return;
    await onSave(accounts.filter((a) => a.id !== id));
    if (editingId === id) { setEditingId(null); setShowModal(false); }
  };

  const calendarCells: Array<{ day?: number; pnl?: number; key: string }> = [];
  for (let i = 0; i < startWeekday; i++) calendarCells.push({ key: `pad-${i}` });
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    calendarCells.push({ day: d, pnl: pnlByDay.get(key), key });
  }
  while (calendarCells.length % 7 !== 0) calendarCells.push({ key: `tail-${calendarCells.length}` });

  return (
    <div className="page ynx-accounts-page">
      <header className="ynx-acc-header">
        <div>
          <h1 className="page-title">Accounts</h1>
          <p className="ynx-acc-subtitle">{accounts.length} account{accounts.length === 1 ? "" : "s"} • {money(activeCapital, "USD")} in simulated capital</p>
        </div>
        <button type="button" className="ynx-btn-light" onClick={openAdd} disabled={saving} style={{ minWidth: 170, textAlign: "center" }}>+ Add</button>
      </header>

      {notice ? <div className="notice notice-info" role="status"><span>{notice}</span></div> : null}
      {!canPersist ? <div className="notice notice-warn" role="status"><span>Browser preview: accounts are held in memory only.</span></div> : null}

      <div className="ynx-bento-top">
        <div className="ynx-card ynx-capital-card">
          <span className="ynx-eyebrow">YOUR ACTIVE CAPITAL</span>
          <div className="ynx-hero-stat">{money(activeCapital, "USD")}</div>
          <div className="ynx-pill-row">
            <span className="ynx-pill">{accounts.length} account{accounts.length === 1 ? "" : "s"}</span>
            <span className="ynx-pill">{liveCount} live</span>
            <span className="ynx-pill">Equity {money(equity, "USD")}</span>
          </div>
        </div>

        <div className="ynx-card ynx-cal-card">
          <div className="ynx-card-head">
            <span className="ynx-eyebrow">PNL CALENDAR • {monthLabel(now)}</span>
            <span className="ynx-tag">{monthWins}W · {monthLosses}L</span>
          </div>
          <div className="ynx-cal-grid">
            {["S","M","T","W","T","F","S"].map((d, i) => <span key={i} className="ynx-cal-dow">{d}</span>)}
            {calendarCells.map((c) => {
              const has = typeof c.day === "number";
              const pnl = c.pnl;
              const cls = !has ? "ynx-cal-cell is-empty" : pnl == null ? "ynx-cal-cell" : pnl > 0 ? "ynx-cal-cell is-win" : pnl < 0 ? "ynx-cal-cell is-loss" : "ynx-cal-cell is-flat";
              return <span key={c.key} className={cls} title={has && pnl != null ? `${c.key}: ${compact(pnl)}` : undefined}>{has ? c.day : ""}</span>;
            })}
          </div>
          <div className="ynx-card-foot">
            <span>Week {compact(weekPnl)}</span>
            <span>Month {compact(monthPnl)}</span>
            <span>Worst {compact(worstDay)}</span>
          </div>
        </div>

        <div className="ynx-card ynx-session-card">
          <div className="ynx-card-head">
            <span className="ynx-eyebrow">WIN RATE BY SESSION</span>
            <span className="ynx-muted-sm">all time</span>
          </div>
          <div className="ynx-radar-wrap">
            <svg viewBox="0 0 200 160" width="100%" height="140" aria-label="Win rate by session">
              {[0.33,0.66,1].map((r) => (
                <polygon key={r} points={radarPoints([1,1,1,1,1], 100, 80, 52*r)} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
              ))}
              {sessionStats.map((s, i) => {
                const angle = -Math.PI / 2 + (i * Math.PI * 2) / sessionStats.length;
                const x2 = 100 + Math.cos(angle) * 52;
                const y2 = 80 + Math.sin(angle) * 52;
                const lx = 100 + Math.cos(angle) * 68;
                const ly = 80 + Math.sin(angle) * 68;
                return (
                  <g key={s.key}>
                    <line x1={100} y1={80} x2={x2} y2={y2} stroke="rgba(255,255,255,0.08)" />
                    <text x={lx} y={ly} textAnchor="middle" dominantBaseline="middle" fontSize="8" fill="#9ca3af">{s.key}</text>
                  </g>
                );
              })}
              <polygon points={radarPoints(sessionStats.map((s) => Math.max(0.08, s.rate)), 100, 80, 52)} fill="rgba(94,160,120,0.18)" stroke="#5ea078" strokeWidth="1.5" />
              {sessionStats.map((s, i) => {
                const angle = -Math.PI / 2 + (i * Math.PI * 2) / sessionStats.length;
                const r = 52 * Math.max(0.08, s.rate);
                return <circle key={s.key} cx={100 + Math.cos(angle) * r} cy={80 + Math.sin(angle) * r} r="2.5" fill="#5ea078" />;
              })}
            </svg>
          </div>
          <div className="ynx-card-foot ynx-session-foot">
            <span>Strongest {bestSession ? `${bestSession.key} ${Math.round(bestSession.rate * 100)}%` : "--"}</span>
            <span>Weakest {worstSession ? `${worstSession.key} ${Math.round(worstSession.rate * 100)}%` : "--"}</span>
          </div>
        </div>

        <div className="ynx-card ynx-flow-card">
          <span className="ynx-eyebrow">CAPITAL FLOW</span>
          <div className="ynx-flow-bars" aria-label="Capital flow">
            {flowBars.map((h, i) => (
              <div key={i} className={`ynx-flow-bar ${flowPositive[i] ? "is-pos" : "is-neg"}`} style={{ height: `${Math.round(h * 100)}%` }} />
            ))}
          </div>
          <div className="ynx-card-foot"><span>{closedTrades.length ? `Last ${Math.min(8, closedTrades.length)} trades` : "No trade flow yet"}</span></div>
        </div>

        <div className="ynx-card ynx-livepnl-card">
          <span className="ynx-eyebrow">LIVE PNL</span>
          <div className={`ynx-live-pnl ${netPnl > 0 ? "is-pos" : netPnl < 0 ? "is-neg" : ""}`}>{compact(netPnl)}</div>
          <p className="ynx-muted-sm">{lastTrade ? `Last: ${lastTrade.symbol || "Trade"} ${compact(lastTrade.pnl ?? 0)}` : "Local simulated & journaled trades"}</p>
        </div>
      </div>

      <div className="ynx-filter-bar">
        <div className="ynx-filter-group" aria-label="Account status filter">
          {STATUS_TABS.map((t) => (
            <button key={t.key} type="button" className={`ynx-chip ${statusFilter === t.key ? "is-active" : ""}`} onClick={() => setStatusFilter(t.key)}>{t.label}</button>
          ))}
        </div>
        <div className="ynx-filter-group" aria-label="Market type filter">
          {MARKET_TABS.map((t) => (
            <button key={t.key} type="button" className={`ynx-chip ${marketFilter === t.key ? "is-active" : ""}`} onClick={() => setMarketFilter(t.key)}>{t.label}</button>
          ))}
        </div>
      </div>

      <div className="ynx-unassigned-card">
        <div className="ynx-unassigned-left">
          <div className="ynx-eyebrow">IMPORTED / UNASSIGNED TRADES</div>
          <div className="ynx-unassigned-title">{unassignedTrades.length} unlinked trade{unassignedTrades.length === 1 ? "" : "s"}</div>
          <div className="ynx-muted-sm">Trades with no account assigned stay out of account balances until routed.</div>
        </div>
        <div className="ynx-unassigned-stats">
          <div className="ynx-unassigned-stat"><span className="ynx-eyebrow">Net P&amp;L</span><div className={`ynx-unassigned-val ${unassignedNet > 0 ? "is-pos" : unassignedNet < 0 ? "is-neg" : ""}`}>{compact(unassignedNet)}</div></div>
          <div className="ynx-unassigned-stat"><span className="ynx-eyebrow">Count</span><div className="ynx-unassigned-val">{unassignedTrades.length}</div></div>
        </div>
        <div className="ynx-unassigned-actions">
          <select className="ynx-input ynx-unassigned-select" value={assignAccountId} onChange={(e) => setAssignAccountId(e.target.value)} aria-label="Assign unassigned trades to account">
            <option value="">Assign to account...</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <button type="button" className="ynx-btn-light" onClick={() => void assignUnassigned()} disabled={saving || unassignedTrades.length === 0 || !assignAccountId}>Assign</button>
          <button type="button" className="ynx-btn-ghost" onClick={() => onNavigate("trade-journal")}>Review in Journal</button>
        </div>
      </div>

      <div className="ynx-account-grid">
        {filtered.length === 0 ? (
          <div className="ynx-empty">No accounts match this filter.</div>
        ) : filtered.map((a) => {
          const accPnl = computeAccountPnl(trades, a.id);
          const bal = a.startingBalance + accPnl;
          const st = (a.status ?? "active") as AccountStatus;
          const mk = (a.marketType ?? "cfds") as AccountMarketType;
          return (
            <article key={a.id} className="ynx-acc-card">
              <div className="ynx-acc-banner" style={accountBannerStyle(a.name)}>
                <div className="ynx-acc-banner-top">
                  <span className={`ynx-acc-status ynx-acc-status-${st}`}>{statusLabel(st)}</span>
                  <span className="ynx-acc-market">{marketLabel(mk)}</span>
                </div>
              </div>
              <div className="ynx-acc-body">
                <div className="ynx-acc-title-row">
                  <div>
                    <div className="ynx-acc-name">{a.name}</div>
                    <div className="ynx-acc-phase">{a.phase || (a.type === "prop" ? "Prop account" : a.type === "demo" ? "Demo account" : "Personal account")}</div>
                  </div>
                  <div className={`ynx-acc-bal ${accPnl > 0 ? "is-pos" : accPnl < 0 ? "is-neg" : ""}`}>{money(bal, a.currency || "USD")}</div>
                </div>
                <div className="ynx-acc-meta">
                  <span>{a.accountNumber ? `#${a.accountNumber}` : `ID ${a.id.slice(0, 8)}`}</span>
                  <span>{a.platform || (a.type === "prop" ? "Prop firm" : "Local")}</span>
                  <span>{a.startDate || new Date(a.createdAt).toLocaleDateString()}</span>
                </div>
                <button type="button" className="ynx-acc-btn" onClick={() => onOpenOverview(a.id)}>Open overview</button>
              </div>
            </article>
          );
        })}
      </div>
      {showModal ? (
        <div className="ynx-modal-backdrop" role="dialog" aria-modal="true" aria-label={editingId ? "Edit account" : "Add account"} onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="ynx-modal">
            <div className="ynx-modal-head">
              <div>
                <div className="ynx-eyebrow">{editingId ? "EDIT ACCOUNT" : "NEW ACCOUNT"}</div>
                <h2 className="ynx-modal-title">{editingId ? "Configure account" : "Add account"}</h2>
              </div>
              <button type="button" className="ynx-icon-btn" onClick={() => setShowModal(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <form className="ynx-form" onSubmit={saveDraft}>
              <label className="ynx-field"><span>Name</span><input className="ynx-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Phoenix 2 Step, 10K" /></label>
              <label className="ynx-field"><span>Type</span>
                <select className="ynx-input" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as AccountType })}>
                  <option value="personal">Personal</option>
                  <option value="prop">Prop</option>
                  <option value="demo">Demo</option>
                </select>
              </label>
              <label className="ynx-field"><span>Status</span>
                <select className="ynx-input" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as AccountStatus })}>
                  <option value="active">Active</option>
                  <option value="waiting">Waiting</option>
                  <option value="failed">Failed</option>
                  <option value="tournament">Tournament</option>
                </select>
              </label>
              <label className="ynx-field"><span>Market type</span>
                <select className="ynx-input" value={draft.marketType} onChange={(e) => setDraft({ ...draft, marketType: e.target.value as AccountMarketType })}>
                  <option value="cfds">CFDs</option>
                  <option value="futures">Futures</option>
                  <option value="perpetuals">Perpetuals</option>
                </select>
              </label>
              <label className="ynx-field"><span>Currency</span><input className="ynx-input" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })} /></label>
              <label className="ynx-field"><span>Starting balance</span><input type="number" className="ynx-input" value={draft.startingBalance} onChange={(e) => setDraft({ ...draft, startingBalance: e.target.value })} /></label>
              <label className="ynx-field"><span>Account number</span><input className="ynx-input" value={draft.accountNumber} onChange={(e) => setDraft({ ...draft, accountNumber: e.target.value })} placeholder="Optional" /></label>
              <label className="ynx-field"><span>Platform / broker</span><input className="ynx-input" value={draft.platform} onChange={(e) => setDraft({ ...draft, platform: e.target.value })} placeholder="MT5, Bybit, etc." /></label>
              <label className="ynx-field"><span>Phase / label</span><input className="ynx-input" value={draft.phase} onChange={(e) => setDraft({ ...draft, phase: e.target.value })} placeholder="2/3 Challenge" /></label>
              <label className="ynx-field"><span>Start date</span><input type="date" className="ynx-input" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} /></label>
              {draft.type === "prop" ? (
                <>
                  <label className="ynx-field"><span>Profit target %</span><input type="number" step="0.1" className="ynx-input" value={draft.profitTargetPct} onChange={(e) => setDraft({ ...draft, profitTargetPct: e.target.value })} /></label>
                  <label className="ynx-field"><span>Max daily loss %</span><input type="number" step="0.1" className="ynx-input" value={draft.maxDailyLossPct} onChange={(e) => setDraft({ ...draft, maxDailyLossPct: e.target.value })} /></label>
                  <label className="ynx-field"><span>Max total DD %</span><input type="number" step="0.1" className="ynx-input" value={draft.maxTotalDrawdownPct} onChange={(e) => setDraft({ ...draft, maxTotalDrawdownPct: e.target.value })} /></label>
                  <label className="ynx-field"><span>Min trading days</span><input type="number" step="1" className="ynx-input" value={draft.minTradingDays} onChange={(e) => setDraft({ ...draft, minTradingDays: e.target.value })} /></label>
                </>
              ) : null}
              <label className="ynx-field ynx-field-span2"><span>Notes</span><input className="ynx-input" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Optional notes" /></label>

              <div className="ynx-import-box ynx-field-span2">
                <div className="ynx-import-head">
                  <label htmlFor="ynxAccountTradeFile" className="ynx-import-label">Import trades (CSV or JSON)</label>
                  {importFileName ? <button type="button" className="ynx-import-clear" onClick={clearImport}>Clear</button> : null}
                </div>
                <div className="ynx-import-row">
                  <input
                    key={importInputKey}
                    id="ynxAccountTradeFile"
                    type="file"
                    accept=".csv,.json,text/csv,application/json"
                    onChange={(e) => { const f = e.target.files?.[0] ?? null; void handleImportFile(f); }}
                  />
                </div>
                <p className={`ynx-import-status ${importError ? "is-error" : importTrades.length > 0 ? "is-ready" : ""}`}>
                  {importParsing
                    ? "Parsing file..."
                    : importError
                      ? importError
                      : importFileName && importTrades.length > 0
                        ? `${importFileName} — ${importTrades.length} trade${importTrades.length === 1 ? "" : "s"} ready to import.`
                        : "Optional: attach historical trades from a CSV/JSON export. They will be linked to this account on save."}
                </p>
              </div>

              <div className="ynx-form-actions">
                <button type="button" className="ynx-btn-ghost" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="ynx-btn-light" disabled={saving}>{editingId ? "Save changes" : "Add account"}</button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
