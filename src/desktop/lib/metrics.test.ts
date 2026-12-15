import { describe, expect, it } from "vitest";
import { computeTradeStats, groupBySymbol, groupByWeekday, tradeFingerprint } from "./metrics";
import { normalizeTrade } from "./tradeTypes";
import type { Trade } from "./tradeTypes";

function t(partial: Partial<Trade> & Pick<Trade, "id" | "date" | "pnl">): Trade {
  return {
    time: "",
    symbol: "EURUSD",
    direction: "long",
    entryPrice: null,
    exitPrice: null,
    size: null,
    fees: null,
    setup: "",
    notes: "",
    tags: [],
    createdAt: 0,
    updatedAt: 0,
    ...partial,
  };
}

describe("computeTradeStats", () => {
  it("computes core metrics consistently", () => {
    const trades: Trade[] = [
      t({ id: "1", date: "2026-01-01", time: "09:00", pnl: 100 }),
      t({ id: "2", date: "2026-01-02", time: "09:00", pnl: -50 }),
      t({ id: "3", date: "2026-01-03", time: "09:00", pnl: 25 }),
      t({ id: "4", date: "2026-01-04", time: "09:00", pnl: null }), // open
    ];
    const s = computeTradeStats(trades);
    expect(s.closed.length).toBe(3);
    expect(s.openCount).toBe(1);
    expect(s.net).toBe(75);
    expect(s.wins.length).toBe(2);
    expect(s.losses.length).toBe(1);
    expect(s.winRate).toBeCloseTo((2 / 3) * 100);
    expect(s.grossWin).toBe(125);
    expect(s.grossLoss).toBe(50);
    expect(s.profitFactor).toBeCloseTo(2.5);
    expect(s.avgWin).toBeCloseTo(62.5);
    expect(s.avgLoss).toBeCloseTo(-50);
    expect(s.expectancy).toBeCloseTo((2 / 3) * 62.5 + (1 / 3) * -50);
    expect(s.maxDrawdown).toBe(50);
    expect(s.equityCurve.map((p) => p.value)).toEqual([100, 50, 75]);
  });

  it("returns null metrics for no closed trades", () => {
    const s = computeTradeStats([t({ id: "1", date: "2026-01-01", pnl: null })]);
    expect(s.closed.length).toBe(0);
    expect(s.winRate).toBeNull();
    expect(s.profitFactor).toBeNull();
    expect(s.expectancy).toBeNull();
  });
});

describe("grouping", () => {
  it("groups by symbol and weekday", () => {
    const trades: Trade[] = [
      t({ id: "1", date: "2026-01-05", symbol: "XAUUSD", pnl: 10 }), // Mon
      t({ id: "2", date: "2026-01-05", symbol: "XAUUSD", pnl: -5 }),
      t({ id: "3", date: "2026-01-06", symbol: "EURUSD", pnl: 20 }), // Tue
    ];
    const bySym = groupBySymbol(trades);
    expect(bySym[0].symbol).toBe("EURUSD");
    expect(bySym.find((s) => s.symbol === "XAUUSD")?.net).toBe(5);
    const byDay = groupByWeekday(trades);
    expect(byDay.find((d) => d.name === "Mon")?.net).toBe(5);
    expect(byDay.find((d) => d.name === "Tue")?.net).toBe(20);
  });
});

describe("normalizeTrade aliases", () => {
  it("maps web-shaped trade fields", () => {
    const n = normalizeTrade({
      pair: "GBPUSD",
      profit: "12.5",
      trade_date: "2026-05-01 10:30:00",
      trade_type: "sell",
      entry_price: "1.25",
      close_price: "1.24",
      volume: "2",
    } as unknown as Parameters<typeof normalizeTrade>[0]);
    expect(n).not.toBeNull();
    expect(n?.symbol).toBe("GBPUSD");
    expect(n?.pnl).toBe(12.5);
    expect(n?.date).toBe("2026-05-01");
    expect(n?.time).toBe("10:30");
    expect(n?.direction).toBe("short");
    expect(n?.entryPrice).toBe(1.25);
    expect(n?.exitPrice).toBe(1.24);
    expect(n?.size).toBe(2);
  });

  it("rejects empty rows", () => {
    expect(normalizeTrade({})).toBeNull();
    expect(normalizeTrade({ foo: "bar" })).toBeNull();
  });
});

describe("tradeFingerprint", () => {
  it("is stable for same trade identity", () => {
    const a = t({ id: "a", date: "2026-01-01", time: "10:00", symbol: "XAUUSD", direction: "long", entryPrice: 1, exitPrice: 2, size: 1, pnl: 10 });
    const b = t({ id: "b", date: "2026-01-01", time: "10:00", symbol: "XAUUSD", direction: "long", entryPrice: 1, exitPrice: 2, size: 1, pnl: 10 });
    expect(tradeFingerprint(a)).toBe(tradeFingerprint(b));
  });
});
