/**
 * Bybit market data adapter (frontend).
 * - Historical klines via public REST /v5/market/kline (chronological asc)
 * - Pagination backward via `end` (1000 bars/request cap)
 * - In-memory + localStorage daily-bucket persistence per chart
 * - Rate-limit (429 / retCode 10006) exponential backoff + retry
 * - Request dedupe/inflight coalescing + TTL cache
 */

import type { MarketTimeframe, OhlcVolumePoint } from "./marketTypes";
import { sortAndDedupeCandles } from "./marketTypes";
import type { BybitCategory } from "./bybitPublic";

export type BybitKlineCategory = BybitCategory; // "linear" | "spot"

export interface BybitFetchResult {
  candles: OhlcVolumePoint[];
  source: "cache" | "network" | "merged";
  fetchedAtMs: number;
  rateLimited: boolean;
  warnings: string[];
}

interface CacheEntry {
  candles: OhlcVolumePoint[];
  fetchedAtMs: number;
}

interface InflightEntry {
  promise: Promise<BybitFetchResult>;
}

const MEMORY_TTL_MS = 15_000; // fresh-enough window to avoid REST spam on quick switches
const MAX_RETRIES = 4;
const BASE_BACKOFF_MS = 800;
const MAX_BACKOFF_MS = 12_000;
const STORAGE_PREFIX = "yunix.candles.v1";
const STORAGE_INDEX_PREFIX = "yunix.candles.idx.v1";
// Per-chart total bar cap to control quota (generous but bounded).
const MAX_STORED_BARS = 6000;
// Per-day bucket max days to keep (safety net).
const MAX_DAY_BUCKETS = 45;

const memoryCache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<OhlcVolumePoint[]>>();

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function jitter(ms: number): number {
  const delta = ms * 0.2;
  return Math.max(0, Math.round(ms + (Math.random() * 2 - 1) * delta));
}

function chartKey(category: BybitKlineCategory, symbol: string, interval: MarketTimeframe): string {
  return `${category}:${symbol.toUpperCase()}:${interval}`;
}

