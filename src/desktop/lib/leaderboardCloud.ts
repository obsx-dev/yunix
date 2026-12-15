import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { TradingAccount } from "./accounts";
import type { Trade } from "./tradeTypes";
import {
  fetchLeaderboardEntries,
  fetchPublicPortfolioSnapshot,
  LEADERBOARD_TABLE,
  PORTFOLIO_SNAPSHOT_TABLE,
  type LeaderboardEntryRow,
  type PortfolioSnapshotRow,
  type TimeframeBucket,
} from "../../lib/leaderboardShared";

export type { TimeframeBucket, LeaderboardEntryRow, PortfolioSnapshotRow };

type CloudConfig = {
  /** @deprecated URL is configured via VITE_SUPABASE_URL env/defaults; not user-editable. */
  url: string;
  /** @deprecated Publishable key is configured via VITE_SUPABASE_PUBLISHABLE_KEY env/defaults; not user-editable. */
  publishableKey: string;
  accessToken?: string;
  refreshToken?: string;
  displayName?: string;
  sharePortfolio?: boolean;
};

const CFG_KEY = "yunix.cloud.leaderboard.v1";

// Public client config only (safe to ship in desktop/web). Never use service_role/secret keys here.
// Public project defaults (safe to ship): publishable/anon key is intentionally public.
const DEFAULT_SUPABASE_URL = "https://ounphbavkyrmotskydto.supabase.co";
const DEFAULT_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_MbFuDrSt5MKNVLtaiI0OvA_ZuxPzh7t";

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim();
const SUPABASE_PUBLISHABLE_KEY = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || DEFAULT_SUPABASE_PUBLISHABLE_KEY).trim();

export function getCloudPublicConfig(): { url: string; publishableKey: string; configured: boolean } {
  const url = SUPABASE_URL;
  const publishableKey = SUPABASE_PUBLISHABLE_KEY;
  return { url, publishableKey, configured: !!(url && publishableKey) };
}

export function loadCloudConfig(): CloudConfig {
  const env = getCloudPublicConfig();
  try {
    const raw = localStorage.getItem(CFG_KEY);
    if (!raw) return { url: env.url, publishableKey: env.publishableKey, sharePortfolio: false };
    const parsed = JSON.parse(raw);
    return {
      // Always use code/env defaults (never trust or require user-entered URL/key).
      url: env.url,
      publishableKey: env.publishableKey,
      accessToken: parsed.accessToken ? String(parsed.accessToken) : undefined,
      refreshToken: parsed.refreshToken ? String(parsed.refreshToken) : undefined,
      displayName: parsed.displayName ? String(parsed.displayName) : undefined,
      sharePortfolio: !!parsed.sharePortfolio,
    };
  } catch {
    return { url: env.url, publishableKey: env.publishableKey, sharePortfolio: false };
  }
}

export function saveCloudConfig(cfg: CloudConfig) {
  // Only persist safe user preferences/session tokens. Never persist URL/key from UI.
  const safe = {
    accessToken: cfg.accessToken,
    refreshToken: cfg.refreshToken,
    displayName: cfg.displayName,
    sharePortfolio: !!cfg.sharePortfolio,
  };
  localStorage.setItem(CFG_KEY, JSON.stringify(safe));
}

export function clearCloudSession() {
  const cfg = loadCloudConfig();
  saveCloudConfig({ ...cfg, accessToken: undefined, refreshToken: undefined });
}

export function isCloudConfigured(cfg: CloudConfig): boolean {
  return !!(cfg.url && cfg.publishableKey);
}

let _client: SupabaseClient | null = null;
let _clientKey = "";

