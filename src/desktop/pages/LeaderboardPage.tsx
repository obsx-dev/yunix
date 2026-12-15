import React, { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import type { Trade } from "../lib/tradeTypes";
import type { TradingAccount } from "../lib/accounts";
import {
  type TimeframeBucket,
  type LeaderboardEntryRow,
  type PortfolioSnapshotRow,
  loadCloudConfig,
  saveCloudConfig,
  isCloudConfigured,
  signInCloud,
  signOutCloud,
  syncLeaderboard,
  syncPortfolioSnapshot,
  fetchCloudLeaderboard,
  fetchPortfolioSnapshot,
} from "../lib/leaderboardCloud";

type RangeKey = TimeframeBucket;
type MarketKey = "all" | "cfds" | "futures" | "perpetuals";
type SizeKey = "all" | "lt100" | "100_199" | "200_399" | "400p";

interface Props {
  trades: Trade[];
  accounts: TradingAccount[];
}

interface Entry {
  id: string;
  userId?: string;
  name: string;
  tag: string;
  market: string;
  accountSize: number;
  pnl: number;
  trades: number;
  winRate: number; // 0-100
  profitFactor: number | null;
  winStreak: number;
  source: "local" | "sample" | "cloud";
  isPublic?: boolean;
}

const SAMPLE: Entry[] = [
  { id: "s1", name: "Apex Hunter", tag: "CFDs · US", market: "cfds", accountSize: 200000, pnl: 18420, trades: 142, winRate: 68, profitFactor: 2.4, winStreak: 9, source: "sample" },
  { id: "s2", name: "Nova Flow", tag: "Futures · UK", market: "futures", accountSize: 100000, pnl: 15310, trades: 118, winRate: 64, profitFactor: 2.1, winStreak: 7, source: "sample" },
  { id: "s3", name: "Zenith Capital", tag: "Perps · EU", market: "perpetuals", accountSize: 400000, pnl: 12980, trades: 96, winRate: 61, profitFactor: 1.9, winStreak: 6, source: "sample" },
  { id: "s4", name: "Ridge Trader", tag: "CFDs · CA", market: "cfds", accountSize: 50000, pnl: 11240, trades: 88, winRate: 59, profitFactor: 1.8, winStreak: 5, source: "sample" },
  { id: "s5", name: "Momentum Lab", tag: "Futures · US", market: "futures", accountSize: 150000, pnl: 9870, trades: 131, winRate: 57, profitFactor: 1.7, winStreak: 4, source: "sample" },
  { id: "s6", name: "Pulse Desk", tag: "CFDs · DE", market: "cfds", accountSize: 250000, pnl: 8640, trades: 77, winRate: 56, profitFactor: 1.6, winStreak: 4, source: "sample" },
  { id: "s7", name: "Drift Alpha", tag: "Perps · SG", market: "perpetuals", accountSize: 100000, pnl: 7420, trades: 69, winRate: 55, profitFactor: 1.5, winStreak: 3, source: "sample" },
  { id: "s8", name: "Kite Macro", tag: "Futures · AU", market: "futures", accountSize: 300000, pnl: 6310, trades: 102, winRate: 54, profitFactor: 1.45, winStreak: 3, source: "sample" },
  { id: "s9", name: "Summit Edge", tag: "CFDs · UK", market: "cfds", accountSize: 100000, pnl: 5180, trades: 64, winRate: 53, profitFactor: 1.4, winStreak: 2, source: "sample" },
  { id: "s10", name: "North Peak", tag: "Perps · US", market: "perpetuals", accountSize: 200000, pnl: 4020, trades: 58, winRate: 52, profitFactor: 1.35, winStreak: 2, source: "sample" },
];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  return `${sign}$${abs.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}
function tradeDate(t: Trade): Date | null {
  const raw = (t.date || "").trim();
  if (!raw) return null;
  const d = new Date(raw.length <= 10 ? raw + "T00:00:00" : raw);
  return Number.isNaN(d.getTime()) ? null : d;
}
function inRange(t: Trade, range: RangeKey): boolean {
  if (range === "all") return true;
  const d = tradeDate(t);
  if (!d) return false;
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (range === "today") return d >= start;
  if (range === "week") { start.setDate(start.getDate() - 7); return d >= start; }
  if (range === "month") { start.setMonth(start.getMonth() - 1); return d >= start; }
  return true;
}
function computeWinStreak(trades: Trade[]): number {
  const sorted = [...trades].filter((t) => t.pnl != null).sort((a, b) => (`${b.date} ${b.time || ""}`).localeCompare(`${a.date} ${a.time || ""}`));
  let streak = 0;
  for (const t of sorted) { if ((t.pnl ?? 0) > 0) streak++; else break; }
  return streak;
}
function entryFromAccount(account: TradingAccount, trades: Trade[], range: RangeKey): Entry {
  const scoped = trades.filter((t) => (t as unknown as { accountId?: string }).accountId === account.id && inRange(t, range));
  const closed = scoped.filter((t) => t.pnl != null);
  const wins = closed.filter((t) => (t.pnl ?? 0) > 0);
  const losses = closed.filter((t) => (t.pnl ?? 0) < 0);
  const grossWin = wins.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + (t.pnl ?? 0), 0));
  const pnl = closed.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const winRate = closed.length ? (wins.length / closed.length) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? null : null;
  const market = (account.marketType ?? "cfds").toLowerCase();
  return {
    id: account.id,
    name: account.name,
    tag: `${(account.marketType ?? "cfds").toUpperCase()} · ${account.platform || account.type || "Account"}`,
    market,
    accountSize: account.startingBalance || 0,
    pnl,
    trades: closed.length,
    winRate,
    profitFactor,
    winStreak: computeWinStreak(scoped),
    source: "local",
  };
}
function entryFromCloud(row: LeaderboardEntryRow): Entry {
  return {
    id: `cloud_${row.user_id}_${row.account_id}_${row.timeframe_bucket}`,
    userId: row.user_id,
    name: row.display_name || row.account_label || "Trader",
    tag: `${(row.market || "cfds").toUpperCase()} · ${row.account_label || "Account"}`,
    market: (row.market || "cfds").toLowerCase(),
    accountSize: Number(row.account_size || 0),
    pnl: Number(row.pnl || 0),
    trades: Number(row.trades_count || 0),
    winRate: Number(row.win_rate || 0),
    profitFactor: row.profit_factor == null ? null : Number(row.profit_factor),
    winStreak: Number(row.win_streak || 0),
    source: "cloud",
    isPublic: !!row.is_public,
  };
}

function Ring({ value }: { value: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, value));
  const dash = (pct / 100) * c;
  return (
    <svg width="46" height="46" viewBox="0 0 46 46" className="ynx-lb-ring" aria-label={`Win rate ${pct.toFixed(0)}%`}>
      <circle cx="23" cy="23" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="4" />
      <circle cx="23" cy="23" r={r} fill="none" stroke="#8b5cf6" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${dash} ${c - dash}`} transform="rotate(-90 23 23)" />
      <text x="23" y="26" textAnchor="middle" fontSize="9" fill="#f3f4f6" fontWeight="700">{Math.round(pct)}%</text>
    </svg>
  );
}

