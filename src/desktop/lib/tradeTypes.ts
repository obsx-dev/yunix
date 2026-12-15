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
  // Stage 1 (optional, backward-compatible)
  stopLoss?: number | null;
  takeProfit?: number | null;
  session?: string;
  emotion?: string;
  confidence?: number | null; // 1-5
  followedRules?: boolean | null;
  reviewNote?: string;
  screenshots?: string[];
  // Stage 2
  accountId?: string | null;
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
  stopLoss: string;
  takeProfit: string;
  session: string;
  emotion: string;
  confidence: string;
  followedRules: "yes" | "no" | "";
  reviewNote: string;
  screenshots: string;
  accountId: string;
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

function pick(raw: Record<string, unknown>, keys: string[]): unknown {
  // direct match first
  for (const k of keys) {
    if (k in raw && raw[k] !== undefined && raw[k] !== null && raw[k] !== "") return raw[k];
  }
  // case-insensitive / normalized match (handles CSV headers like "Trade Date", "Pair")
  const norm = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const wanted = new Set(keys.map(norm));
  for (const [rk, rv] of Object.entries(raw)) {
    if (rv === undefined || rv === null || rv === "") continue;
    if (wanted.has(norm(rk))) return rv;
  }
  return undefined;
}

function asString(v: unknown): string | null {
  if (typeof v === "string") {
    const t = v.trim();
    return t ? t : null;
  }
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const t = v.trim().replace(/,/g, "");
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asTags(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => asString(x)).filter((x): x is string => !!x);
  if (typeof v === "string") return v.split(/[|,]/).map((s) => s.trim()).filter(Boolean);
  return [];
}

function parseDateTime(v: unknown): { date: string | null; time: string | null } {
  const s = asString(v);
  if (!s) return { date: null, time: null };
  // YYYY-MM-DD or YYYY-MM-DDTHH:mm...
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}:\d{2})(?::\d{2})?)?/);
  if (m) return { date: m[1], time: m[2] ?? null };
  // Try Date parse as fallback
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const pad = (n: number) => String(n).padStart(2, "0");
    return {
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    };
  }
  return { date: null, time: null };
}

function normalizeDirection(v: unknown): TradeDirection {
  const s = asString(v)?.toLowerCase();
  if (!s) return "long";
  if (["short", "sell", "s", "bear", "bearish"].includes(s)) return "short";
  return "long"; // long/buy/l/bull/bullish/default
}