export function getCloudClient(cfg: CloudConfig): SupabaseClient | null {
  if (!isCloudConfigured(cfg)) return null;
  const key = `${cfg.url}::${cfg.publishableKey}`;
  if (_client && _clientKey === key) return _client;
  _client = createClient(cfg.url, cfg.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  _clientKey = key;
  return _client;
}

export async function ensureCloudSession(cfg: CloudConfig): Promise<{ ok: boolean; userId?: string; error?: string }> {
  const client = getCloudClient(cfg);
  if (!client) return { ok: false, error: "Supabase is not configured (missing public URL/publishable key)." };
  if (!cfg.accessToken || !cfg.refreshToken) return { ok: false, error: "Not signed in." };
  const { data, error } = await client.auth.setSession({ access_token: cfg.accessToken, refresh_token: cfg.refreshToken });
  if (error || !data.session?.user) return { ok: false, error: error?.message || "Session invalid. Please sign in again." };
  // persist refreshed tokens
  saveCloudConfig({ ...cfg, accessToken: data.session.access_token, refreshToken: data.session.refresh_token });
  return { ok: true, userId: data.session.user.id };
}

export async function signInCloud(cfg: CloudConfig, email: string, password: string): Promise<{ ok: boolean; error?: string; userId?: string }> {
  const client = getCloudClient(cfg);
  if (!client) return { ok: false, error: "Supabase is not configured (missing public URL/publishable key)." };
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) return { ok: false, error: error?.message || "Sign in failed." };
  saveCloudConfig({
    ...cfg,
    accessToken: data.session.access_token,
    refreshToken: data.session.refresh_token,
    displayName: cfg.displayName || (data.user.email?.split("@")[0] ?? "Trader"),
  });
  return { ok: true, userId: data.user.id };
}

export async function signOutCloud(cfg: CloudConfig) {
  const client = getCloudClient(cfg);
  try { if (client && cfg.accessToken && cfg.refreshToken) { await client.auth.setSession({ access_token: cfg.accessToken, refresh_token: cfg.refreshToken }); await client.auth.signOut(); } } catch { /* ignore */ }
  clearCloudSession();
}

function tradeDate(t: Trade): Date | null {
  const raw = (t.date || "").trim();
  if (!raw) return null;
  const d = new Date(raw.length <= 10 ? raw + "T00:00:00" : raw);
  return Number.isNaN(d.getTime()) ? null : d;
}
function inBucket(t: Trade, bucket: TimeframeBucket): boolean {
  if (bucket === "all") return true;
  const d = tradeDate(t);
  if (!d) return false;
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (bucket === "today") return d >= start;
  if (bucket === "week") { start.setDate(start.getDate() - 7); return d >= start; }
  if (bucket === "month") { start.setMonth(start.getMonth() - 1); return d >= start; }
  return true;
}
function computeWinStreak(trades: Trade[]): number {
  const sorted = [...trades].filter((t) => t.pnl != null).sort((a, b) => (`${b.date} ${b.time || ""}`).localeCompare(`${a.date} ${a.time || ""}`));
  let streak = 0;
  for (const t of sorted) { if ((t.pnl ?? 0) > 0) streak++; else break; }
  return streak;
}

function summarize(account: TradingAccount, trades: Trade[], bucket: TimeframeBucket) {
  const scoped = trades.filter((t) => (t as unknown as { accountId?: string }).accountId === account.id && inBucket(t, bucket));
  const closed = scoped.filter((t) => t.pnl != null);
  const wins = closed.filter((t) => (t.pnl ?? 0) > 0);
  const losses = closed.filter((t) => (t.pnl ?? 0) < 0);
  const grossWin = wins.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + (t.pnl ?? 0), 0));
  const pnl = closed.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const winRate = closed.length ? (wins.length / closed.length) * 100 : 0;
  const profitFactor = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(4)) : (grossWin > 0 ? null : null);
  return { pnl: Number(pnl.toFixed(2)), winRate: Number(winRate.toFixed(2)), profitFactor, winStreak: computeWinStreak(scoped), tradesCount: closed.length, scopedClosed: closed };
}

function downsampleEquity(closed: Trade[], maxPoints = 20): { t: string; v: number }[] {
  const sorted = [...closed].sort((a, b) => (`${a.date} ${a.time || ""}`).localeCompare(`${b.date} ${b.time || ""}`));
  if (sorted.length === 0) return [];
  let cum = 0;
  const points = sorted.map((t) => { cum += t.pnl ?? 0; return { t: t.date, v: Number(cum.toFixed(2)) }; });
  if (points.length <= maxPoints) return points;
  const out: { t: string; v: number }[] = [];
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round((i * (points.length - 1)) / (maxPoints - 1));
    out.push(points[idx]);
  }
  return out;
}

