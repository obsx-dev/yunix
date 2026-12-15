import React, { useMemo } from "react";
import { ArrowRight, Plus } from "lucide-react";
import type { Trade } from "../lib/tradeTypes";
import { deriveResult, formatMoney } from "../lib/tradeTypes";
import { computeTradeStats } from "../lib/metrics";
import type { NavPage } from "../components/SidebarNav";
import EquityChart from "../components/EquityChart";

interface Props {
  trades: Trade[];
  onNavigate: (p: NavPage) => void;
  storagePathHint: string;
}

function toneFor(value: number | null): string {
  if (value == null || value === 0) return "var(--desktop-text-primary)";
  return value > 0 ? "var(--desktop-win)" : "var(--desktop-loss)";
}

export default function DashboardPage({ trades, onNavigate, storagePathHint }: Props) {
  const stats = useMemo(() => computeTradeStats(trades), [trades]);
  const best = useMemo(() => (stats.closed.length ? Math.max(...stats.closed.map((t) => t.pnl)) : null), [stats]);
  const worst = useMemo(() => (stats.closed.length ? Math.min(...stats.closed.map((t) => t.pnl)) : null), [stats]);

  const recent = useMemo(() => {
    return [...trades]
      .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`) || b.createdAt - a.createdAt)
      .slice(0, 8);
  }, [trades]);

  const lastValue = stats.equityCurve.length ? stats.equityCurve[stats.equityCurve.length - 1].value : null;

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <div>
            <h1 className="page-title">Dashboard</h1>
            <p className="page-sub">Your trading performance at a glance. {storagePathHint}</p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button type="button" className="btn" onClick={() => onNavigate("backtest")}>
              Open backtest
            </button>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate("trade-journal")}>
              <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
              Log trade
            </button>
          </div>
        </div>

        <div className="stat-row">
          <div className="card stat-hero">
            <div>
              <div className="stat-label">Net P&amp;L</div>
              <div className="stat-value" style={{ color: toneFor(stats.closed.length ? stats.net : null), marginTop: 10 }}>
                {formatMoney(stats.closed.length ? stats.net : null)}
              </div>
            </div>
            <div className="stat-sub">
              {stats.closed.length} closed {stats.closed.length === 1 ? "trade" : "trades"}
              {stats.openCount ? ` · ${stats.openCount} open` : ""}
            </div>
          </div>

          <div className="stat-trio">
            <div className="stat-cell">
              <div className="stat-label">Win rate</div>
              <div className="stat-value md" style={{ color: stats.winRate == null ? undefined : stats.winRate >= 50 ? "var(--desktop-win)" : "var(--desktop-loss)" }}>
                {stats.winRate == null ? "—" : `${stats.winRate.toFixed(1)}%`}
              </div>
              <div className="stat-sub">
                {stats.wins.length}W / {stats.losses.length}L
              </div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Profit factor</div>
              <div className="stat-value md">
                {stats.profitFactor == null ? "—" : stats.profitFactor === Infinity ? "∞" : stats.profitFactor.toFixed(2)}
              </div>
              <div className="stat-sub">Gross win / gross loss</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">Avg trade</div>
              <div className="stat-value md" style={{ color: toneFor(stats.avgTrade) }}>
                {formatMoney(stats.avgTrade)}
              </div>
              <div className="stat-sub">{stats.openCount ? `${stats.openCount} open` : "No open trades"}</div>
            </div>
          </div>
        </div>

        <div className="grid-2-1">
          <div className="card card-pad">
            <div className="chart-caption">
              <div className="card-title">Equity curve</div>
              <div className="figure" style={{ color: lastValue == null ? "var(--desktop-text-muted)" : toneFor(lastValue) }}>
                {lastValue == null ? "No closed trades" : formatMoney(lastValue)}
              </div>
            </div>
            {stats.equityCurve.length < 2 ? (
              <div className="empty">Log at least two closed trades to see the curve</div>
            ) : (
              <>
                <EquityChart curve={stats.equityCurve} />
                <div className="chart-axis">
                  <span>{stats.equityCurve[0].date}</span>
                  <span>{stats.equityCurve[stats.equityCurve.length - 1].date}</span>
                </div>
              </>
            )}
          </div>

          <div className="card card-pad">
            <div className="section-title">Quick stats</div>
            <div className="kv">
              {[
                ["Best trade", formatMoney(best), best != null && best >= 0 ? "var(--desktop-win)" : "var(--desktop-loss)"],
                ["Worst trade", formatMoney(worst), worst != null && worst < 0 ? "var(--desktop-loss)" : "var(--desktop-text-primary)"],
                ["Total trades", String(trades.length), "var(--desktop-text-primary)"],
                ["Open trades", String(stats.openCount), "var(--desktop-text-primary)"],
              ].map(([k, v, c]) => (
                <div className="kv-row" key={k}>
                  <span className="kv-key">{k}</span>
                  <span className="kv-val" style={{ color: c }}>
                    {v}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <div className="card-title">Recent trades</div>
            <button type="button" className="btn-link" onClick={() => onNavigate("trade-journal")}>
              Open journal
              <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          {recent.length === 0 ? (
            <div className="empty-row">
              No trades yet.{" "}
              <button type="button" className="btn-link" onClick={() => onNavigate("trade-journal")}>
                Log your first trade
              </button>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Symbol</th>
                    <th>Direction</th>
                    <th className="num">P&amp;L</th>
                    <th>Setup</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((t) => {
                    const result = deriveResult(t.pnl);
                    return (
                      <tr key={t.id}>
                        <td className="num cell-left">
                          {t.date}
                        </td>
                        <td className="cell-strong">{t.symbol || "—"}</td>
                        <td className="dir">{t.direction === "long" ? "Long" : "Short"}</td>
                        <td
                          className="num"
                          style={{
                            color: result === "win" ? "var(--desktop-win)" : result === "loss" ? "var(--desktop-loss)" : "var(--desktop-text-secondary)",
                          }}
                        >
                          {formatMoney(t.pnl)}
                        </td>
                        <td>{t.setup || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
