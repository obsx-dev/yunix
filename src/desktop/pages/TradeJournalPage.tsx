import React, { useMemo, useState } from "react";
import type { Trade, TradeFormValues } from "../lib/tradeTypes";
import { showConfirmCard } from "@/lib/uiDialogs";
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
  const [resultFilter, setResultFilter] = useState<"all" | "win" | "loss" | "open">("all");
  const [directionFilter, setDirectionFilter] = useState<"all" | "long" | "short">("all");
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(true);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const sorted = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = [...trades].sort((a, b) => {
      const da = `${a.date} ${a.time}`;
      const db = `${b.date} ${b.time}`;
      return db.localeCompare(da) || b.createdAt - a.createdAt;
    });
    return list.filter((t) => {
      const r = deriveResult(t.pnl);
      if (resultFilter !== "all" && r !== resultFilter) return false;
      if (directionFilter !== "all" && t.direction !== directionFilter) return false;
      if (!q) return true;
      return [t.symbol, t.direction, t.setup, t.notes, t.tags.join(" "), t.date, t.session, t.emotion, t.reviewNote]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [trades, filter, resultFilter, directionFilter]);

  const junkTrades = useMemo(() => trades.filter((t) => {
    const symbol = (t.symbol || "").trim().toUpperCase();
    const hasSymbol = !!symbol && symbol !== "UNKNOWN";
    const hasPrices = t.entryPrice != null || t.exitPrice != null;
    const hasSize = t.size != null;
    const hasPnl = t.pnl != null;
    const hasFees = t.fees != null;
    const hasNotes = !!(t.notes && t.notes.trim());
    const hasSetup = !!(t.setup && t.setup.trim());
    return !(hasSymbol || hasPrices || hasSize || hasPnl || hasFees || hasNotes || hasSetup);
  }), [trades]);

  const handleCleanupJunk = async () => {
    if (junkTrades.length === 0) return;
    const ok = await showConfirmCard({
      title: "Remove junk trades",
      message: `Delete ${junkTrades.length} empty/import-junk trade${junkTrades.length === 1 ? "" : "s"} (UNKNOWN symbol, no prices/size/P&L/notes)? This cannot be undone.`,
      confirmText: "Delete junk trades",
      cancelText: "Cancel",
      variant: "danger",
    });
    if (!ok) return;
    const junkIds = new Set(junkTrades.map((t) => t.id));
    try {
      await onSave(trades.filter((t) => !junkIds.has(t.id)));
      setSelectedIds((prev) => { const next = new Set(prev); junkIds.forEach((id) => next.delete(id)); return next; });
      setNotice(`Removed ${junkTrades.length} junk trade${junkTrades.length === 1 ? "" : "s"}.`);
    } catch {
      // parent surfaces storage error
    }
  };

  const visibleIds = useMemo(() => sorted.map((t) => t.id), [sorted]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const someVisibleSelected = visibleIds.some((id) => selectedIds.has(id));

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    const ids = trades.filter((t) => selectedIds.has(t.id)).map((t) => t.id);
    if (ids.length === 0) return;
    const ok = await showConfirmCard({
      title: "Delete selected trades",
      message: `Delete ${ids.length} selected trade${ids.length === 1 ? "" : "s"}? This cannot be undone.`,
      confirmText: "Delete selected",
      cancelText: "Cancel",
      variant: "danger",
    });
    if (!ok) return;
    const del = new Set(ids);
    try {
      await onSave(trades.filter((t) => !del.has(t.id)));
      setSelectedIds(new Set());
      if (editingId && del.has(editingId)) reset();
      setNotice(`Deleted ${ids.length} trade${ids.length === 1 ? "" : "s"}.`);
    } catch {
      // parent surfaces storage error
    }
  };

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

  const liveR = useMemo(() => {
    const entry = toNum(form.entryPrice);
    const exit = toNum(form.exitPrice);
    const sl = toNum(form.stopLoss);
    if (entry == null || exit == null || sl == null) return null;
    const risk = form.direction === "long" ? entry - sl : sl - entry;
    if (risk <= 0) return null;
    const reward = form.direction === "long" ? exit - entry : entry - exit;
    return reward / risk;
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
    const ok = await showConfirmCard({
      title: "Delete trade",
      message: `Delete ${label}? This cannot be undone.`,
      confirmText: "Delete",
      cancelText: "Cancel",
      variant: "danger",
    });
    if (!ok) return;
    try {
      await onSave(trades.filter((x) => x.id !== id));
      setSelectedIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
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
              {liveR != null && <span className="muted"> · R {liveR >= 0 ? "+" : ""}{liveR.toFixed(2)}</span>}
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
            <Field label="Stop loss"><input type="number" step="any" className="input" value={form.stopLoss} onChange={(e) => set("stopLoss", e.target.value)} placeholder="Optional" /></Field>
            <Field label="Take profit"><input type="number" step="any" className="input" value={form.takeProfit} onChange={(e) => set("takeProfit", e.target.value)} placeholder="Optional" /></Field>

            <Field label="Session">
              <select className="input" value={form.session} onChange={(e) => set("session", e.target.value)}>
                <option value="">Select</option>
                <option value="Asia">Asia</option>
                <option value="London">London</option>
                <option value="New York">New York</option>
                <option value="London Close">London Close</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            <Field label="Emotion">
              <select className="input" value={form.emotion} onChange={(e) => set("emotion", e.target.value)}>
                <option value="">Select</option>
                <option value="Calm">Calm</option>
                <option value="Confident">Confident</option>
                <option value="Anxious">Anxious</option>
                <option value="FOMO">FOMO</option>
                <option value="Revenge">Revenge</option>
                <option value="Frustrated">Frustrated</option>
                <option value="Neutral">Neutral</option>
              </select>
            </Field>
            <Field label="Confidence (1-5)"><input type="number" min="1" max="5" step="1" className="input" value={form.confidence} onChange={(e) => set("confidence", e.target.value)} placeholder="3" /></Field>
            <Field label="Followed rules">
              <select className="input" value={form.followedRules} onChange={(e) => set("followedRules", e.target.value)}>
                <option value="">Select</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </Field>
            <Field label="Tags" span={2}><input className="input" value={form.tags} onChange={(e) => set("tags", e.target.value)} placeholder="news, A-setup, NY" /></Field>

            <Field label="Notes" span={3}>
              <textarea className="input" value={form.notes} onChange={(e) => set("notes", e.target.value)} placeholder="What happened, what you would repeat" rows={3} />
            </Field>
            <Field label="Post-trade review" span={3}>
              <textarea className="input" value={form.reviewNote} onChange={(e) => set("reviewNote", e.target.value)} placeholder="What did you learn? What would you do differently?" rows={3} />
            </Field>
            <Field label="Screenshot paths / URLs (one per line)" span={6}>
              <textarea className="input" value={form.screenshots} onChange={(e) => set("screenshots", e.target.value)} placeholder="C:\screenshots\entry.png&#10;https://..." rows={2} />
            </Field>
          </div>

          {form.screenshots.trim() && (
            <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap" }}>
              {form.screenshots.split(/[\n,]/).map((s) => s.trim()).filter(Boolean).map((src, i) => (
                <a key={i} href={src} target="_blank" rel="noreferrer" className="btn btn-quiet btn-sm" title={src}>
                  Screenshot {i + 1}
                </a>
              ))}
            </div>
          )}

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
          <div className="card-head" style={{ gap: 12, flexWrap: "wrap" }}>
            <div className="card-title">Trade history</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginLeft: "auto" }}>
              {selectedIds.size > 0 ? (
                <button type="button" className="btn" style={{ borderColor: "rgba(239,68,68,0.35)", color: "#f87171" }} onClick={() => void handleDeleteSelected()} disabled={saving}>
                  Delete selected ({selectedIds.size})
                </button>
              ) : null}
              {junkTrades.length > 0 ? (
                <button type="button" className="btn" style={{ borderColor: "rgba(239,68,68,0.35)", color: "#f87171" }} onClick={() => void handleCleanupJunk()} disabled={saving}>
                  Remove junk ({junkTrades.length})
                </button>
              ) : null}
              <select className="input" style={{ width: 130 }} value={resultFilter} onChange={(e) => setResultFilter(e.target.value as "all" | "win" | "loss" | "open")} aria-label="Filter by result">
                <option value="all">All results</option>
                <option value="win">Wins</option>
                <option value="loss">Losses</option>
                <option value="open">Open</option>
              </select>
              <select className="input" style={{ width: 120 }} value={directionFilter} onChange={(e) => setDirectionFilter(e.target.value as "all" | "long" | "short")} aria-label="Filter by direction">
                <option value="all">All sides</option>
                <option value="long">Long</option>
                <option value="short">Short</option>
              </select>
              <input
                className="input filter-input"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter symbol, setup, tag, note..."
                aria-label="Filter trades"
              />
            </div>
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
                    <th style={{ width: 36 }}>
                      <input
                        type="checkbox"
                        aria-label="Select all trades"
                        checked={allVisibleSelected}
                        ref={(el) => { if (el) el.indeterminate = someVisibleSelected && !allVisibleSelected; }}
                        onChange={toggleSelectAllVisible}
                      />
                    </th>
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
                      <tr key={t.id} style={selectedIds.has(t.id) ? { background: "rgba(139,92,246,0.08)" } : undefined}>
                        <td style={{ width: 36 }}>
                          <input
                            type="checkbox"
                            aria-label={`Select trade ${t.symbol || t.id}`}
                            checked={selectedIds.has(t.id)}
                            onChange={() => toggleSelectOne(t.id)}
                          />
                        </td>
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
