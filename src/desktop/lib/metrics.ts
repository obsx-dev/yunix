import type { Trade } from "./tradeTypes";

export type ClosedTrade = Trade & { pnl: number };

export function isClosed(t: Trade): t is ClosedTrade {
  return t.pnl != null && Number.isFinite(t.pnl);
}

export function pnlOf(t: Trade): number {
  return t.pnl ?? 0;
}

export function netPnl(trades: Trade[]): number {
  let sum = 0;
  for (const t of trades) sum += pnlOf(t);
  return sum;
}

export interface EquityPoint {
  date: string;
  value: number;
  id: string;
  pnl: number;
}

export interface TradeStats {
  closed: ClosedTrade[];
  openCount: number;
  wins: ClosedTrade[];
  losses: ClosedTrade[];
  breakeven: ClosedTrade[];
  net: number;
  grossWin: number;
  grossLoss: number; // positive number (magnitude)
  profitFactor: number | null; // Infinity when grossLoss==0 and grossWin>0
  winRate: number | null; // percent 0-100
  avgWin: number | null;
  avgLoss: number | null; // negative number
  avgTrade: number | null;
  expectancy: number | null;
  maxDrawdown: number; // positive magnitude
  equityCurve: EquityPoint[];
}

export function sortByTradeTime(a: Trade, b: Trade): number {
  const da = `${a.date} ${a.time || ""}`;
  const db = `${b.date} ${b.time || ""}`;
  if (da < db) return -1;
  if (da > db) return 1;
  return a.createdAt - b.createdAt;
}

export function computeTradeStats(trades: Trade[]): TradeStats {
  const closed = trades.filter(isClosed).sort(sortByTradeTime);
  const openCount = trades.length - closed.length;
  const wins = closed.filter((t) => t.pnl > 0);
  const losses = closed.filter((t) => t.pnl < 0);
  const breakeven = closed.filter((t) => t.pnl === 0);
  const net = closed.reduce((s, t) => s + t.pnl, 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null;
  const winRate = closed.length ? (wins.length / closed.length) * 100 : null;
  const avgWin = wins.length ? grossWin / wins.length : null;
  const avgLoss = losses.length ? -(grossLoss / losses.length) : null;
  const avgTrade = closed.length ? net / closed.length : null;
  const expectancy = winRate != null && avgWin != null && avgLoss != null
    ? (winRate / 100) * avgWin + (1 - winRate / 100) * avgLoss
    : null;

  let cum = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const equityCurve: EquityPoint[] = closed.map((t) => {
    cum += t.pnl;
    if (cum > peak) peak = cum;
    const dd = peak - cum;
    if (dd > maxDrawdown) maxDrawdown = dd;
    return { date: t.date, value: cum, id: t.id, pnl: t.pnl };
  });

  return {
    closed, openCount, wins, losses, breakeven,
    net, grossWin, grossLoss, profitFactor, winRate,
    avgWin, avgLoss, avgTrade, expectancy, maxDrawdown, equityCurve,
  };
}

export interface SymbolStat {
  symbol: string;
  trades: number;
  wins: number;
  net: number;
}

export function groupBySymbol(trades: Trade[]): SymbolStat[] {
  const by = new Map<string, SymbolStat>();
  for (const t of trades.filter(isClosed)) {
    const symbol = t.symbol || "(none)";
    const e = by.get(symbol) || { symbol, trades: 0, wins: 0, net: 0 };
    e.trades += 1;
    e.net += t.pnl;
    if (t.pnl > 0) e.wins += 1;
    by.set(symbol, e);
  }
  return [...by.values()].sort((a, b) => b.net - a.net);
}

export interface WeekdayStat {
  name: string;
  net: number;
  trades: number;
}

export function groupByWeekday(trades: Trade[]): WeekdayStat[] {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const out = days.map((name) => ({ name, net: 0, trades: 0 }));
  for (const t of trades.filter(isClosed)) {
    const d = new Date(t.date + "T00:00:00");
    if (Number.isNaN(d.getTime())) continue;
    const idx = d.getDay();
    out[idx].net += t.pnl;
    out[idx].trades += 1;
  }
  return out;
}

export function tradeFingerprint(t: Pick<Trade, "date" | "time" | "symbol" | "direction" | "entryPrice" | "exitPrice" | "size" | "pnl">): string {
  const norm = (v: unknown) => (v == null ? "" : String(v)).trim().toLowerCase();
  return [norm(t.date), norm(t.time), norm(t.symbol), norm(t.direction), norm(t.entryPrice), norm(t.exitPrice), norm(t.size), norm(t.pnl)].join("|");
}

export interface SessionStat {
  name: string;
  net: number;
  trades: number;
  wins: number;
}

export function groupBySession(trades: Trade[]): SessionStat[] {
  const by = new Map<string, SessionStat>();
  for (const t of trades.filter(isClosed)) {
    const name = (t.session || "Unspecified").trim() || "Unspecified";
    const e = by.get(name) || { name, trades: 0, wins: 0, net: 0 };
    e.trades += 1;
    e.net += t.pnl;
    if (t.pnl > 0) e.wins += 1;
    by.set(name, e);
  }
  return [...by.values()].sort((a, b) => b.net - a.net);
}