function dayKeyUtc(tsSec: number): string {
  const d = new Date(tsSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function storageBucketKey(key: string, day: string): string {
  return `${STORAGE_PREFIX}|${key}|${day}`;
}

function storageIndexKey(key: string): string {
  return `${STORAGE_INDEX_PREFIX}|${key}`;
}

export function bybitIntervalParam(tf: MarketTimeframe): string {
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

function intervalMs(tf: MarketTimeframe): number {
  switch (tf) {
    case "1m": return 60_000;
    case "5m": return 5 * 60_000;
    case "15m": return 15 * 60_000;
    case "1h": return 60 * 60_000;
    case "4h": return 4 * 60 * 60_000;
    case "1D": return 24 * 60 * 60_000;
    default: return 60 * 60_000;
  }
}

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try { return JSON.parse(raw) as T; } catch { return null; }
}

function lsGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function lsSet(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
function lsRemove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

function readDayIndex(key: string): string[] {
  const raw = lsGet(storageIndexKey(key));
  const parsed = safeParseJson<string[]>(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((d) => typeof d === "string").sort();
}

function writeDayIndex(key: string, days: string[]): void {
  lsSet(storageIndexKey(key), JSON.stringify(days.slice().sort()));
}

function readBucket(key: string, day: string): OhlcVolumePoint[] {
  const raw = lsGet(storageBucketKey(key, day));
  const parsed = safeParseJson<OhlcVolumePoint[]>(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((c) => c && Number.isFinite(c.time) && Number.isFinite(c.open) && Number.isFinite(c.high) && Number.isFinite(c.low) && Number.isFinite(c.close));
}

function writeBucket(key: string, day: string, candles: OhlcVolumePoint[]): boolean {
  return lsSet(storageBucketKey(key, day), JSON.stringify(candles));
}

function pruneIndexDays(key: string, days: string[], keepDays: string[]): string[] {
  const keep = new Set(keepDays);
  for (const d of days) {
    if (!keep.has(d)) lsRemove(storageBucketKey(key, d));
  }
  writeDayIndex(key, keepDays);
  return keepDays;
}

/**
 * Load all persisted candles for a chart key from daily localStorage buckets.
 * Returns sorted deduped candles (ascending).
 */
export function loadPersistedCandles(category: BybitKlineCategory, symbol: string, interval: MarketTimeframe): OhlcVolumePoint[] {
  const key = chartKey(category, symbol, interval);
  const days = readDayIndex(key);
  if (days.length === 0) return [];
  const all: OhlcVolumePoint[] = [];
  for (const day of days) {
    const bucket = readBucket(key, day);
    for (const c of bucket) all.push(c);
  }
  return sortAndDedupeCandles(all);
}

export interface PersistResult {
  ok: boolean;
  pruned: boolean;
  storedBars: number;
  warning?: string;
}

/**
 * Persist candles into daily buckets (merge + dedupe). Handles quota by pruning oldest days.
 */
export function persistCandles(
  category: BybitKlineCategory,
  symbol: string,
  interval: MarketTimeframe,
  candles: OhlcVolumePoint[],
): PersistResult {
  const key = chartKey(category, symbol, interval);
  if (!candles.length) return { ok: true, pruned: false, storedBars: 0 };

  // Merge with existing persisted data so we don't lose older days not present in memory.
  const existing = loadPersistedCandles(category, symbol, interval);
  let merged = sortAndDedupeCandles([...existing, ...candles]);

  let pruned = false;
  if (merged.length > MAX_STORED_BARS) {
    merged = merged.slice(-MAX_STORED_BARS);
    pruned = true;
  }

  // Bucket by UTC day.
  const byDay = new Map<string, OhlcVolumePoint[]>();
  for (const c of merged) {
    const dk = dayKeyUtc(c.time);
    let arr = byDay.get(dk);
    if (!arr) { arr = []; byDay.set(dk, arr); }
    arr.push(c);
  }

  let days = Array.from(byDay.keys()).sort();
  if (days.length > MAX_DAY_BUCKETS) {
    const drop = days.slice(0, days.length - MAX_DAY_BUCKETS);
    for (const d of drop) byDay.delete(d);
    days = days.slice(-MAX_DAY_BUCKETS);
    pruned = true;
  }

  // Remove buckets that are no longer in index.
  const prevDays = readDayIndex(key);
  for (const d of prevDays) {
    if (!byDay.has(d)) lsRemove(storageBucketKey(key, d));
  }

  // Write buckets, handling quota by pruning oldest.
  let writeOk = true;
  for (const day of days) {
    const bucket = byDay.get(day) ?? [];
    const ok = writeBucket(key, day, bucket);
    if (!ok) { writeOk = false; break; }
  }

  if (!writeOk) {
    // Quota pressure: prune oldest day buckets until it fits or only 1 day remains.
    const remaining = days.slice();
    while (remaining.length > 1) {
      const oldest = remaining.shift()!;
      byDay.delete(oldest);
      lsRemove(storageBucketKey(key, oldest));
      pruned = true;
      let okAll = true;
      for (const day of remaining) {
        const bucket = byDay.get(day) ?? [];
        if (!writeBucket(key, day, bucket)) { okAll = false; break; }
      }
      if (okAll) {
        days = remaining;
        writeOk = true;
        break;
      }
    }
    // Last resort: keep only the newest day, trimmed.
    if (!writeOk && remaining.length === 1) {
      const only = remaining[0];
      const trimmed = (byDay.get(only) ?? []).slice(-1500);
      byDay.set(only, trimmed);
      writeOk = writeBucket(key, only, trimmed);
      days = [only];
      pruned = true;
    }
  }

  writeDayIndex(key, days);

  // Compute stored bars count (approx from merged bounded by what we planned to store).
  const storedBars = Array.from(byDay.values()).reduce((n, arr) => n + arr.length, 0);
  return {
    ok: writeOk,
    pruned,
    storedBars,
    warning: !writeOk
      ? "Local storage quota reached; some history could not be persisted."
      : pruned
        ? "Local history pruned to fit storage limits."
        : undefined,
  };
}

function isRateLimit(retCode: number, status: number): boolean {
  if (status === 429) return true;
  // Bybit common rate-limit / too-many-visits codes.
  return retCode === 10006 || retCode === 10018 || retCode === 10016;
}

function parseBybitKlineList(result: unknown): OhlcVolumePoint[] {
  const list = Array.isArray(result?.list) ? result.list : [];
  const out: OhlcVolumePoint[] = [];
  for (const row of list) {
    // Bybit v5 kline row: [start, open, high, low, close, volume, turnover]
    const arr = Array.isArray(row) ? row : null;
    if (!arr || arr.length < 5) continue;
    const startMs = Number(arr[0]);
    const open = Number(arr[1]);
    const high = Number(arr[2]);
    const low = Number(arr[3]);
    const close = Number(arr[4]);
    const volume = arr[5] == null ? null : Number(arr[5]);
    if (![startMs, open, high, low, close].every(Number.isFinite)) continue;
    out.push({
      time: Math.floor(startMs / 1000),
      open, high, low, close,
      volume: Number.isFinite(volume as number) ? (volume as number) : null,
    });
  }
  // Bybit returns desc (latest first). Normalize to asc.
  return sortAndDedupeCandles(out);
}

export interface FetchKlinesParams {
  category: BybitKlineCategory;
  symbol: string;
  interval: MarketTimeframe;
  /** unix ms, inclusive upper bound (Bybit `end`) */
  endMs?: number;
  /** unix ms, inclusive lower bound (Bybit `start`) */
  startMs?: number;
  /** max 1000 */
  limit?: number;
  signal?: AbortSignal;
}

/**
 * Fetch a single Bybit kline page with rate-limit backoff.
 */
export async function fetchBybitKlinesPage(params: FetchKlinesParams): Promise<OhlcVolumePoint[]> {
  const { category, symbol, interval, endMs, startMs, limit = 1000, signal } = params;
  const sym = symbol.toUpperCase().trim();
  const cappedLimit = Math.max(1, Math.min(1000, Math.floor(limit)));

  const url = new URL("https://api.bybit.com/v5/market/kline");
  url.searchParams.set("category", category);
  url.searchParams.set("symbol", sym);
  url.searchParams.set("interval", bybitIntervalParam(interval));
  url.searchParams.set("limit", String(cappedLimit));
  if (endMs != null && Number.isFinite(endMs)) url.searchParams.set("end", String(Math.floor(endMs)));
  if (startMs != null && Number.isFinite(startMs)) url.searchParams.set("start", String(Math.floor(startMs)));

  let attempt = 0;
  let lastErr: Error | null = null;
  while (attempt <= MAX_RETRIES) {
    attempt += 1;
    try {
      const res = await fetch(url.toString(), { method: "GET", signal });
      const status = res.status;
      let body: unknown = null;
      try { body = await res.json(); } catch { body = null; }
      const retCode = Number(body?.retCode ?? 0);

      if (status === 429 || isRateLimit(retCode, status)) {
        const retryAfterHeader = res.headers.get("retry-after");
        const retryAfterMs = retryAfterHeader ? Number(retryAfterHeader) * 1000 : NaN;
        const backoff = Number.isFinite(retryAfterMs) && retryAfterMs > 0
          ? Math.min(MAX_BACKOFF_MS, retryAfterMs)
          : Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt - 1));
        if (attempt > MAX_RETRIES) throw new Error(`Bybit rate limited (HTTP ${status} retCode ${retCode}).`);
        await sleep(jitter(backoff));
        continue;
      }

      if (!res.ok) {
        // Transient 5xx: retry
        if (status >= 500 && status <= 599 && attempt <= MAX_RETRIES) {
          await sleep(jitter(Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt - 1))));
          continue;
        }
        throw new Error(`Bybit kline HTTP ${status}${b?.retMsg ? `: ${b.retMsg}` : ""}`);
      }

      if (retCode !== 0) {
        // Some retCodes are transient; retry a couple times.
        if (attempt <= MAX_RETRIES && (retCode >= 10000 || retCode === -1)) {
          await sleep(jitter(Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt - 1))));
          continue;
        }
        throw new Error(`Bybit kline error ${retCode}: ${body?.retMsg ?? "Unknown error"}`);
      }

      return parseBybitKlineList(body?.result);
    } catch (err) {
      if (signal?.aborted) throw err instanceof Error ? err : new Error(String(err));
      lastErr = err instanceof Error ? err : new Error(String(err));
      const msg = lastErr.message.toLowerCase();
      const transient = msg.includes("network") || msg.includes("failed to fetch") || msg.includes("timeout") || msg.includes("econn");
      if (transient && attempt <= MAX_RETRIES) {
        await sleep(jitter(Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt - 1))));
        continue;
      }
      if (attempt > MAX_RETRIES) break;
      // For non-transient errors, don't spin forever.
      if (!transient) break;
    }
  }
  throw lastErr ?? new Error("Bybit kline request failed.");
}

