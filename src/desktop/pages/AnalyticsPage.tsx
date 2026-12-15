import React, { useMemo } from "react";
import type { Trade } from "../lib/tradeTypes";
import { formatMoney } from "../lib/tradeTypes";
import { computeTradeStats, groupBySymbol, groupByWeekday, groupBySession } from "../lib/metrics";
import EquityChart from "../components/EquityChart";
import PnLCalendar from "../components/PnLCalendar";

function tone(value: number | null): string {
  if (value == null || value === 0) return "var(--desktop-text-primary)";
  return value > 0 ? "var(--desktop-win)" : "var(--desktop-loss)";
}

export default function AnalyticsPage({ trades }: { trades: Trade[] }) {
  const stats = useMemo(() => computeTradeStats(trades), [trades]);
  const symbols = useMemo(() => groupBySymbol(trades), [trades]);
  const byDay = useMemo(() => groupByWeekday(trades), [trades]);
  const bySession = useMemo(() => groupBySession(trades), [trades]);

  const maxAbsDay = Math.max(1, ...byDay.map((d) => Math.abs(d.net)));
  const maxAbsSession = Math.max(1, ...bySession.map((d) => Math.abs(d.net)));
  const lastValue = stats.equityCurve.length ? stats.equityCurve[stats.equityCurve.length - 1].value : null;

  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <div>
            <h1 className="page-title">Analytics</h1>
            <p className="page-sub">
              {stats.closed.length} closed {stats.closed.length === 1 ? "trade" : "trades"}
              {stats.openCount ? `, ${stats.openCount} open` : ""}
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
            {stats.equityCurve.length < 2 ? (
              <div className="empty">Need at least two closed trades to draw the curve</div>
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
            <div className="section-title">P&amp;L by weekday</div>
            <div className="rank-list">
              {byDay.map((d) => (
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
            <div className="section-title" style={{ marginTop: 18 }}>P&amp;L by session</div>
            <div className="rank-list">
              {bySession.length === 0 ? <div className="empty" style={{ padding: "8px 0" }}>No closed trades yet.</div> : bySession.map((d) => (
                <div className="rank-row" key={d.name}>
                  <span className="rank-name">{d.name}</span>
                  <div className="rank-track">
                    <div
                      className={`rank-fill ${d.net > 0 ? "positive" : d.net < 0 ? "negative" : ""}`}
                      style={{ width: `${d.trades ? (Math.abs(d.net) / maxAbsSession) * 100 : 0}%` }}
                    />
                  </div>
                  <span className="rank-val" style={{ color: tone(d.net) }}>{formatMoney(d.net)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ marginBottom: 16 }}>
          <PnLCalendar trades={trades} />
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
                ["Profit factor", stats.profitFactor == null ? "—" : stats.profitFactor === Infinity ? "∞" : stats.profitFactor.toFixed(2)],
                ["Expectancy", formatMoney(stats.expectancy)],
                ["Avg win", formatMoney(stats.avgWin)],
                ["Avg loss", formatMoney(stats.avgLoss)],
                ["Max drawdown", stats.equityCurve.length ? formatMoney(-stats.maxDrawdown) : "—"],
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
              <div className="card-meta">{symbols.length} symbols</div>
            </div>
            {symbols.length === 0 ? (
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
                    {symbols.map((s) => {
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
