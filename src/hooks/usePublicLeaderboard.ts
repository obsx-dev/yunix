import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchLeaderboardEntries,
  fetchPublicPortfolioSnapshot,
  type LeaderboardEntryRow,
  type PortfolioSnapshotRow,
  type LeaderboardFilters,
} from "@/lib/leaderboardShared";

/**
 * Web (yunixofficial.com) leaderboard hook.
 * Uses the same shared query as the desktop app:
 * timeframe_bucket + market + account_size filters, ordered by pnl DESC.
 * Read-only public data (RLS allows public SELECT on leaderboard_entries).
 */
export function usePublicLeaderboard(filters: LeaderboardFilters) {
  const [rows, setRows] = useState<LeaderboardEntryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      const { data, error } = await fetchLeaderboardEntries(supabase as unknown as Parameters<typeof fetchLeaderboardEntries>[0], filters);
      if (cancelled) return;
      setRows(data);
      setError(error);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [filters.timeframe, filters.market, filters.accountSize, filters.limit]);

  return { rows, loading, error };
}

export function usePublicPortfolioSnapshot(userId: string | null | undefined) {
  const [row, setRow] = useState<PortfolioSnapshotRow | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!userId) { setRow(null); setError(null); setLoading(false); return; }
      setLoading(true);
      const { data, error } = await fetchPublicPortfolioSnapshot(supabase as unknown as Parameters<typeof fetchPublicPortfolioSnapshot>[0], userId);
      if (cancelled) return;
      setRow(data);
      setError(error);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [userId]);

  return { row, loading, error };
}