export async function syncLeaderboard(cfg: CloudConfig, accounts: TradingAccount[], trades: Trade[]): Promise<{ ok: boolean; error?: string; synced?: number }> {
  const session = await ensureCloudSession(cfg);
  if (!session.ok || !session.userId) return { ok: false, error: session.error || "Not signed in." };
  const client = getCloudClient(cfg)!;
  const buckets: TimeframeBucket[] = ["today", "week", "month", "all"];
  const rows: LeaderboardEntryRow[] = [];
  for (const account of accounts) {
    for (const bucket of buckets) {
      const s = summarize(account, trades, bucket);
      rows.push({
        user_id: session.userId,
        account_id: account.id,
        account_label: account.name,
        display_name: cfg.displayName?.trim() || "Trader",
        market: (account.marketType || "cfds").toLowerCase(),
        account_size: Number(account.startingBalance || 0),
        timeframe_bucket: bucket,
        pnl: s.pnl,
        win_rate: s.winRate,
        profit_factor: s.profitFactor,
        win_streak: s.winStreak,
        trades_count: s.tradesCount,
        is_public: true, // leaderboard entries are aggregate-only (no raw trades)
      });
    }
  }
  if (rows.length === 0) return { ok: true, synced: 0 };
  const { error } = await client.from(LEADERBOARD_TABLE).upsert(rows, { onConflict: "user_id,account_id,timeframe_bucket" });
  if (error) return { ok: false, error: error.message };
  return { ok: true, synced: rows.length };
}

export async function syncPortfolioSnapshot(cfg: CloudConfig, accounts: TradingAccount[], trades: Trade[]): Promise<{ ok: boolean; error?: string }> {
  const session = await ensureCloudSession(cfg);
  if (!session.ok || !session.userId) return { ok: false, error: session.error || "Not signed in." };
  const client = getCloudClient(cfg)!;

  // pick primary account (most trades, fallback first)
  const ranked = accounts.map((a) => ({ a, count: trades.filter((t) => (t as unknown as { accountId?: string }).accountId === a.id && t.pnl != null).length }))
    .sort((x, y) => y.count - x.count);
  const primary = ranked[0]?.a || accounts[0];
  if (!primary) return { ok: false, error: "No account to share." };

  const s = summarize(primary, trades, "all");
  const symbolCounts = new Map<string, number>();
  for (const t of s.scopedClosed) { const sym = (t.symbol || "").toUpperCase(); if (sym) symbolCounts.set(sym, (symbolCounts.get(sym) || 0) + 1); }
  const topSymbols = [...symbolCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([sym]) => sym);
  const equitySeries = downsampleEquity(s.scopedClosed, 20);
  const tier = primary.startingBalance >= 400000 ? "400K+" : primary.startingBalance >= 200000 ? "200-399K" : primary.startingBalance >= 100000 ? "100-199K" : "<100K";

  const row: PortfolioSnapshotRow = {
    user_id: session.userId,
    display_name: cfg.displayName?.trim() || "Trader",
    badge: primary.phase || primary.type || null,
    market: (primary.marketType || "cfds").toLowerCase(),
    account_tier: tier,
    win_rate: s.winRate,
    profit_factor: s.profitFactor,
    top_symbols: topSymbols,
    equity_series: equitySeries,
    pnl: s.pnl,
    trades_count: s.tradesCount,
    win_streak: s.winStreak,
    is_public: !!cfg.sharePortfolio,
  };

  const { error } = await client.from(PORTFOLIO_SNAPSHOT_TABLE).upsert(row, { onConflict: "user_id" });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export async function fetchCloudLeaderboard(
  cfg: CloudConfig,
  timeframe: TimeframeBucket,
  filters?: { market?: "all" | "cfds" | "futures" | "perpetuals"; accountSize?: "all" | "lt100" | "100_199" | "200_399" | "400p" },
): Promise<{ ok: boolean; rows?: LeaderboardEntryRow[]; error?: string }> {
  const client = getCloudClient(cfg);
  if (!client) return { ok: false, error: "Supabase is not configured (missing public URL/publishable key)." };
  const { data, error } = await fetchLeaderboardEntries(client, {
    timeframe,
    market: filters?.market,
    accountSize: filters?.accountSize,
    limit: 100,
  });
  if (error) return { ok: false, error };
  return { ok: true, rows: data };
}

export async function fetchPortfolioSnapshot(cfg: CloudConfig, userId: string): Promise<{ ok: boolean; row?: PortfolioSnapshotRow | null; error?: string }> {
  const client = getCloudClient(cfg);
  if (!client) return { ok: false, error: "Supabase is not configured (missing public URL/publishable key)." };
  const { data, error } = await fetchPublicPortfolioSnapshot(client, userId);
  if (error) return { ok: false, error };
  return { ok: true, row: data };
}
