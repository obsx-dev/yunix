import React, { useMemo, useState } from "react";
import type { Trade, TradeFormValues } from "../lib/tradeTypes";
import {
  computePnl,
  deriveResult,
  emptyForm,
  formToTrade,
  formatMoney,
  formatNum,
  toNum,
  tradeToForm,
} from "../lib/tradeTypes";

interface Props {
  trades: Trade[];
  onSave: (trades: Trade[]) => Promise<void>;
  saving: boolean;
  canPersist: boolean;
}

function Field({
  label,
  children,
  span,
}: {
  label: string;
  children: React.ReactNode;
  span?: number;
}) {
  return (
    <label className="field" style={{ gridColumn: span ? `span ${span}` : undefined }}>
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

export default function TradeJournalPage({ trades, onSave, saving, canPersist }: Props) {
  const [form, setForm] = useState<TradeFormValues>(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(true);

  const sorted = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = [...trades].sort((a, b) => {
      const da = `${a.date} ${a.time}`;
      const db = `${b.date} ${b.time}`;
      return db.localeCompare(da) || b.createdAt - a.createdAt;
    });
    if (!q) return list;
    return list.filter((t) =>
      [t.symbol, t.direction, t.setup, t.notes, t.tags.join(" "), t.date]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [trades, filter]);

  const set = (k: keyof TradeFormValues, v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  const reset = () => {
    setForm(emptyForm());
    setEditingId(null);
  };

  const livePnl = useMemo(() => {
    if (form.pnl.trim()) return toNum(form.pnl);
    return computePnl({
      direction: form.direction,
      entryPrice: toNum(form.entryPrice),
      exitPrice: toNum(form.exitPrice),
      size: toNum(form.size),
      fees: toNum(form.fees),
    });
  }, [form]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!form.symbol.trim()) {
      setNotice("Symbol is required.");
      return;
    }
    const trade = formToTrade(form, editingId ? trades.find((t) => t.id === editingId) : undefined);
    const next = editingId
      ? trades.map((t) => (t.id === editingId ? trade : t))
      : [trade, ...trades];
    try {
      await onSave(next);
      setNotice(editingId ? "Trade updated." : "Trade saved.");
      reset();
    } catch {
      // parent surfaces storage error
    }
  };

  const handleEdit = (t: Trade) => {
    setEditingId(t.id);
    setForm(tradeToForm(t));
    setNotice(null);
    setShowForm(true);
    document.querySelector(".page-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDelete = async (id: string) => {
    const t = trades.find((x) => x.id === id);
    const label = t ? `${t.symbol} ${t.date}` : "this trade";
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return;
    try {
      await onSave(trades.filter((x) => x.id !== id));
      if (editingId === id) reset();
      setNotice("Trade deleted.");
    } catch {
      // parent surfaces storage error
    }
  };

  const resultColor = (pnl: number | null) => {
    const r = deriveResult(pnl);
    if (r === "win") return "var(--desktop-win)";
    if (r === "loss") return "var(--desktop-loss)";
    if (r === "breakeven") return "var(--desktop-text-secondary)";
    return "var(--desktop-text-primary)";
  };

  return (
    <div className="page">
      <div className="page-inner" style={{ maxWidth: 1680 }}>
        <div className="page-head" style={{ alignItems: "flex-start" }}>
          <div>
            <h1 className="page-title">Trade journal</h1>
            <p className="page-sub">
              {trades.length} {trades.length === 1 ? "trade" : "trades"} stored locally on this device.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {!canPersist && <span className="card-meta">Browser preview (not saved to this device)</span>}
            <button type="button" className="btn btn-primary" onClick={() => { setShowForm((v) => !v); setNotice(null); }}>
              {showForm ? "Hide form" : (editingId ? "Edit trade" : "Add trade")}
            </button>
          </div>
        </div>

        {notice && (
          <div className="notice notice-info" role="status">
            <span>{notice}</span>
          </div>
        )}

        {showForm && (
        <form onSubmit={handleSubmit} className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="form-row">
            <div className="card-title">{editingId ? "Edit trade" : "New trade"}</div>
            <div className="figure">
              P&amp;L{" "}
              <span style={{ color: resultColor(livePnl) }}>{formatMoney(livePnl)}</span>
              <span className="muted"> {form.pnl.trim() ? "manual" : "auto"}</span>
            </div>
          </div>

          <div className="form-grid">
            <Field label="Date"><input type="date" className="input" value={form.date} onChange={(e) => set("date", e.target.value)} /></Field>
            <Field label="Time"><input type="time" className="input" value={form.time} onChange={(e) => set("time", e.target.value)} /></Field>
            <Field label="Symbol"><input className="input" value={form.symbol} onChange={(e) => set("symbol", e.target.value)} placeholder="EURUSD" /></Field>
            <Field label="Direction">
              <select className="input" value={form.direction} onChange={(e) => set("direction", e.target.value)}>
                <option value="long">Long</option>
                <option value="short">Short</option>
              </select>
            </Field>
            <Field label="Entry price"><input type="number" step="any" className="input" value={form.entryPrice} onChange={(e) => set("entryPrice", e.target.value)} placeholder="0.00" /></Field>
            <Field label="Exit price"><input type="number" step="any" className="input" value={form.exitPrice} onChange={(e) => set("exitPrice", e.target.value)} placeholder="0.00" /></Field>

            <Field label="Size / lots"><input type="number" step="any" className="input" value={form.size} onChange={(e) => set("size", e.target.value)} placeholder="1" /></Field>
            <Field label="Fees"><input type="number" step="any" className="input" value={form.fees} onChange={(e) => set("fees", e.target.value)} placeholder="0" /></Field>
            <Field label="P&L override"><input type="number" step="any" className="input" value={form.pnl} onChange={(e) => set("pnl", e.target.value)} placeholder="Auto" /></Field>
            <Field label="Setup / strategy"><input className="input" value={form.setup} onChange={(e) => set("setup", e.target.value)} placeholder="Breakout, pullback" /></Field>
            <Field label="Tags" span={2}><input className="input" value={form.tags} onChange={(e) => set("tags", e.target.value)} placeholder="news, A-setup, NY" /></Field>

            <Field label="Notes" span={6}>
              <textarea className="input" value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="What happened, what you would repeat" rows={3} />
            </Field>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving..." : editingId ? "Update trade" : "Save trade"}
            </button>
            {editingId && (
              <button type="button" className="btn" onClick={reset}>Cancel edit</button>
            )}
            <span className="spacer">{canPersist ? "Saved locally on this device" : "Local-only preview"}</span>
          </div>
        </form>
        )}

        <div className="card">
          <div className="card-head">
            <div className="card-title">Trade history</div>
            <input
              className="input filter-input"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter by symbol, setup, tag or note"
              aria-label="Filter trades"
            />
          </div>

          {sorted.length === 0 ? (
            <div className="empty-row">
              {trades.length === 0 ? "No trades yet. Add your first trade above." : "No trades match this filter."}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table table-wide">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Symbol</th>
                    <th>Direction</th>
                    <th className="num">Entry</th>
                    <th className="num">Exit</th>
                    <th className="num">Size</th>
                    <th className="num">P&amp;L</th>
                    <th>Setup</th>
                    <th>Tags</th>
                    <th>Notes</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((t) => {
                    const r = deriveResult(t.pnl);
                    return (
                      <tr key={t.id}>
                        <td className="num cell-left">
                          {t.date}
                          {t.time ? <span className="muted"> {t.time}</span> : null}
                        </td>
                        <td className="cell-strong">{t.symbol || "—"}</td>
                        <td className="dir">{t.direction === "long" ? "Long" : "Short"}</td>
                        <td className="num cell-dim">{formatNum(t.entryPrice)}</td>
                        <td className="num cell-dim">{formatNum(t.exitPrice)}</td>
                        <td className="num cell-dim">{formatNum(t.size)}</td>
                        <td className="num" style={{ color: resultColor(t.pnl) }}>
                          {formatMoney(t.pnl)}
                          {r === "open" && <span className="muted"> open</span>}
                        </td>
                        <td className="cell-setup" title={t.setup}>{t.setup || "—"}</td>
                        <td className="cell-tags">{t.tags.length ? t.tags.join(", ") : "—"}</td>
                        <td className="cell-notes" title={t.notes}>{t.notes || "—"}</td>
                        <td className="cell-actions">
                          <button type="button" className="btn btn-quiet btn-sm" onClick={() => handleEdit(t)}>Edit</button>
                          <button type="button" className="btn btn-quiet btn-sm btn-danger" onClick={() => void handleDelete(t.id)}>Delete</button>
                        </td>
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