function EquityMini({ series }: { series: { t: string; v: number }[] }) {
  if (!series.length) return <div className="ynx-muted-sm">No equity snapshot yet.</div>;
  const w = 520; const h = 160; const pad = 18;
  const vals = series.map((p) => p.v);
  let min = Math.min(...vals, 0); let max = Math.max(...vals, 0);
  if (min === max) { min -= 1; max += 1; }
  const x = (i: number) => pad + (series.length === 1 ? (w - pad * 2) / 2 : (i / (series.length - 1)) * (w - pad * 2));
  const y = (v: number) => pad + (1 - (v - min) / (max - min)) * (h - pad * 2);
  const d = series.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  const last = series[series.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="ynx-lb-equity-svg" role="img" aria-label="Equity curve snapshot">
      <line x1={pad} x2={w - pad} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.12)" strokeDasharray="4 4" />
      <path d={d} fill="none" stroke="#8b5cf6" strokeWidth="2" />
      <circle cx={x(series.length - 1)} cy={y(last.v)} r="3" fill="#8b5cf6" />
    </svg>
  );
}

export default function LeaderboardPage({ trades, accounts }: Props) {
  const [range, setRange] = useState<RangeKey>("month");
  const [market, setMarket] = useState<MarketKey>("all");
  const [size, setSize] = useState<SizeKey>("all");
  const [showSample, setShowSample] = useState(true);
  const [cloudOpen, setCloudOpen] = useState(false);
  const [cfg, setCfg] = useState(loadCloudConfig());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [cloudMsg, setCloudMsg] = useState<string | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudRows, setCloudRows] = useState<LeaderboardEntryRow[]>([]);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [portfolio, setPortfolio] = useState<{ loading: boolean; row?: PortfolioSnapshotRow | null; error?: string; name: string; userId?: string } | null>(null);

  const configured = isCloudConfigured(cfg);

  useEffect(() => { saveCloudConfig(cfg); }, [cfg]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!configured) { setCloudRows([]); setCloudError(null); return; }
      const res = await fetchCloudLeaderboard(cfg, range, { market, accountSize: size });
      if (cancelled) return;
      if (res.ok) { setCloudRows(res.rows || []); setCloudError(null); }
      else { setCloudRows([]); setCloudError(res.error || "Could not load cloud leaderboard."); }
    })();
    return () => { cancelled = true; };
  }, [cfg, range, market, size, configured]);

  const localEntries = useMemo(() => accounts.map((a) => entryFromAccount(a, trades, range)), [accounts, trades, range]);
  const hasRealData = localEntries.some((e) => e.trades > 0 || e.pnl !== 0);
  const cloudEntries = useMemo(() => cloudRows.map(entryFromCloud), [cloudRows]);

  const useSample = showSample && (localEntries.length < 3 || !hasRealData) && cloudEntries.length === 0;

  const baseEntries = useMemo(() => {
    const merged: Entry[] = [];
    const seen = new Set<string>();
    for (const e of localEntries) { merged.push(e); seen.add(`local:${e.id}`); }
    for (const e of cloudEntries) { const k = `cloud:${e.userId || e.id}`; if (!seen.has(k)) { merged.push(e); seen.add(k); } }
    if (!useSample) return merged;
    const real = merged.filter((e) => e.trades > 0 || e.pnl !== 0 || e.source === "cloud");
    if (real.length === 0) return SAMPLE;
    const names = new Set(real.map((r) => r.name.toLowerCase()));
    return [...real, ...SAMPLE.filter((s) => !names.has(s.name.toLowerCase()))];
  }, [useSample, localEntries, cloudEntries]);

  const filtered = useMemo(() => {
    return baseEntries
      .filter((item) => {
        const mOk = market === "all" || String(item.market || "").toLowerCase() === market;
        const cap = Number(item.accountSize || 0);
        let sOk = true;
        if (size === "lt100") sOk = cap > 0 && cap < 100000;
        else if (size === "100_199") sOk = cap >= 100000 && cap < 200000;
        else if (size === "200_399") sOk = cap >= 200000 && cap < 400000;
        else if (size === "400p") sOk = cap >= 400000;
        return mOk && sOk;
      })
      .sort((a, b) => b.pnl - a.pnl);
  }, [baseEntries, market, size]);

  const podium = filtered.slice(0, 3);
  const rows = filtered.slice(0, 20);
  const maxPnl = Math.max(...filtered.map((e) => Math.abs(e.pnl)), 1);

  const notable = useMemo(() => {
    const byPnl = [...filtered].sort((a, b) => b.pnl - a.pnl)[0];
    const byStreak = [...filtered].sort((a, b) => b.winStreak - a.winStreak)[0];
    const byTrades = [...filtered].sort((a, b) => b.trades - a.trades)[0];
    const localRangeTrades = trades.filter((t) => (t as unknown as { accountId?: string }).accountId && inRange(t, range) && t.pnl != null);
    let bestSingle: { value: number; name: string } | null = null;
    for (const t of localRangeTrades) {
      const pnl = t.pnl ?? 0;
      if (!bestSingle || pnl > bestSingle.value) {
        const acc = accounts.find((a) => a.id === (t as unknown as { accountId?: string }).accountId);
        bestSingle = { value: pnl, name: acc?.name || t.symbol || "Trade" };
      }
    }
    if (!bestSingle && filtered.length > 0) {
      const top = [...filtered].sort((a, b) => b.pnl - a.pnl)[0];
      bestSingle = { value: top.pnl, name: `${top.name} (period)` };
    }
    return [
      { label: "Highest Total Payouts", value: byPnl ? money(byPnl.pnl) : "—", sub: byPnl ? byPnl.name : "No data" },
      { label: "Longest Funded / Active Streak", value: byStreak ? `${byStreak.winStreak} wins` : "—", sub: byStreak ? byStreak.name : "No data" },
      { label: "Highest Single Trade / Payout", value: bestSingle ? money(bestSingle.value) : "—", sub: bestSingle ? bestSingle.name : "No data" },
      { label: "Most Trades / Payouts Taken", value: byTrades ? String(byTrades.trades) : "—", sub: byTrades ? byTrades.name : "No data" },
    ];
  }, [filtered, trades, accounts, range]);

  const openPortfolio = async (entry: Entry) => {
    if (entry.source === "local") {
      setPortfolio({ loading: false, name: entry.name, row: { user_id: "local", display_name: entry.name, badge: entry.tag, market: entry.market, account_tier: null, win_rate: entry.winRate, profit_factor: entry.profitFactor, top_symbols: [], equity_series: [], pnl: entry.pnl, trades_count: entry.trades, win_streak: entry.winStreak, is_public: false } });
      return;
    }
    if (entry.source === "sample") {
      setPortfolio({ loading: false, name: entry.name, error: "This is sample benchmark data (not a real shared portfolio)." });
      return;
    }
    if (!entry.userId) { setPortfolio({ loading: false, name: entry.name, error: "No portfolio profile linked to this entry." }); return; }
    setPortfolio({ loading: true, name: entry.name, userId: entry.userId });
    const res = await fetchPortfolioSnapshot(cfg, entry.userId);
    if (!res.ok) { setPortfolio({ loading: false, name: entry.name, error: res.error || "Could not load portfolio." }); return; }
    if (!res.row) { setPortfolio({ loading: false, name: entry.name, error: "This trader has not shared a portfolio snapshot." }); return; }
    if (!res.row.is_public) { setPortfolio({ loading: false, name: entry.name, error: "This trader shares leaderboard stats only. Portfolio is private." }); return; }
    setPortfolio({ loading: false, name: entry.name, row: res.row });
  };

  const handleSignIn = async () => {
    setCloudBusy(true); setCloudMsg(null);
    try {
      const next = { ...cfg, displayName: cfg.displayName || email.split("@")[0] || "Trader" };
      const res = await signInCloud(next, email.trim(), password);
      if (!res.ok) { setCloudMsg(res.error || "Sign in failed."); return; }
      setCfg(loadCloudConfig());
      setPassword("");
      setCloudMsg("Connected. You can sync now.");
    } finally { setCloudBusy(false); }
  };

  const handleSignOut = async () => {
    setCloudBusy(true); setCloudMsg(null);
    try { await signOutCloud(cfg); setCfg(loadCloudConfig()); setCloudMsg("Signed out."); }
    finally { setCloudBusy(false); }
  };

  const handleSync = async () => {
    setCloudBusy(true); setCloudMsg(null);
    try {
      const s1 = await syncLeaderboard(cfg, accounts, trades);
      if (!s1.ok) { setCloudMsg(s1.error || "Sync failed."); return; }
      const s2 = await syncPortfolioSnapshot(cfg, accounts, trades);
      if (!s2.ok) { setCloudMsg(`Leaderboard synced (${s1.synced ?? 0} rows). Portfolio snapshot: ${s2.error}`); return; }
      setCloudMsg(`Synced ${s1.synced ?? 0} leaderboard rows and portfolio snapshot.`);
      // refresh cloud list
      const res = await fetchCloudLeaderboard(cfg, range, { market, accountSize: size });
      if (res.ok) { setCloudRows(res.rows || []); setCloudError(null); }
    } catch (e: unknown) {
      setCloudMsg((e instanceof Error ? e.message : null) || "Sync failed. Check connection.");
    } finally { setCloudBusy(false); }
  };

  return (
    <div className="page ynx-lb-page">
      <header className="ynx-lb-header">
        <div>
          <h1 className="page-title">Leaderboard</h1>
          <p className="ynx-acc-subtitle">
            Rank accounts by performance. {useSample ? "Showing sample benchmark data" : cloudEntries.length > 0 ? "Local + cloud leaderboard data" : "Based on your local account data"}{range !== "all" ? ` (${range})` : ""}.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div className="ynx-lb-range-pills" role="group" aria-label="Timeframe">
            {([["today","Today"],["week","Week"],["month","Month"],["all","All time"]] as const).map(([k, label]) => (
              <button key={k} type="button" className={`ynx-lb-pill ${range === k ? "is-active" : ""}`} onClick={() => setRange(k)}>{label}</button>
            ))}
          </div>
          <button type="button" className="ynx-btn-ghost" onClick={() => setCloudOpen((v) => !v)}>{cloudOpen ? "Hide cloud sync" : "Cloud sync"}</button>
        </div>
      </header>

      {cloudOpen ? (
        <div className="ynx-cloud-panel">
          <div className="ynx-cloud-panel-head">
            <div>
              <div className="ynx-eyebrow">YUNIX CLOUD / PORTFOLIO SHARING</div>
              <div className="ynx-muted-sm">
                Uses the configured public Supabase project (URL + publishable key from env/build config). Syncs compact aggregates only (no raw trades, notes, or candles). Portfolio snapshot is opt-in and downsampled (max ~20 equity points).
              </div>
            </div>
            <span className={`ynx-pill ${configured && cfg.accessToken ? "is-ok" : ""}`}>{configured && cfg.accessToken ? "Connected" : configured ? "Configured" : "Not configured"}</span>
          </div>

          <div className="ynx-cloud-grid">
            <label className="ynx-field"><span>Display name</span><input className="ynx-input" value={cfg.displayName || ""} onChange={(e) => setCfg({ ...cfg, displayName: e.target.value })} placeholder="Trader name shown on leaderboard" /></label>
            <label className="ynx-field ynx-field-inline"><span>Share portfolio snapshot</span><input type="checkbox" checked={!!cfg.sharePortfolio} onChange={(e) => setCfg({ ...cfg, sharePortfolio: e.target.checked })} /></label>
            <div className="ynx-field"><span>Cloud project</span><div className="ynx-muted-sm">{configured ? "Configured via public env defaults (safe publishable key)." : "Missing VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY in build config."}</div></div>
          </div>

          <div className="ynx-cloud-grid">
            <label className="ynx-field"><span>Email (yunixofficial.com / Supabase account)</span><input className="ynx-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="username" /></label>
            <label className="ynx-field"><span>Password</span><input className="ynx-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete="current-password" /></label>
          </div>

          <div className="ynx-cloud-actions">
            <button type="button" className="ynx-btn-light" disabled={cloudBusy || !configured || !email || !password} onClick={() => void handleSignIn()}>{cloudBusy ? "Working..." : "Sign in & connect"}</button>
            <button type="button" className="ynx-btn-ghost" disabled={cloudBusy || !configured} onClick={() => void handleSync()}>Sync now</button>
            <button type="button" className="ynx-btn-ghost" disabled={cloudBusy || !cfg.accessToken} onClick={() => void handleSignOut()}>Sign out</button>
            {cfg.sharePortfolio ? <span className="ynx-muted-sm">Portfolio: public snapshot enabled.</span> : <span className="ynx-muted-sm">Portfolio: private (leaderboard aggregates only).</span>}
          </div>
          {cloudMsg ? <div className="ynx-import-status" style={{ marginTop: 8 }}>{cloudMsg}</div> : null}
          {cloudError ? <div className="ynx-import-status is-error" style={{ marginTop: 8 }}>Cloud leaderboard unavailable: {cloudError}</div> : null}
        </div>
      ) : null}

      {(localEntries.length < 3 || !hasRealData) && cloudEntries.length === 0 ? (
        <div className="ynx-lb-sample-note">
          <span>{hasRealData ? "Add more accounts/trades for a fuller local leaderboard, or use sample benchmark data." : "No local/cloud performance data yet. Showing sample benchmark data so the board is usable."}</span>
          <button type="button" className="ynx-btn-ghost" onClick={() => setShowSample((v) => !v)}>{showSample ? "Hide sample data" : "Show sample data"}</button>
        </div>
      ) : (
        <div className="ynx-lb-sample-note">
          <span>{cloudEntries.length > 0 ? "Showing local + cloud leaderboard entries. Click a trader to view portfolio snapshot." : "Rankings computed from your local accounts and trades."}</span>
          <button type="button" className="ynx-btn-ghost" onClick={() => setShowSample((v) => !v)}>{showSample ? "Hide sample benchmark" : "Include sample benchmark"}</button>
        </div>
      )}

      <section className="ynx-lb-section">
        <div className="ynx-lb-eyebrow">TOP TRADERS</div>
        <div className="ynx-lb-podium">
          {podium.map((e, i) => (
            <button key={e.id} type="button" className={`ynx-lb-podium-card ${i === 0 ? "is-first" : ""}`} onClick={() => void openPortfolio(e)} style={{ cursor: "pointer", textAlign: "left" }}>
              <div className="ynx-lb-podium-left">
                <div className="ynx-lb-rank-badge">#{i + 1}</div>
                <div className="ynx-lb-avatar">{initials(e.name)}</div>
                <div className="ynx-lb-podium-meta">
                  <div className="ynx-lb-name">{e.name}</div>
                  <div className="ynx-lb-sub">{e.tag}</div>
                  <div className="ynx-lb-sub">{e.trades} trades · {e.source === "sample" ? "Sample" : e.source === "cloud" ? "Cloud" : "Local"}</div>
                </div>
              </div>
              <div className="ynx-lb-podium-right">
                <div className={`ynx-lb-pnl ${e.pnl >= 0 ? "is-pos" : "is-neg"}`}>{money(e.pnl)}</div>
                <Ring value={e.winRate} />
              </div>
            </button>
          ))}
          {podium.length === 0 ? <div className="ynx-empty-state-card"><div className="ynx-muted-sm">No entries match the selected filters.</div></div> : null}
        </div>
      </section>

      <section className="ynx-lb-section">
        <div className="ynx-lb-records">
          {notable.map((r) => (
            <div key={r.label} className="ynx-lb-record-cell">
              <div className="ynx-lb-record-label">{r.label}</div>
              <div className="ynx-lb-record-value">{r.value}</div>
              <div className="ynx-lb-record-sub">{r.sub}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="ynx-lb-section">
        <div className="ynx-lb-ranking-head">
          <h2>Full ranking</h2>
          <div className="ynx-lb-filters">
            <div className="ynx-lb-filter-group" aria-label="Market filter">
              {([["all","All"],["cfds","CFDs"],["futures","Futures"],["perpetuals","Perpetuals"]] as const).map(([k, label]) => (
                <button key={k} type="button" className={`ynx-lb-chip ${market === k ? "is-active" : ""}`} onClick={() => setMarket(k)}>{label}</button>
              ))}
            </div>
            <div className="ynx-lb-filter-group" aria-label="Account size filter">
              {([["all","All"],["lt100","<100K"],["100_199","100–199K"],["200_399","200–399K"],["400p","400K+"]] as const).map(([k, label]) => (
                <button key={k} type="button" className={`ynx-lb-chip ${size === k ? "is-active" : ""}`} onClick={() => setSize(k)}>{label}</button>
              ))}
            </div>
          </div>
        </div>

        <div className="ynx-lb-rows">
          {rows.map((e, i) => {
            const barPct = Math.max(6, (Math.abs(e.pnl) / maxPnl) * 100);
            return (
              <button key={e.id} type="button" className="ynx-lb-row ynx-lb-row-btn" onClick={() => void openPortfolio(e)}>
                <div className="ynx-lb-rank-num">{String(i + 1).padStart(2, "0")}</div>
                <div className="ynx-lb-user">
                  <div className="ynx-lb-avatar sm">{initials(e.name)}</div>
                  <div>
                    <div className="ynx-lb-name">{e.name}</div>
                    <div className="ynx-lb-sub">{e.trades} trades · {e.tag}{e.source === "sample" ? " · Sample" : e.source === "cloud" ? " · Cloud" : ""}</div>
                  </div>
                </div>
                <div className="ynx-lb-pnl-cell">
                  <div className={e.pnl >= 0 ? "ynx-lb-pnl-pos" : "ynx-lb-pnl-neg"}>{money(e.pnl)}</div>
                  <div className="ynx-lb-bar-track"><div className="ynx-lb-bar-fill" style={{ width: `${barPct}%`, background: e.pnl >= 0 ? "#10b981" : "#ef6b6b" }} /></div>
                </div>
                <div className="ynx-lb-metric"><span className="ynx-lb-metric-label">Win Rate</span><span className="ynx-lb-metric-val">{e.winRate.toFixed(0)}%</span></div>
                <div className="ynx-lb-metric"><span className="ynx-lb-metric-label">Profit Factor</span><span className="ynx-lb-metric-val">{e.profitFactor == null ? "—" : e.profitFactor.toFixed(2)}</span></div>
                <div className="ynx-lb-metric"><span className="ynx-lb-metric-label">Win Streak</span><span className="ynx-lb-metric-val">{e.winStreak}</span></div>
              </button>
            );
          })}
          {rows.length === 0 ? <div className="ynx-empty-state-card"><div className="ynx-muted-sm">No ranking entries match the selected filters.</div></div> : null}
        </div>
      </section>

      {portfolio ? (
        <div className="ynx-modal-backdrop is-open" role="dialog" aria-modal="true" aria-label="Portfolio snapshot" onClick={(e) => { if (e.target === e.currentTarget) setPortfolio(null); }}>
          <div className="ynx-modal ynx-modal-wide">
            <div className="ynx-modal-head">
              <div>
                <div className="ynx-eyebrow">PORTFOLIO SNAPSHOT</div>
                <h2 className="ynx-modal-title">{portfolio.name}</h2>
                <div className="ynx-muted-sm">{portfolio.row?.is_public ? "Public snapshot (compact, no raw trades)" : "Read-only view"}</div>
              </div>
              <button type="button" className="ynx-icon-btn" onClick={() => setPortfolio(null)} aria-label="Close"><X size={16} /></button>
            </div>

            {portfolio.loading ? <div className="ynx-muted-sm">Loading portfolio...</div> : null}
            {portfolio.error ? <div className="ynx-import-status is-error">{portfolio.error}</div> : null}

            {portfolio.row ? (
              <>
                <div className="ynx-lb-portfolio-stats">
                  <div className="ynx-metric"><div className="ynx-metric-label">P&amp;L</div><div className={`ynx-metric-val ${portfolio.row.pnl >= 0 ? "is-pos" : "is-neg"}`}>{money(portfolio.row.pnl)}</div></div>
                  <div className="ynx-metric"><div className="ynx-metric-label">Win Rate</div><div className="ynx-metric-val">{portfolio.row.win_rate.toFixed(0)}%</div></div>
                  <div className="ynx-metric"><div className="ynx-metric-label">Profit Factor</div><div className="ynx-metric-val">{portfolio.row.profit_factor == null ? "—" : Number(portfolio.row.profit_factor).toFixed(2)}</div></div>
                  <div className="ynx-metric"><div className="ynx-metric-label">Trades</div><div className="ynx-metric-val">{portfolio.row.trades_count}</div></div>
                  <div className="ynx-metric"><div className="ynx-metric-label">Win Streak</div><div className="ynx-metric-val">{portfolio.row.win_streak}</div></div>
                  <div className="ynx-metric"><div className="ynx-metric-label">Market</div><div className="ynx-metric-val">{(portfolio.row.market || "—").toUpperCase()}</div></div>
                </div>
                <div className="ynx-lb-portfolio-meta">
                  {portfolio.row.badge ? <span className="ynx-badge-muted">{portfolio.row.badge}</span> : null}
                  {portfolio.row.account_tier ? <span className="ynx-badge-muted">Tier {portfolio.row.account_tier}</span> : null}
                  {portfolio.row.top_symbols?.length ? <span className="ynx-muted-sm">Top symbols: {portfolio.row.top_symbols.join(", ")}</span> : <span className="ynx-muted-sm">Top symbols: not shared</span>}
                </div>
                <div className="ynx-panel" style={{ marginTop: 12 }}>
                  <div className="ynx-panel-head"><span className="ynx-kicker">EQUITY SNAPSHOT (DOWNSAMPLED)</span></div>
                  <EquityMini series={portfolio.row.equity_series || []} />
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