export interface FetchRecentParams {
  category: BybitKlineCategory;
  symbol: string;
  interval: MarketTimeframe;
  /** How many bars to request (max 1000). */
  limit?: number;
  force?: boolean;
}

function memKey(category: BybitKlineCategory, symbol: string, interval: MarketTimeframe): string {
  return `recent|${chartKey(category, symbol, interval)}`;
}

function getMem(key: string): CacheEntry | null {
  const e = memoryCache.get(key);
  if (!e) return null;
  if (Date.now() - e.fetchedAtMs > MEMORY_TTL_MS) return null;
  return e;
}
function setMem(key: string, candles: OhlcVolumePoint[]): void {
  memoryCache.set(key, { candles, fetchedAtMs: Date.now() });
}

/**
 * Fetch recent candles (latest page) with in-memory TTL cache + inflight dedupe.
 * Persists merged result to localStorage daily buckets.
 */
export async function fetchRecentBybitKlines(params: FetchRecentParams): Promise<BybitFetchResult> {
  const { category, symbol, interval, limit = 1000, force = false } = params;
  const key = chartKey(category, symbol, interval);
  const mKey = memKey(category, symbol, interval);
  const now = Date.now();

  if (!force) {
    const mem = getMem(mKey);
    if (mem) {
      return { candles: mem.candles, source: "cache", fetchedAtMs: mem.fetchedAtMs, rateLimited: false, warnings: [] };
    }
  }

  const inflightKey = `recent:${key}:${limit}`;
  const existing = inflight.get(inflightKey);
  if (existing) {
    const candles = await existing;
    return { candles, source: "cache", fetchedAtMs: Date.now(), rateLimited: false, warnings: [] };
  }

  const p = (async () => {
    const fetched = await fetchBybitKlinesPage({ category, symbol, interval, limit: Math.min(1000, limit) });
    return fetched;
  })();
  inflight.set(inflightKey, p);

  try {
    const fetched = await p;
    // Merge with persisted history so we never lose accumulated older bars.
    const persisted = loadPersistedCandles(category, symbol, interval);
    const merged = sortAndDedupeCandles([...persisted, ...fetched]);
    const persist = persistCandles(category, symbol, interval, merged);
    setMem(mKey, merged);
    const warnings: string[] = [];
    if (persist.warning) warnings.push(persist.warning);
    return { candles: merged, source: "merged", fetchedAtMs: now, rateLimited: false, warnings };
  } finally {
    inflight.delete(inflightKey);
  }
}

