import React, { useEffect, useMemo, useRef, useState } from "react";
import type { TradingAccount } from "../lib/accounts";
import type { Trade } from "../lib/tradeTypes";
import { computeTradeStats, sortByTradeTime } from "../lib/metrics";
import { showConfirmCard } from "@/lib/uiDialogs";

interface Props {
  account: TradingAccount;
  accounts: TradingAccount[];
  trades: Trade[];
  onBack: () => void;
  onSaveAccount: (next: TradingAccount) => Promise<void> | void;
  onDeleteAccount: (id: string) => Promise<void> | void;
  onRefresh: () => void;
  isLocal: boolean;
  saving: boolean;
}

function fmtMoney(n: number, currency = "USD"): string {
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  try { return sign + new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs); }
  catch { return `${sign}$${abs.toFixed(2)}`; }
}
function fmtSigned(n: number, currency = "USD"): string {
  const s = n > 0 ? "+" : n < 0 ? "-" : "";
  const abs = Math.abs(n);
  try { return s + new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(abs); }
  catch { return `${s}$${abs.toFixed(2)}`; }
}
function pct(n: number): string { return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`; }

function isAccountTrade(t: Trade, accountId: string): boolean {
  const r = t as unknown as Record<string, unknown>; return r.accountId === accountId || r.account_id === accountId;
}

function dayKey(d: string): string { return d ? d.slice(0, 10) : ""; }

type RangeMode = "7d" | "phase";

export default function AccountOverviewPage({ account, trades, onBack, onDeleteAccount, onRefresh, saving }: Props) {
  const [tab, setTab] = useState<"overview" | "analytics" | "history">("overview");
  const [range, setRange] = useState<RangeMode>("phase");
  const [showAllDays, setShowAllDays] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const accTrades = useMemo(() => trades.filter((t) => isAccountTrade(t, account.id)).sort(sortByTradeTime), [trades, account.id]);
  const closed = useMemo(() => accTrades.filter((t) => t.pnl != null), [accTrades]);
  const stats = useMemo(() => computeTradeStats(accTrades), [accTrades]);

  const startBal = account.startingBalance || 0;
  const net = stats.net;
  const balance = startBal + net;
  const deltaPct = startBal > 0 ? (net / startBal) * 100 : 0;

  // Trading days
  const tradingDays = useMemo(() => {
    const map = new Map<string, { date: string; pnl: number; count: number }>();
    for (const t of closed) {
      const k = dayKey(t.date);
      if (!k) continue;
      const prev = map.get(k) ?? { date: k, pnl: 0, count: 0 };
      prev.pnl += t.pnl ?? 0;
      prev.count += 1;
      map.set(k, prev);
    }
    return Array.from(map.values()).sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [closed]);

  const tradingDaysCounted = tradingDays.filter((d) => d.count > 0).length;

  // Equity curve points
  const curve = useMemo(() => {
    let cum = startBal;
    const pts: { label: string; value: number; pnl: number }[] = [{ label: "Start", value: cum, pnl: 0 }];
    for (const t of closed) {
      cum += t.pnl ?? 0;
      pts.push({ label: t.date, value: cum, pnl: t.pnl ?? 0 });
    }
    return pts;
  }, [closed, startBal]);

  const visibleCurve = useMemo(() => {
    if (range === "7d") return curve.slice(Math.max(0, curve.length - 8));
    return curve;
  }, [curve, range]);

  // Rules
  const rules = account.propRules ?? {};
  const profitTargetPct = rules.profitTargetPct ?? null;
  const maxDailyLossPct = rules.maxDailyLossPct ?? null;
  const maxTotalDdPct = rules.maxTotalDrawdownPct ?? null;
  const minTradingDays = rules.minTradingDays ?? null;

  const profitTargetAmt = profitTargetPct != null ? startBal * (profitTargetPct / 100) : null;
  const maxDailyLossAmt = maxDailyLossPct != null ? startBal * (maxDailyLossPct / 100) : null;
  const maxLossAmt = maxTotalDdPct != null ? startBal * (maxTotalDdPct / 100) : null;

  // daily drawdown used (worst day loss magnitude)
  const worstDayLoss = tradingDays.reduce((m, d) => Math.min(m, d.pnl), 0); // negative or 0
  const dailyDdUsed = Math.abs(Math.min(0, worstDayLoss));
  const maxDdUsed = stats.maxDrawdown;
  const profitMade = Math.max(0, net);

  function pctProgress(used: number, limit: number | null): number {
    if (limit == null || limit <= 0) return 0;
    return Math.max(0, Math.min(100, (used / limit) * 100));
  }

  const hwm = useMemo(() => {
    let peak = startBal;
    let cum = startBal;
    for (const t of closed) { cum += t.pnl ?? 0; if (cum > peak) peak = cum; }
    return peak;
  }, [closed, startBal]);

  // Draw equity curve
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.floor(rect.width));
    const h = 220;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pad = { l: 52, r: 16, t: 14, b: 24 };
    const iw = w - pad.l - pad.r;
    const ih = h - pad.t - pad.b;

    const values = visibleCurve.map((p) => p.value);
    const refLines = [
      profitTargetAmt != null ? startBal + profitTargetAmt : null,
      hwm,
      maxDailyLossAmt != null ? hwm - maxDailyLossAmt : null,
      maxLossAmt != null ? startBal - maxLossAmt : null,
      startBal,
    ].filter((v): v is number => v != null && Number.isFinite(v));
    const all = [...values, ...refLines];
    let min = Math.min(...all);
    let max = Math.max(...all);
    if (!Number.isFinite(min) || !Number.isFinite(max)) { min = startBal - 1; max = startBal + 1; }
    if (max === min) { max += 1; min -= 1; }
    const span = max - min;
    min -= span * 0.08; max += span * 0.08;
    const y = (v: number) => pad.t + (1 - (v - min) / (max - min || 1)) * ih;
    const x = (i: number) => pad.l + (visibleCurve.length <= 1 ? iw / 2 : (i / (visibleCurve.length - 1)) * iw);

    // grid
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const gy = pad.t + (i / 3) * ih;
      ctx.beginPath(); ctx.moveTo(pad.l, gy); ctx.lineTo(w - pad.r, gy); ctx.stroke();
    }

    const drawRef = (val: number | null, color: string) => {
      if (val == null || !Number.isFinite(val)) return;
      const yy = y(val);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(w - pad.r, yy); ctx.stroke();
      ctx.restore();
    };
    drawRef(profitTargetAmt != null ? startBal + profitTargetAmt : null, "rgba(94,160,120,0.7)");
    drawRef(hwm, "rgba(96,165,250,0.7)");
    drawRef(maxDailyLossAmt != null ? hwm - maxDailyLossAmt : null, "rgba(245,158,11,0.7)");
    drawRef(maxLossAmt != null ? startBal - maxLossAmt : null, "rgba(208,112,104,0.8)");

    // area + line
    if (visibleCurve.length > 0) {
      ctx.beginPath();
      visibleCurve.forEach((p, i) => { const px = x(i); const py = y(p.value); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
      ctx.strokeStyle = "#8b5cf6";
      ctx.lineWidth = 2;
      ctx.stroke();
      // fill
      const lastX = x(visibleCurve.length - 1);
      const firstX = x(0);
      ctx.lineTo(lastX, pad.t + ih);
      ctx.lineTo(firstX, pad.t + ih);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, pad.t, 0, pad.t + ih);
      grad.addColorStop(0, "rgba(139,92,246,0.22)");
      grad.addColorStop(1, "rgba(139,92,246,0.0)");
      ctx.fillStyle = grad;
      ctx.fill();

      // end dot
      const last = visibleCurve[visibleCurve.length - 1];
      ctx.fillStyle = "#8b5cf6";
      ctx.beginPath(); ctx.arc(x(visibleCurve.length - 1), y(last.value), 3, 0, Math.PI * 2); ctx.fill();
    }

    // y labels
    ctx.fillStyle = "#9ca3af";
    ctx.font = "10px sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i < 4; i++) {
      const v = max - (i / 3) * (max - min);
      const gy = pad.t + (i / 3) * ih;
      ctx.fillText(v >= 1000 ? `$${(v/1000).toFixed(1)}k` : `$${v.toFixed(0)}`, pad.l - 6, gy);
    }
  }, [visibleCurve, startBal, profitTargetAmt, maxDailyLossAmt, maxLossAmt, hwm]);

  const metrics = [
    { label: "Equity", value: fmtMoney(balance, account.currency) },
    { label: "Floating P/L", value: fmtSigned(0, account.currency) },
    { label: "Net P&L", value: fmtSigned(net, account.currency), tone: net > 0 ? "pos" : net < 0 ? "neg" : "" },
    { label: "Win Rate", value: stats.winRate == null ? "--" : `${stats.winRate.toFixed(1)}%` },
    { label: "Profit Factor", value: stats.profitFactor == null ? "--" : stats.profitFactor === Infinity ? "∞" : stats.profitFactor.toFixed(2) },
    { label: "Expectancy / Trade", value: stats.expectancy == null ? "--" : fmtSigned(stats.expectancy, account.currency) },
    { label: "Average Win", value: stats.avgWin == null ? "--" : fmtSigned(stats.avgWin, account.currency) },
    { label: "Average Loss", value: stats.avgLoss == null ? "--" : fmtSigned(stats.avgLoss, account.currency) },
    { label: "Best Trade", value: stats.wins.length ? fmtSigned(Math.max(...stats.wins.map((t) => t.pnl)), account.currency) : "--" },
    { label: "Worst Trade", value: stats.losses.length ? fmtSigned(Math.min(...stats.losses.map((t) => t.pnl)), account.currency) : "--" },
    { label: "Trades", value: String(closed.length) },
    { label: "Trading Days", value: String(tradingDaysCounted) },
  ];

  const visibleDays = showAllDays ? tradingDays : tradingDays.slice(0, 7);

  const status = (account.status ?? "active") as string;
  const market = (account.marketType ?? "cfds").toString().toUpperCase();
  const isLive = status === "active";

  return (
    <div className="ynx-detail-page">
      <div className="ynx-detail-topbar">
        <div className="ynx-detail-title-group">
          <button type="button" className="ynx-back-btn" onClick={onBack}>‹ All Accounts</button>
          <h1>{fmtMoney(startBal, account.currency).replace(/\.00$/, "")} · {account.name}</h1>
          <span className="ynx-badge-muted">{market}</span>
          <span className={isLive ? "ynx-badge-live" : "ynx-badge-muted"}>{isLive ? "ONGOING" : status.toUpperCase()}</span>
        </div>
        <div className="ynx-detail-actions">
          <span className="ynx-live-pill">{isLive ? "● TRADING OPEN" : "● LOCAL ACCOUNT"}</span>
          <button type="button" className="ynx-ghost-btn" onClick={onRefresh}>↻ Refresh</button>
        </div>
      </div>

      <div className="ynx-detail-top-grid">
        <div className="ynx-panel ynx-meta-grid">
          <div><span className="ynx-kicker">PLATFORM</span><div className="ynx-v-strong">{account.platform || "—"}</div></div>
          <div><span className="ynx-kicker">ACCOUNT ID</span><div className="ynx-v-strong">{account.accountNumber || "—"}</div></div>
          <div><span className="ynx-kicker">ACCOUNT SIZE</span><div className="ynx-v-strong">{fmtMoney(startBal, account.currency)}</div></div>
          <div><span className="ynx-kicker">TYPE / PHASE</span><div className="ynx-v-strong">{account.phase || (account.type === "prop" ? "Challenge" : account.type)}</div></div>
        </div>

        <div className="ynx-stages-row">
          <div className="ynx-stage-card is-done">
            <div className="ynx-stage-top"><span>Step 1</span><span className="ynx-pill-ok">COMPLETED</span></div>
            <div className="ynx-stage-sub">Evaluation Phase 1</div>
          </div>
          <div className={`ynx-stage-card ${isLive ? "is-current" : ""}`}>
            <div className="ynx-stage-top"><span>Step 2</span><span className={isLive ? "ynx-pill-cur" : "ynx-pill-lock"}>{isLive ? "CURRENT" : "PENDING"}</span></div>
            <div className="ynx-stage-sub">Active Evaluation</div>
          </div>
          <div className="ynx-stage-card is-locked">
            <div className="ynx-stage-top"><span>Live</span><span className="ynx-pill-lock">LOCKED</span></div>
            <div className="ynx-stage-sub">Funded Stage</div>
          </div>
        </div>
      </div>

      <div className="ynx-subtabs" role="tablist">
        {(["overview", "analytics", "history"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`ynx-subtab ${tab === t ? "is-active" : ""}`} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="ynx-detail-main-grid">
          <div className="ynx-left-col">
            <div className="ynx-panel">
              <div className="ynx-panel-head">
                <div>
                  <span className="ynx-kicker">ACCOUNT BALANCE</span>
                  <div className="ynx-big-balance">{fmtMoney(balance, account.currency)}</div>
                  <div className={`ynx-delta-text ${net > 0 ? "is-pos" : net < 0 ? "is-neg" : ""}`}>{fmtSigned(net, account.currency)} ({pct(deltaPct)}) this phase</div>
                </div>
                <div className="ynx-seg-toggle">
                  <button type="button" className={`ynx-seg-btn ${range === "7d" ? "is-active" : ""}`} onClick={() => setRange("7d")}>7D</button>
                  <button type="button" className={`ynx-seg-btn ${range === "phase" ? "is-active" : ""}`} onClick={() => setRange("phase")}>Phase</button>
                </div>
              </div>
              <div className="ynx-equity-wrap">
                <canvas ref={canvasRef} className="ynx-equity-canvas" />
              </div>
              <div className="ynx-legend-strip">
                <span><i className="dot target" />Profit target</span>
                <span><i className="dot dd" />Daily drawdown</span>
                <span><i className="dot maxloss" />Max loss floor</span>
                <span><i className="dot hwm" />High-water mark</span>
              </div>
              <div className="ynx-metrics-12">
                {metrics.map((m) => (
                  <div key={m.label} className="ynx-metric">
                    <div className="ynx-metric-label">{m.label}</div>
                    <div className={`ynx-metric-val ${m.tone === "pos" ? "is-pos" : m.tone === "neg" ? "is-neg" : ""}`}>{m.value}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="ynx-panel">
              <div className="ynx-panel-head">
                <h2 className="ynx-section-title">Trading Days</h2>
                <button type="button" className="ynx-ghost-btn" onClick={() => setShowAllDays((v) => !v)}>{showAllDays ? "Show less" : "Show more"}</button>
              </div>
              <div className="ynx-table-wrap">
                <table className="ynx-days-table">
                  <thead><tr><th>DATE</th><th>PROFIT (USD)</th><th>PROFIT (%)</th><th>COUNTED</th></tr></thead>
                  <tbody>
                    {visibleDays.length === 0 ? (
                      <tr><td colSpan={4} className="ynx-muted-sm">No trading days yet.</td></tr>
                    ) : visibleDays.map((d) => {
                      const pPct = startBal > 0 ? (d.pnl / startBal) * 100 : 0;
                      return (
                        <tr key={d.date}>
                          <td>{d.date}</td>
                          <td className={d.pnl > 0 ? "is-pos" : d.pnl < 0 ? "is-neg" : ""}>{fmtSigned(d.pnl, account.currency)}</td>
                          <td className={d.pnl > 0 ? "is-pos" : d.pnl < 0 ? "is-neg" : ""}>{pct(pPct)}</td>
                          <td><span className="ynx-counted-pill">Counted</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="ynx-right-col">
            <div className="ynx-panel">
              <h2 className="ynx-section-title">Rules at a Glance</h2>
              <div className="ynx-rules-list">
                {[
                  { label: "Daily Drawdown", used: dailyDdUsed, limit: maxDailyLossAmt, suffix: maxDailyLossPct != null ? `${maxDailyLossPct}%` : "—", mode: "used" as const },
                  { label: "Max Overall Loss", used: maxDdUsed, limit: maxLossAmt, suffix: maxTotalDdPct != null ? `${maxTotalDdPct}%` : "—", mode: "used" as const },
                  { label: "Profit Target", used: profitMade, limit: profitTargetAmt, suffix: profitTargetPct != null ? `${profitTargetPct}%` : "—", mode: "progress" as const },
                  { label: "Minimum Trading Days", used: tradingDaysCounted, limit: minTradingDays, suffix: minTradingDays != null ? `${minTradingDays} days` : "—", mode: "progress" as const },
                ].map((r) => {
                  const p = pctProgress(r.used, r.limit);
                  const good = r.mode === "progress";
                  return (
                    <div key={r.label} className="ynx-rule">
                      <div className="ynx-rule-head"><span>{r.label}</span><span>{r.suffix}</span></div>
                      <div className="ynx-rule-bar"><div className={`ynx-rule-fill ${good ? "is-good" : p > 80 ? "is-bad" : "is-warn"}`} style={{ width: `${p}%` }} /></div>
                      <div className="ynx-rule-meta">
                        <span>{r.mode === "progress" ? `${typeof r.used === "number" ? (Number.isInteger(r.used) ? r.used : r.used.toFixed(2)) : r.used} / ${r.limit ?? "—"}` : `${fmtMoney(r.used, account.currency)} used`}</span>
                        <span>{r.limit == null ? "No rule set" : `${p.toFixed(0)}%`}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="ynx-panel">
              <span className="ynx-kicker">PHASE</span>
              <div className="ynx-phase-title">{isLive ? "Ongoing" : status}</div>
              <p className="ynx-muted-p">Trading days counted automatically from recorded trades. Metrics are computed from trades assigned to this account.</p>
              <div className="ynx-phase-actions">
                <button type="button" className="ynx-btn-danger" disabled={saving} onClick={async () => {
                  const ok = await showConfirmCard({
                    title: "Delete account",
                    message: `Delete "${account.name}"? This will remove the account from this workspace. Trades will keep their data but may reference a missing account.`,
                    confirmText: "Delete",
                    cancelText: "Cancel",
                    variant: "danger",
                  });
                  if (ok) void onDeleteAccount(account.id);
                }}>Delete account</button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {tab === "analytics" ? (
        <div className="ynx-panel">
          <h2 className="ynx-section-title">Analytics</h2>
          <p className="ynx-muted-p">Summary computed from trades assigned to this account.</p>
          <div className="ynx-metrics-12">
            {metrics.map((m) => (
              <div key={m.label} className="ynx-metric">
                <div className="ynx-metric-label">{m.label}</div>
                <div className={`ynx-metric-val ${m.tone === "pos" ? "is-pos" : m.tone === "neg" ? "is-neg" : ""}`}>{m.value}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "history" ? (
        <div className="ynx-panel">
          <h2 className="ynx-section-title">History</h2>
          <div className="ynx-table-wrap">
            <table className="ynx-days-table">
              <thead><tr><th>DATE</th><th>SYMBOL</th><th>DIRECTION</th><th>P&amp;L</th><th>NOTES</th></tr></thead>
              <tbody>
                {accTrades.length === 0 ? (
                  <tr><td colSpan={5} className="ynx-muted-sm">No trades assigned to this account yet.</td></tr>
                ) : [...accTrades].reverse().slice(0, 100).map((t) => (
                  <tr key={t.id}>
                    <td>{t.date}</td>
                    <td>{t.symbol || "—"}</td>
                    <td>{t.direction || "—"}</td>
                    <td className={(t.pnl ?? 0) > 0 ? "is-pos" : (t.pnl ?? 0) < 0 ? "is-neg" : ""}>{t.pnl == null ? "—" : fmtSigned(t.pnl, account.currency)}</td>
                    <td className="ynx-muted-sm">{t.notes || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
