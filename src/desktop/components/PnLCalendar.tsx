import React, { useMemo, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from "date-fns";
import type { Trade } from "../lib/tradeTypes";
import { formatMoney } from "../lib/tradeTypes";

type DayStat = {
  day: Date;
  key: string; // YYYY-MM-DD
  trades: Trade[];
  net: number;
  wins: number;
  losses: number;
};

function dayKey(d: Date): string {
  return format(d, "yyyy-MM-dd");
}

function compactMoney(n: number): string {
  const sign = n > 0 ? "+" : n < 0 ? "-" : "";
  const abs = Math.abs(n);
  const digits = abs >= 1000 ? 0 : 2;
  return `${sign}${abs.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: digits })}`;
}

export default function PnLCalendar({ trades }: { trades: Trade[] }) {
  const [currentMonth, setCurrentMonth] = useState<Date>(new Date());
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const closed = useMemo(() => trades.filter((t) => t.pnl != null), [trades]);

  const byDay = useMemo(() => {
    const map = new Map<string, Trade[]>();
    for (const t of closed) {
      // t.date is stored as YYYY-MM-DD; group by that string to avoid TZ drift.
      if (!t.date) continue;
      const arr = map.get(t.date) || [];
      arr.push(t);
      map.set(t.date, arr);
    }
    return map;
  }, [closed]);

  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const gridStart = startOfWeek(monthStart);
  const gridEnd = endOfWeek(monthEnd);
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });

  const stats: DayStat[] = days.map((day) => {
    const key = dayKey(day);
    const dayTrades = byDay.get(key) || [];
    const net = dayTrades.reduce((s, t) => s + (t.pnl ?? 0), 0);
    const wins = dayTrades.filter((t) => (t.pnl ?? 0) > 0).length;
    const losses = dayTrades.filter((t) => (t.pnl ?? 0) < 0).length;
    return { day, key, trades: dayTrades, net, wins, losses };
  });

  const monthTrades = closed.filter((t) => {
    const d = new Date(t.date + "T00:00:00");
    return !Number.isNaN(d.getTime()) && isSameMonth(d, currentMonth);
  });
  const monthNet = monthTrades.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const monthWins = monthTrades.filter((t) => (t.pnl ?? 0) > 0).length;
  const monthLosses = monthTrades.filter((t) => (t.pnl ?? 0) < 0).length;
  const activeDays = new Set(monthTrades.map((t) => t.date)).size;

  const selected = selectedKey ? stats.find((s) => s.key === selectedKey) ?? null : null;
  const selectedTrades = selected?.trades ?? [];

  const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  return (
    <div className="card card-pad">
      <div className="pnl-cal-head">
        <div>
          <div className="section-title">P&amp;L calendar</div>
          <div className="pnl-cal-month">{format(currentMonth, "MMMM yyyy")}</div>
        </div>
        <div className="pnl-cal-nav">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCurrentMonth((m) => subMonths(m, 1))} aria-label="Previous month">
            &larr;
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => { const now = new Date(); setCurrentMonth(now); setSelectedKey(dayKey(now)); }}>
            Today
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setCurrentMonth((m) => addMonths(m, 1))} aria-label="Next month">
            &rarr;
          </button>
        </div>
      </div>

      <div className="pnl-cal-summary">
        <span className="pnl-cal-pill">
          <span className="pnl-cal-pill-label">Month P&amp;L</span>
          <span className="pnl-cal-pill-val" style={{ color: monthTrades.length ? (monthNet > 0 ? "var(--desktop-win)" : monthNet < 0 ? "var(--desktop-loss)" : "var(--desktop-text-primary)") : "var(--desktop-text-muted)" }}>
            {monthTrades.length ? formatMoney(monthNet) : "-"}
          </span>
        </span>
        <span className="pnl-cal-pill">
          <span className="pnl-cal-pill-label">Active days</span>
          <span className="pnl-cal-pill-val">{activeDays}</span>
        </span>
        <span className="pnl-cal-pill">
          <span className="pnl-cal-pill-label">W / L</span>
          <span className="pnl-cal-pill-val">
            <span style={{ color: "var(--desktop-win)" }}>{monthWins}</span>
            <span style={{ color: "var(--desktop-text-muted)" }}> / </span>
            <span style={{ color: "var(--desktop-loss)" }}>{monthLosses}</span>
          </span>
        </span>
      </div>

      <div className="pnl-cal-grid pnl-cal-weekdays">
        {weekDays.map((wd) => (
          <div key={wd} className="pnl-cal-weekday">{wd}</div>
        ))}
      </div>

      <div className="pnl-cal-grid">
        {stats.map((s) => {
          const inMonth = isSameMonth(s.day, currentMonth);
          const isToday = isSameDay(s.day, new Date());
          const isSelected = selectedKey === s.key;
          const hasTrades = s.trades.length > 0;
          const tone = !hasTrades ? "neutral" : s.net > 0 ? "win" : s.net < 0 ? "loss" : "flat";
          return (
            <button
              type="button"
              key={s.key}
              className={[
                "pnl-cal-cell",
                inMonth ? "" : "is-outside",
                isToday ? "is-today" : "",
                isSelected ? "is-selected" : "",
                hasTrades ? "has-trades" : "",
                `tone-${tone}`,
              ].filter(Boolean).join(" ")}
              onClick={() => setSelectedKey((k) => (k === s.key ? null : s.key))}
              title={hasTrades ? `${s.key}: ${formatMoney(s.net)} (${s.trades.length} trades)` : s.key}
            >
              <div className="pnl-cal-cell-top">
                <span className="pnl-cal-daynum">{format(s.day, "d")}</span>
                {hasTrades && <span className="pnl-cal-count">{s.trades.length}</span>}
              </div>
              <div className="pnl-cal-cell-pnl">
                {hasTrades ? compactMoney(s.net) : ""}
              </div>
            </button>
          );
        })}
      </div>

      <div className="pnl-cal-detail">
        {selected ? (
          selectedTrades.length > 0 ? (
            <>
              <div className="pnl-cal-detail-head">
                <div className="pnl-cal-detail-title">
                  {format(selected.day, "EEEE, MMM d, yyyy")}
                </div>
                <div className="pnl-cal-detail-meta" style={{ color: selected.net > 0 ? "var(--desktop-win)" : selected.net < 0 ? "var(--desktop-loss)" : "var(--desktop-text-primary)" }}>
                  {formatMoney(selected.net)} <span style={{ color: "var(--desktop-text-muted)", fontWeight: 500 }}>({selected.trades.length} trade{selected.trades.length === 1 ? "" : "s"})</span>
                </div>
              </div>
              <div className="pnl-cal-detail-list">
                {selectedTrades
                  .slice()
                  .sort((a, b) => (a.time || "").localeCompare(b.time || "") || a.createdAt - b.createdAt)
                  .map((t) => (
                    <div className="pnl-cal-trade" key={t.id}>
                      <span className="pnl-cal-trade-symbol">{t.symbol || "(no symbol)"}</span>
                      <span className="pnl-cal-trade-side">{t.direction}</span>
                      <span className="pnl-cal-trade-time">{t.time || "-"}</span>
                      <span className="pnl-cal-trade-pnl" style={{ color: (t.pnl ?? 0) > 0 ? "var(--desktop-win)" : (t.pnl ?? 0) < 0 ? "var(--desktop-loss)" : "var(--desktop-text-muted)" }}>
                        {formatMoney(t.pnl)}
                      </span>
                    </div>
                  ))}
              </div>
            </>
          ) : (
            <div className="pnl-cal-detail-empty">No trades on {format(selected.day, "MMM d, yyyy")}.</div>
          )
        ) : (
          <div className="pnl-cal-detail-empty">Select a day to see its trades.</div>
        )}
      </div>
    </div>
  );
}
