import type { MarketTimeframe, OhlcVolumePoint } from "./marketTypes";

export type BybitCategory = "linear" | "spot";

export function bybitWsInterval(tf: MarketTimeframe): string {
  switch (tf) {
    case "1m": return "1";
    case "5m": return "5";
    case "15m": return "15";
    case "1h": return "60";
    case "4h": return "240";
    case "1D": return "D";
    default: return "60";
  }
}

export function bybitWsUrl(category: BybitCategory): string {
  return category === "spot"
    ? "wss://stream.bybit.com/v5/public/spot"
    : "wss://stream.bybit.com/v5/public/linear";
}

export function parseBybitWsKline(msg: unknown): OhlcVolumePoint | null {
  if (!msg || typeof msg !== "object") return null;
  const m = msg as Record<string, unknown>;
  const topic = String(m.topic ?? "");
  if (!topic.startsWith("kline.")) return null;
  const data = Array.isArray(m.data) ? m.data[0] : m.data;
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const start = Number(d.start);
  const open = Number(d.open);
  const high = Number(d.high);
  const low = Number(d.low);
  const close = Number(d.close);
  const volume = d.volume == null ? null : Number(d.volume);
  if (![start, open, high, low, close].every(Number.isFinite)) return null;
  return { time: Math.floor(start / 1000), open, high, low, close, volume: Number.isFinite(volume as number) ? (volume as number) : null };
}

export interface BybitInstrument {
  symbol: string;
  status: string;
  baseCoin?: string;
  quoteCoin?: string;
}

export async function fetchBybitInstruments(category: BybitCategory, search: string): Promise<BybitInstrument[]> {
  const q = search.trim().toUpperCase();
  const url = `https://api.bybit.com/v5/market/instruments-info?category=${encodeURIComponent(category)}${q ? `&symbol=${encodeURIComponent(q)}` : ""}&limit=200`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Bybit instruments HTTP ${res.status}`);
  const body = await res.json() as { retCode?: number; retMsg?: string; result?: { list?: Array<Record<string, unknown>> } };
  if (body?.retCode !== 0) throw new Error(body?.retMsg || "Bybit instruments error");
  const list = Array.isArray(body?.result?.list) ? body.result.list : [];
  let items: BybitInstrument[] = list.map((it: Record<string, unknown>) => ({
    symbol: String(it?.symbol ?? "").toUpperCase(),
    status: String(it?.status ?? ""),
    baseCoin: it?.baseCoin,
    quoteCoin: it?.quoteCoin,
  })).filter((it: BybitInstrument) => it.symbol && it.status === "Trading");
  if (q) {
    items = items.filter((it) => it.symbol.includes(q));
  }
  return items.slice(0, 50);
}
