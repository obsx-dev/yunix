import React, { useMemo } from "react";
import type { Trade } from "../lib/tradeTypes";
import { formatMoney } from "../lib/tradeTypes";
import EquityChart from "../components/EquityChart";

function tone(value: number | null): string {
  if (value == null || value === 0) return "var(--desktop-text-primary)";
  return value > 0 ? "var(--desktop-win)" : "var(--desktop-loss)";
}

export default function AnalyticsPage({ trades }: { trades: Trade[] }) {
  const stats = useMemo(() => {
    const closed = trades.filter((t) => t.pnl != null);
    const wins = closed.filter((t) => (t.pnl ?? 0) > 0);
    const losses = closed.filter((t) => (t.pnl ?? 0) < 0);
    const net = closed.reduce((s, t) => s + (t.pnl ?? 0), 0);
    const grossWin = wins.reduce((s, t) => s + (t.pnl ?? 0), 0);
    const grossLoss = Math.abs(losses.reduce((s, t) => s + (t.pnl ?? 0), 0));
    const pf = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Infinity : null;
    const winRate = closed.length ? (wins.length / closed.length) * 100 : null;
    const avgWin = wins.length ? grossWin / wins.length : null;
    const avgLoss = losses.length ? -(grossLoss / losses.length) : null;
    const expectancy = winRate != null && avgWin != null && avgLoss != null
      ? (winRate / 100) * avgWin + (1 - winRate / 100) * avgLoss
      : null;

    // by symbol
    const bySymbol = new Map<string, { symbol: string; trades: number; net: number; wins: number }>();
    for (const t of closed) {
      const k = t.symbol || "(none)";
      const e = bySymbol.get(k) || { symbol: k, trades: 0, net: 0, wins: 0 };
      e.trades += 1;
      e.net += t.pnl ?? 0;
      if ((t.pnl ?? 0) > 0) e.wins += 1;
      bySymbol.set(k, e);
    }
    const symbols = [...bySymbol.values()].sort((a, b) => b.net - a.net);

    // by weekday
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const byDay = days.map((name) => ({ name, net: 0, trades: 0 }));
    for (const t of closed) {
      const d = new Date(t.date + "T00:00:00");
      if (!Number.isNaN(d.getTime())) {
        const idx = d.getDay();
        byDay[idx].net += t.pnl ?? 0;
        byDay[idx].trades += 1;
      }
    }

    // equity curve
    const byDate = [...closed].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`) || a.createdAt - b.createdAt);
    let cum = 0;
    let peak = 0;
    let maxDd = 0;
    const curve = byDate.map((t) => {
      cum += t.pnl ?? 0;
      if (cum > peak) peak = cum;
      const dd = peak - cum;
      if (dd > maxDd) maxDd = dd;
      return { date: t.date, value: cum, id: t.id };
    });

    return { closed, wins, losses, net, grossWin, grossLoss, pf, winRate, avgWin, avgLoss, expectancy, symbols, byDay, curve, maxDd };
  }, [trades]);

  const maxAbsDay = Math.max(1, ...stats.byDay.map((d) => Math.abs(d.net)));
  const openCount = trades.length - stats.closed.length;
  const lastValue = stats.curve.length ? stats.curve[stats.curve.length - 1].value : null;

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <div>
            <h1 className="page-title">Analytics</h1>
            <p className="page-sub">
              {stats.closed.length} closed {stats.closed.length === 1 ? "trade" : "trades"}
              {openCount ? `, ${openCount} open` : ""}
            </p>
          </div>
        </div>

        <div className="grid-2-1">
          <div className="card card-pad">
            <div className="chart-caption">
              <div className="card-title">Equity curve</div>
              <div className="figure" style={{ color: lastValue == null ? "var(--desktop-text-muted)" : tone(lastValue) }}>
                {lastValue == null ? "No closed trades" : formatMoney(lastValue)}
              </div>
            </div>
            {stats.curve.length < 2 ? (
              <div className="empty">Need at least two closed trades to draw the curve</div>
            ) : (
              <>
                <EquityChart curve={stats.curve} />
                <div className="chart-axis">
                  <span>{stats.curve[0].date}</span>
                  <span>{stats.curve[stats.curve.length - 1].date}</span>
                </div>
              </>
            )}
          </div>

          <div className="card card-pad">
            <div className="section-title">P&amp;L by weekday</div>
            <div className="rank-list">
              {stats.byDay.map((d) => (
                <div className="rank-row" key={d.name}>
                  <span className="rank-name">{d.name}</span>
                  <div className="rank-track">
                    <div
                      className={`rank-fill ${d.net > 0 ? "positive" : d.net < 0 ? "negative" : ""}`}
                      style={{ width: `${d.trades ? (Math.abs(d.net) / maxAbsDay) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="rank-val" style={{ color: d.trades ? tone(d.net) : "var(--desktop-text-muted)" }}>
                    {d.trades ? formatMoney(d.net) : "—"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="grid-1-2">
          <div className="card card-pad">
            <div className="section-title">Key metrics</div>
            <div className="stat-label">Net P&amp;L</div>
            <div className="stat-value" style={{ color: tone(stats.closed.length ? stats.net : null), margin: "8px 0 16px" }}>
              {formatMoney(stats.closed.length ? stats.net : null)}
            </div>
            <div className="kv">
              {[
                ["Win rate", stats.winRate == null ? "—" : `${stats.winRate.toFixed(1)}%`],
                ["Profit factor", stats.pf == null ? "—" : stats.pf === Infinity ? "∞" : stats.pf.toFixed(2)],
                ["Expectancy", formatMoney(stats.expectancy)],
                ["Avg win", formatMoney(stats.avgWin)],
                ["Avg loss", formatMoney(stats.avgLoss)],
                ["Max drawdown", stats.curve.length ? formatMoney(-stats.maxDd) : "—"],
                ["Gross W / L", `${formatMoney(stats.grossWin)} / ${formatMoney(-stats.grossLoss)}`],
              ].map(([k, v]) => (
                <div className="kv-row" key={k}>
                  <span className="kv-key">{k}</span>
                  <span className="kv-val">{v}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div className="card-title">By symbol</div>
              <div className="card-meta">{stats.symbols.length} symbols</div>
            </div>
            {stats.symbols.length === 0 ? (
              <div className="empty-row">No closed trades yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Symbol</th>
                      <th className="num">Trades</th>
                      <th className="num">Win rate</th>
                      <th className="num">Net P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.symbols.map((s) => {
                      const wr = s.trades ? (s.wins / s.trades) * 100 : 0;
                      return (
                        <tr key={s.symbol}>
                          <td className="cell-strong">{s.symbol}</td>
                          <td className="num cell-dim">{s.trades}</td>
                          <td className="num cell-dim">{wr.toFixed(1)}%</td>
                          <td className="num" style={{ color: tone(s.net) }}>{formatMoney(s.net)}</td>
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
    </div>
  );
}
