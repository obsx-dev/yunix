export type TradeDirection = "long" | "short";
export type TradeResult = "win" | "loss" | "breakeven" | "open";

export interface Trade {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm (24h), optional in UI but stored as string
  symbol: string;
  direction: TradeDirection;
  entryPrice: number | null;
  exitPrice: number | null;
  size: number | null;
  fees: number | null;
  pnl: number | null;
  setup: string;
  notes: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface TradeFormValues {
  date: string;
  time: string;
  symbol: string;
  direction: TradeDirection;
  entryPrice: string;
  exitPrice: string;
  size: string;
  fees: string;
  pnl: string;
  setup: string;
  notes: string;
  tags: string;
}

export function createId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `t_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

export function todayISO(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function nowTime(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function toNum(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function computePnl(t: Pick<Trade, "direction" | "entryPrice" | "exitPrice" | "size" | "fees">): number | null {
  if (t.entryPrice == null || t.exitPrice == null || t.size == null) return null;
  const raw = t.direction === "long"
    ? (t.exitPrice - t.entryPrice) * t.size
    : (t.entryPrice - t.exitPrice) * t.size;
  const fees = t.fees ?? 0;
  return Number((raw - fees).toFixed(2));
}

export function deriveResult(pnl: number | null): TradeResult {
  if (pnl == null) return "open";
  if (pnl > 0) return "win";
  if (pnl < 0) return "loss";
  return "breakeven";
}

export function normalizeTrade(raw: unknown): Trade | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" && r.id ? r.id : createId();
  const date = typeof r.date === "string" && r.date ? r.date : todayISO();
  const time = typeof r.time === "string" ? r.time : "";
  const symbol = typeof r.symbol === "string" ? r.symbol : "";
  const direction: TradeDirection = r.direction === "short" ? "short" : "long";
  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const entryPrice = num(r.entryPrice);
  const exitPrice = num(r.exitPrice);
  const size = num(r.size);
  const fees = num(r.fees);
  const pnl = num(r.pnl);
  const setup = typeof r.setup === "string" ? r.setup : "";
  const notes = typeof r.notes === "string" ? r.notes : "";
  const tags = Array.isArray(r.tags) ? r.tags.filter((x): x is string => typeof x === "string") : [];
  const createdAt = typeof r.createdAt === "number" ? r.createdAt : Date.now();
  const updatedAt = typeof r.updatedAt === "number" ? r.updatedAt : createdAt;
  return { id, date, time, symbol, direction, entryPrice, exitPrice, size, fees, pnl, setup, notes, tags, createdAt, updatedAt };
}

export function normalizeTrades(raw: unknown): Trade[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeTrade).filter((t): t is Trade => t !== null);
}

export function tradeToForm(t: Trade): TradeFormValues {
  const s = (v: number | null) => (v == null ? "" : String(v));
  return {
    date: t.date,
    time: t.time,
    symbol: t.symbol,
    direction: t.direction,
    entryPrice: s(t.entryPrice),
    exitPrice: s(t.exitPrice),
    size: s(t.size),
    fees: s(t.fees),
    pnl: s(t.pnl),
    setup: t.setup,
    notes: t.notes,
    tags: t.tags.join(", "),
  };
}

export function emptyForm(): TradeFormValues {
  return {
    date: todayISO(),
    time: nowTime(),
    symbol: "",
    direction: "long",
    entryPrice: "",
    exitPrice: "",
    size: "",
    fees: "",
    pnl: "",
    setup: "",
    notes: "",
    tags: "",
  };
}

export function formToTrade(form: TradeFormValues, existing?: Trade): Trade {
  const entryPrice = toNum(form.entryPrice);
  const exitPrice = toNum(form.exitPrice);
  const size = toNum(form.size);
  const fees = toNum(form.fees);
  let pnl = toNum(form.pnl);
  // Auto-compute PnL when not manually provided but prices+size exist
  if (pnl == null) {
    pnl = computePnl({ direction: form.direction, entryPrice, exitPrice, size, fees });
  }
  const now = Date.now();
  const tags = form.tags
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    id: existing?.id ?? createId(),
    date: form.date || todayISO(),
    time: form.time,
    symbol: form.symbol.trim().toUpperCase(),
    direction: form.direction,
    entryPrice,
    exitPrice,
    size,
    fees,
    pnl,
    setup: form.setup.trim(),
    notes: form.notes.trim(),
    tags,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export function formatMoney(n: number | null): string {
  if (n == null) return "—";
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatNum(n: number | null): string {
  if (n == null) return "—";
  return String(n);
}
