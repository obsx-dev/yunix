export type MarketChartType = "candlestick" | "line" | "bar";

export type MarketTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1D";
export type AssetClass = "crypto" | "forex" | "commodity" | "equity";
export type ProviderId = "binance" | "bybit";
export type DataFreshness = "historical" | "delayed" | "realtime" | "unknown";
export type DrawingTool =
  | "crosshair"
  | "hline"
  | "trendline"
  | "fib"
  | "risk_reward"
  | "rectangle"
  | "measure"
  | "magnet"
  | "lock";

export interface HLineDrawing {
  id: string;
  type: "hline";
  price: number;
}

export interface TrendlineDrawing {
  id: string;
  type: "trendline";
  startTime: number;
  startPrice: number;
  endTime: number;
  endPrice: number;
}

export type ChartDrawing = HLineDrawing | TrendlineDrawing;

export interface OhlcPoint {
  time: number; // unix seconds (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface VolumePoint {
  time: number; // unix seconds (UTC)
  value: number;
  color?: string;
}

export interface OhlcVolumePoint extends OhlcPoint {
  volume?: number | null;
}

export interface MarketSeriesSnapshot {
  symbol: string;
  timeframe: MarketTimeframe;
  candles: OhlcVolumePoint[];
}

export interface ProviderCapability {
  id: ProviderId;
  displayName: string;
  assetClasses: AssetClass[];
  supportedTimeframes: string[];
  supportsHistorical: boolean;
  supportsLive: boolean;
  requiresApiKey: boolean;
  freeTier: boolean;
  enabled: boolean;
  statusReason: string | null;
  licenseNote: string;
}

export interface HistoricalRequest {
  provider: ProviderId;
  symbol: string;
  assetClass: AssetClass;
  timeframe: string;
  startTimeUtc?: number | null;
  endTimeUtc?: number | null;
  limit?: number | null;
  category?: "spot" | "linear" | "inverse" | null;
}

export interface HistoricalSeries {
  provider: ProviderId;
  symbol: string;
  timeframe: string;
  freshness: DataFreshness;
  sourceLabel: string;
  bars: OhlcVolumePoint[];
  fetchedAtMs: number;
  warnings: string[];
  rateLimit: { limited: boolean; retryAfterMs?: number | null; detail?: string | null } | null;
}

export interface ProviderError {
  code: string;
  message: string;
  provider?: ProviderId | null;
  retryAfterMs?: number | null;
}

export const DEFAULT_MARKET_SYMBOLS = [
  "BTCUSDT",
  "ETHUSDT",
  "SOLUSDT",
  "XRPUSDT",
  "BNBUSDT",
  "LINKUSDT",
  "AVAXUSDT",
  "DOGEUSDT",
  "ADAUSDT",
  "TONUSDT",
] as const;

export const TIMEFRAME_OPTIONS: { value: MarketTimeframe; label: string }[] = [
  { value: "1m", label: "1m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1H" },
  { value: "4h", label: "4H" },
  { value: "1D", label: "1D" },
];

export function toChartTime(unixSeconds: number): number {
  return Math.floor(unixSeconds);
}

export function sortAndDedupeCandles(candles: OhlcVolumePoint[]): OhlcVolumePoint[] {
  const byTime = new Map<number, OhlcVolumePoint>();
  for (const c of candles) {
    const t = toChartTime(c.time);
    if (!Number.isFinite(t)) continue;
    byTime.set(t, { ...c, time: t });
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export function isValidOhlcPoint(c: OhlcVolumePoint): boolean {
  return (
    Number.isFinite(c.time) &&
    Number.isFinite(c.open) &&
    Number.isFinite(c.high) &&
    Number.isFinite(c.low) &&
    Number.isFinite(c.close) &&
    c.high >= c.low
  );
}