export interface FetchOlderParams {
  category: BybitKlineCategory;
  symbol: string;
  interval: MarketTimeframe;
  /** Oldest known candle time (seconds). We'll fetch bars ending before this. */
  beforeTimeSec: number;
  limit?: number;
}

/**
 * Fetch older candles ending before `beforeTimeSec` (pagination backward).
 * Merges into persistence and returns merged full set.
 */
export async function fetchOlderBybitKlines(params: FetchOlderParams): Promise<BybitFetchResult> {
  const { category, symbol, interval, beforeTimeSec, limit = 1000 } = params;
  const key = chartKey(category, symbol, interval);
  const endMs = Math.floor(beforeTimeSec * 1000) - 1;
  const inflightKey = `older:${key}:${endMs}:${limit}`;
  const existing = inflight.get(inflightKey);
  if (existing) {
    const candles = await existing;
    return { candles, source: "cache", fetchedAtMs: Date.now(), rateLimited: false, warnings: [] };
  }

  const p = (async () => {
    const fetched = await fetchBybitKlinesPage({ category, symbol, interval, endMs, limit: Math.min(1000, limit) });
    return fetched;
  })();
  inflight.set(inflightKey, p);

  try {
    const fetched = await p;
    const persisted = loadPersistedCandles(category, symbol, interval);
    const merged = sortAndDedupeCandles([...persisted, ...fetched]);
    const persist = persistCandles(category, symbol, interval, merged);
    setMem(memKey(category, symbol, interval), merged);
    const warnings: string[] = [];
    if (persist.warning) warnings.push(persist.warning);
    return { candles: merged, source: "merged", fetchedAtMs: Date.now(), rateLimited: false, warnings };
  } finally {
    inflight.delete(inflightKey);
  }
}

/**
 * Merge a single live bar into persisted storage (and memory cache).
 * Returns the merged candles for the chart key.
 */
export function mergeAndPersistLiveBar(
  category: BybitKlineCategory,
  symbol: string,
  interval: MarketTimeframe,
  bar: OhlcVolumePoint,
  current: OhlcVolumePoint[],
): { candles: OhlcVolumePoint[]; warning?: string } {
  // Merge into current in-memory array (dedupe by time).
  let next: OhlcVolumePoint[];
  if (!current.length) {
    next = [bar];
  } else {
    const last = current[current.length - 1];
    if (bar.time === last.time) {
      next = current.slice();
      next[next.length - 1] = bar;
    } else if (bar.time > last.time) {
      next = [...current, bar];
    } else {
      // out-of-order: insert/dedupe safely
      next = sortAndDedupeCandles([...current, bar]);
    }
  }
  // Keep memory bounded (but do not wipe to 1; keep generous window).
  if (next.length > MAX_STORED_BARS) next = next.slice(-MAX_STORED_BARS);

  // Persist: write only the affected day bucket(s) by merging with persisted set.
  // For efficiency, we persist the full merged set (bounded) via persistCandles which dedupes.
  const persist = persistCandles(category, symbol, interval, next);
  setMem(memKey(category, symbol, interval), next);
  return { candles: next, warning: persist.warning };
}

export function clearMemoryCache(): void {
  memoryCache.clear();
}

export function getChartKey(category: BybitKlineCategory, symbol: string, interval: MarketTimeframe): string {
  return chartKey(category, symbol, interval);
}
