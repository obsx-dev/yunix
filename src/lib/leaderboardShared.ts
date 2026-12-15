export type TimeframeBucket = "today" | "week" | "month" | "all";
export type LeaderboardMarket = "all" | "cfds" | "futures" | "perpetuals";
export type LeaderboardAccountSize = "all" | "lt100" | "100_199" | "200_399" | "400p";

export interface LeaderboardEntryRow {
  user_id: string;
  account_id: string;
  account_label: string;
  display_name: string;
  market: string;
  account_size: number;
  timeframe_bucket: TimeframeBucket;
  pnl: number;
  win_rate: number;
  profit_factor: number | null;
  win_streak: number;
  trades_count: number;
  is_public: boolean;
  updated_at?: string;
}

export interface PortfolioSnapshotRow {
  user_id: string;
  display_name: string;
  badge: string | null;
  market: string;
  account_tier: string | null;
  win_rate: number;
  profit_factor: number | null;
  top_symbols: string[];
  equity_series: { t: string; v: number }[];
  pnl: number;
  trades_count: number;
  win_streak: number;
  is_public: boolean;
  updated_at?: string;
}

export const LEADERBOARD_TABLE = "leaderboard_entries" as const;
export const PORTFOLIO_SNAPSHOT_TABLE = "shared_portfolio_snapshots" as const;

export const LEADERBOARD_SELECT =
  "user_id,account_id,account_label,display_name,market,account_size,timeframe_bucket,pnl,win_rate,profit_factor,win_streak,trades_count,is_public,updated_at" as const;

export const PORTFOLIO_SNAPSHOT_SELECT =
  "user_id,display_name,badge,market,account_tier,win_rate,profit_factor,top_symbols,equity_series,pnl,trades_count,win_streak,is_public,updated_at" as const;

export type LeaderboardFilters = {
  timeframe: TimeframeBucket;
  market?: LeaderboardMarket;
  accountSize?: LeaderboardAccountSize;
  limit?: number;
};

function accountSizeRange(size: LeaderboardAccountSize | undefined): { min?: number; max?: number } {
  switch (size) {
    case "lt100": return { min: 0, max: 99999.99 };
    case "100_199": return { min: 100000, max: 199999.99 };
    case "200_399": return { min: 200000, max: 399999.99 };
    case "400p": return { min: 400000 };
    default: return {};
  }
}

// Minimal Supabase-like query builder interface (works with @supabase/supabase-js client)
type QueryResult<T> = Promise<{ data: T | null; error: { message: string } | null }>;
type QueryBuilder<T> = {
  select: (cols: string) => QueryBuilder<T>;
  eq: (col: string, val: unknown) => QueryBuilder<T>;
  gte: (col: string, val: unknown) => QueryBuilder<T>;
  lte: (col: string, val: unknown) => QueryBuilder<T>;
  order: (col: string, opts: { ascending: boolean }) => QueryBuilder<T>;
  limit: (n: number) => QueryBuilder<T>;
  maybeSingle: () => QueryResult<T extends Array<infer U> ? U : T>;
} & QueryResult<T>;

type SupabaseLike = {
  from: (table: string) => QueryBuilder<unknown[]>;
};

/**
 * Shared leaderboard query used by both the Yunix desktop app and yunixofficial.com.
 * - Filters by timeframe_bucket (required), market, and account_size.
 * - Sorted by pnl DESC (live ranking).
 * - Public-safe: relies on RLS (leaderboard_entries SELECT is public).
 */
export async function fetchLeaderboardEntries(
  client: SupabaseLike,
  filters: LeaderboardFilters,
): Promise<{ data: LeaderboardEntryRow[]; error: string | null }> {
  let q = client
    .from(LEADERBOARD_TABLE)
    .select(LEADERBOARD_SELECT)
    .eq("timeframe_bucket", filters.timeframe);

  const market = filters.market && filters.market !== "all" ? filters.market : null;
  if (market) q = q.eq("market", market);

  const { min, max } = accountSizeRange(filters.accountSize);
  if (typeof min === "number") q = q.gte("account_size", min);
  if (typeof max === "number") q = q.lte("account_size", max);

  q = q.order("pnl", { ascending: false }).limit(filters.limit ?? 100);

  const { data, error } = await q;
  if (error) return { data: [], error: error.message || "Failed to load leaderboard." };
  return { data: (data || []) as LeaderboardEntryRow[], error: null };
}

/**
 * Shared public portfolio snapshot fetch.
 * RLS allows public SELECT only when is_public = true (or owner).
 */
export async function fetchPublicPortfolioSnapshot(
  client: SupabaseLike,
  userId: string,
): Promise<{ data: PortfolioSnapshotRow | null; error: string | null }> {
  const { data, error } = await client
    .from(PORTFOLIO_SNAPSHOT_TABLE)
    .select(PORTFOLIO_SNAPSHOT_SELECT)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return { data: null, error: error.message || "Failed to load portfolio snapshot." };
  return { data: (data as PortfolioSnapshotRow | null) ?? null, error: null };
}