export function normalizeTrade(raw: unknown): Trade | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;

  const symbol = asString(pick(r, ["symbol", "pair", "ticker", "instrument", "asset", "market"])) ?? "";
  const dt = parseDateTime(pick(r, ["date", "trade_date", "open_date", "close_date", "open_time", "close_time", "created_at", "timestamp", "datetime"]));
  const time = asString(pick(r, ["time", "trade_time"])) ?? dt.time ?? "";
  const date = dt.date ?? todayISO();

  const direction = normalizeDirection(pick(r, ["direction", "side", "trade_type", "type", "position"]));
  const entryPrice = asNumber(pick(r, ["entryPrice", "entry_price", "openPrice", "open_price", "entry", "open", "price"]));
  const exitPrice = asNumber(pick(r, ["exitPrice", "exit_price", "closePrice", "close_price", "close", "exit"]));
  const size = asNumber(pick(r, ["size", "volume", "qty", "quantity", "lot", "lots", "position_size", "units"]));
  const fees = asNumber(pick(r, ["fees", "commission", "swap", "fee", "commissions"]));
  let pnl = asNumber(pick(r, ["pnl", "profit", "pl", "net_pnl", "netPnl", "realised_pnl", "realized_pnl", "p_l"]));

  // If no explicit pnl but we have prices+size, compute it.
  if (pnl == null) {
    pnl = computePnl({ direction, entryPrice, exitPrice, size, fees });
  }

  const setup = asString(pick(r, ["setup", "strategy", "playbook", "system"])) ?? "";
  const notes = asString(pick(r, ["notes", "comment", "note", "description", "journal"])) ?? "";
  const tags = asTags(pick(r, ["tags", "mistake_tags", "labels"]));

  const stopLoss = asNumber(pick(r, ["stopLoss", "stop_loss", "sl"]));
  const takeProfit = asNumber(pick(r, ["takeProfit", "take_profit", "tp"]));
  const session = asString(pick(r, ["session", "trading_session", "market_session"])) ?? "";
  const emotion = asString(pick(r, ["emotion", "mood", "emotion_tag"])) ?? "";
  const confidenceRaw = asNumber(pick(r, ["confidence", "confidence_rating"]));
  const confidence = confidenceRaw == null ? null : Math.min(5, Math.max(1, Math.round(confidenceRaw)));
  const followedRulesRaw = pick(r, ["followedRules", "followed_rules", "rule_followed", "rules_followed"]);
  const followedRules = typeof followedRulesRaw === "boolean" ? followedRulesRaw
    : typeof followedRulesRaw === "string" ? (["yes", "true", "1"].includes(followedRulesRaw.toLowerCase()) ? true : ["no", "false", "0"].includes(followedRulesRaw.toLowerCase()) ? false : null)
    : null;
  const reviewNote = asString(pick(r, ["reviewNote", "review_note", "post_trade_review", "reflection"])) ?? "";
  const screenshots = asTags(pick(r, ["screenshots", "screenshot_paths", "images", "image_paths"]));
  const accountId = asString(pick(r, ["accountId", "account_id"])) ?? null;

  const createdAt = asNumber(pick(r, ["createdAt", "created_at"])) ?? Date.now();
  const updatedAt = asNumber(pick(r, ["updatedAt", "updated_at"])) ?? createdAt;
  const id = asString(pick(r, ["id", "trade_id", "uuid"])) ?? createId();

  // Reject rows that carry no meaningful trade signal (prevents fake blank imports).
  const hasSignal = Boolean(
    symbol ||
    asString(pick(r, ["date", "trade_date", "open_date", "close_date", "open_time", "close_time", "created_at", "timestamp", "datetime"])) ||
    pnl != null || entryPrice != null || exitPrice != null || size != null ||
    setup || notes || tags.length > 0
  );
  if (!hasSignal) return null;

  return { id, date, time, symbol, direction, entryPrice, exitPrice, size, fees, pnl, setup, notes, tags, createdAt, updatedAt, stopLoss, takeProfit, session, emotion, confidence, followedRules, reviewNote, screenshots, accountId };
}

export function normalizeTrades(raw: unknown): Trade[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeTrade).filter((t): t is Trade => t !== null);
}

export function tradeToForm(t: Trade): TradeFormValues {
  const s = (v: number | null | undefined) => (v == null ? "" : String(v));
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
    stopLoss: s(t.stopLoss),
    takeProfit: s(t.takeProfit),
    session: t.session ?? "",
    emotion: t.emotion ?? "",
    confidence: s(t.confidence),
    followedRules: t.followedRules == null ? "" : t.followedRules ? "yes" : "no",
    reviewNote: t.reviewNote ?? "",
    screenshots: (t.screenshots ?? []).join("\n"),
    accountId: t.accountId ?? "",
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
    stopLoss: "",
    takeProfit: "",
    session: "",
    emotion: "",
    confidence: "",
    followedRules: "",
    reviewNote: "",
    screenshots: "",
    accountId: "",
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
  const confidenceNum = toNum(form.confidence);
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
    stopLoss: toNum(form.stopLoss),
    takeProfit: toNum(form.takeProfit),
    session: form.session.trim(),
    emotion: form.emotion.trim(),
    confidence: confidenceNum == null ? null : Math.min(5, Math.max(1, Math.round(confidenceNum))),
    followedRules: form.followedRules === "yes" ? true : form.followedRules === "no" ? false : null,
    reviewNote: form.reviewNote.trim(),
    screenshots: form.screenshots.split(/[\n,]/).map((s) => s.trim()).filter(Boolean),
    accountId: form.accountId.trim() || null,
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
