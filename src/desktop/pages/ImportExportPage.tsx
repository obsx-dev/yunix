import React, { useRef, useState } from "react";
import type { Trade } from "../lib/tradeTypes";
import { normalizeTrades } from "../lib/tradeTypes";

interface Props {
  trades: Trade[];
  onImport: (trades: Trade[], mode: "merge" | "replace") => Promise<void>;
  saving: boolean;
  canPersist: boolean;
}

function download(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function toCsv(trades: Trade[]): string {
  const headers = ["id","date","time","symbol","direction","entryPrice","exitPrice","size","fees","pnl","setup","tags","notes","createdAt","updatedAt"];
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = trades.map((t) => [
    t.id, t.date, t.time, t.symbol, t.direction, t.entryPrice, t.exitPrice, t.size, t.fees, t.pnl, t.setup, t.tags.join("|"), t.notes, t.createdAt, t.updatedAt,
  ].map(esc).join(","));
  return [headers.join(","), ...rows].join("\n");
}

function parseCsv(text: string): Record<string, string>[] {
  // Minimal CSV parser (handles quotes). Good enough for our own export.
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQ) {
      if (ch === '"' && next === '"') { cur += '"'; i++; }
      else if (ch === '"') { inQ = false; }
      else { cur += ch; }
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ",") { row.push(cur); cur = ""; }
      else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
      else if (ch === "\r") { /* ignore */ }
      else { cur += ch; }
    }
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).filter((r) => r.some((c) => c.trim() !== "")).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => { obj[h] = r[idx] ?? ""; });
    return obj;
  });
}

function csvToTrades(text: string): Trade[] {
  const rows = parseCsv(text);
  const mapped = rows.map((r) => {
    const num = (k: string) => { const v = r[k]?.trim(); if (!v) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
    const numReq = (k: string) => { const n = num(k); return n == null ? Date.now() : n; };
    return {
      id: r.id || undefined,
      date: r.date || undefined,
      time: r.time || "",
      symbol: r.symbol || "",
      direction: r.direction === "short" ? "short" : "long",
      entryPrice: num("entryPrice"),
      exitPrice: num("exitPrice"),
      size: num("size"),
      fees: num("fees"),
      pnl: num("pnl"),
      setup: r.setup || "",
      notes: r.notes || "",
      tags: r.tags ? r.tags.split("|").map((s) => s.trim()).filter(Boolean) : [],
      createdAt: numReq("createdAt"),
      updatedAt: numReq("updatedAt"),
    };
  });
  return normalizeTrades(mapped);
}

export default function ImportExportPage({ trades, onImport, saving, canPersist }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const exportJson = () => {
    download(`yunix-trades-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), trades }, null, 2), "application/json");
    setStatus(`Exported ${trades.length} trades as JSON.`);
    setError(null);
  };

  const exportCsv = () => {
    download(`yunix-trades-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(trades), "text/csv");
    setStatus(`Exported ${trades.length} trades as CSV.`);
    setError(null);
  };

  const handleFile = async (file: File) => {
    setStatus(null);
    setError(null);
    try {
      const text = await file.text();
      let incoming: Trade[] = [];
      if (file.name.toLowerCase().endsWith(".csv")) {
        incoming = csvToTrades(text);
      } else {
        const parsed = JSON.parse(text) as unknown;
        if (Array.isArray(parsed)) {
          incoming = normalizeTrades(parsed);
        } else if (typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { trades?: unknown }).trades)) {
          incoming = normalizeTrades((parsed as { trades: unknown }).trades);
        } else {
          throw new Error("JSON must be an array of trades or an object with a 'trades' array.");
        }
      }
      if (incoming.length === 0) {
        throw new Error("No valid trades found in the file.");
      }
      if (mode === "replace") {
        if (!window.confirm(`Replace all ${trades.length} existing trades with ${incoming.length} imported trades?`)) return;
      } else {
        if (!window.confirm(`Import ${incoming.length} trades and merge with your existing ${trades.length} trades?`)) return;
      }
      await onImport(incoming, mode);
      setStatus(`Imported ${incoming.length} trades (${mode}).`);
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="page">
      <div className="page-inner narrow">
        <div className="page-head">
          <div>
            <h1 className="page-title">Import / Export</h1>
            <p className="page-sub">Back up your trades or move them between machines. Everything stays local.</p>
          </div>
        </div>

        {!canPersist && (
          <div className="notice notice-warn" role="status">
            <span>Running outside Tauri: file import and export work, but writing to the local desktop store does not.</span>
          </div>
        )}

        {status && (
          <div className="notice notice-info" role="status">
            <span>{status}</span>
          </div>
        )}

        {error && (
          <div className="notice notice-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div className="grid-half" style={{ marginBottom: 16 }}>
          <div className="card card-pad">
            <div className="section-title">Export</div>
            <p className="page-sub" style={{ marginBottom: 16 }}>
              Download your {trades.length} trades as a file. JSON keeps every field; CSV opens in a spreadsheet.
            </p>
            <div className="page-actions">
              <button className="btn btn-primary" onClick={exportJson}>Export JSON</button>
              <button className="btn" onClick={exportCsv}>Export CSV</button>
            </div>
          </div>

          <div className="card card-pad">
            <div className="section-title">Import</div>
            <p className="page-sub" style={{ margin: "0 0 14px" }}>
              Import a Yunix JSON or CSV export, or a JSON array of trade objects.
            </p>
            <div style={{ marginBottom: 14 }}>
              <span className="field-label">Import mode</span>
              <div className="radio-row">
                <label>
                  <input type="radio" name="mode" checked={mode === "merge"} onChange={() => setMode("merge")} />
                  Merge with existing
                </label>
                <label>
                  <input type="radio" name="mode" checked={mode === "replace"} onChange={() => setMode("replace")} />
                  Replace all
                </label>
              </div>
            </div>
            <input ref={fileRef} type="file" accept=".json,.csv,application/json,text/csv" style={{ display: "none" }}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f); }} />
            <button className="btn" disabled={saving} onClick={() => fileRef.current?.click()}>
              {saving ? "Importing…" : "Choose file"}
            </button>
          </div>
        </div>

        <div className="card card-pad">
          <div className="section-title">Good to know</div>
          <ul className="rule-list">
            <li>Exports include every field, notes and tags included. Keep a copy somewhere safe.</li>
            <li>Merge adds imported trades next to the existing ones, so re-importing the same file can duplicate trades.</li>
            <li>Replace overwrites your current list with the imported file.</li>
            <li>Live data sits in your Windows AppData folder, described under Settings.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
