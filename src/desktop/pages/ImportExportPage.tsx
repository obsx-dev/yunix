import React, { useRef, useState } from "react";
import { showConfirmCard } from "@/lib/uiDialogs";
import type { Trade } from "../lib/tradeTypes";
import { normalizeTrades, createId } from "../lib/tradeTypes";
import { tradeFingerprint } from "../lib/metrics";

interface Props {
  trades: Trade[];
  onImport: (trades: Trade[], mode: "merge" | "replace") => Promise<void>;
  saving: boolean;
  canPersist: boolean;
}

type ImportResult = {
  kind: "success" | "error";
  imported?: number;
  mode?: "merge" | "replace";
  totalAfter?: number;
  visible?: number;
  closed?: number;
  missingDetails?: number;
  skipped?: number;
  duplicates?: number;
  message: string;
};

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

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    if (inQ) {
      if (ch === '"' && next === '"') { cur += '"'; i++; }
      else if (ch === '"') { inQ = false; }
      else { cur += ch; }
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ",") { out.push(cur); cur = ""; }
      else { cur += ch; }
    }
  }
  out.push(cur);
  return out;
}

function isSectionMarker(cells: string[]): string | null {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length !== 1) return null;
  const name = nonEmpty[0].toLowerCase();
  if (["positions", "orders", "deals", "results", "trade history report"].includes(name)) return name;
  return null;
}

function parseMtNumber(v: string | undefined): number | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseMtDateTime(v: string | undefined): { date: string; time: string } | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  // MT format: 2026.03.19 15:24:49 or 2026.03.19 15:24
  const m = t.match(/^(\d{4})[./-](\d{2})[./-](\d{2})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    const time = m[4] ? `${m[4]}:${m[5]}` : "";
    return { date, time };
  }
  // Fallback: try ISO-like
  const m2 = t.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}:\d{2}))?/);
  if (m2) return { date: m2[1], time: m2[2] ?? "" };
  return null;
}

type MtParseResult = { trades: Trade[]; skipped: number; rejected: number; detected: boolean };

function parseMetaTraderPositionsCsv(text: string): MtParseResult | null {
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  // Detect MT report
  const hasPositions = lines.some((l) => parseCsvLine(l).map((c) => c.trim().toLowerCase()).filter(Boolean)[0] === "positions" && parseCsvLine(l).map((c) => c.trim()).filter(Boolean).length === 1);
  if (!hasPositions) return null;

  let i = 0;
  // find Positions section
  while (i < lines.length) {
    const cells = parseCsvLine(lines[i]);
    if (isSectionMarker(cells) === "positions") { i++; break; }
    i++;
  }
  if (i >= lines.length) return { trades: [], skipped: 0, rejected: 0, detected: true };

  // header
  const header = parseCsvLine(lines[i]).map((h) => h.trim());
  i++;

  // Build column index by name (first occurrence wins for non-duplicated, but Time/Price duplicate)
  const idx = (name: string): number => header.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const idxLast = (name: string): number => { for (let k = header.length - 1; k >= 0; k--) if (header[k].toLowerCase() === name.toLowerCase()) return k; return -1; };

  const colPosition = idx("position");
  const colSymbol = idx("symbol");
  const colType = idx("type");
  const colVolumeHeader = idx("volume");
  const colOpenPriceHeader = idx("price"); // first Price
  const colSL = header.findIndex((h) => h.toLowerCase().replace(/\s+/g, "") === "s/l");
  const colTP = header.findIndex((h) => h.toLowerCase().replace(/\s+/g, "") === "t/p");
  const colTimeOpen = idx("time"); // first Time
  // second Time / second Price
  let colTimeClose = -1;
  let colClosePriceHeader = -1;
  { let seenTime = 0; let seenPrice = 0;
    header.forEach((h, k) => {
      const hl = h.toLowerCase();
      if (hl === "time") { seenTime++; if (seenTime === 2) colTimeClose = k; }
      if (hl === "price") { seenPrice++; if (seenPrice === 2) colClosePriceHeader = k; }
    });
  }
  const colCommission = idx("commission");
  const colSwap = idx("swap");
  const colProfit = idx("profit");

  // If this doesn't look like an MT positions header, bail
  if (colSymbol < 0 || colType < 0 || (colVolumeHeader < 0 && colProfit < 0)) {
    return { trades: [], skipped: 0, rejected: 0, detected: true };
  }

  const trades: Trade[] = [];
  let skipped = 0;
  let rejected = 0;

  for (; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine || !rawLine.trim()) break; // end of Positions section
    const cells = parseCsvLine(rawLine);
    if (cells.map((c) => c.trim()).every((c) => !c)) break;
    const marker = isSectionMarker(cells);
    if (marker && marker !== "positions") break; // next section (Orders/Deals/Results)

    // Detect misaligned MT row: header says Volume at colVolumeHeader but cell is empty
    // while there are 8 extra empty slots after Type and the actual data is shifted right.
    // We detect shift by: if volume header cell is empty but a numeric appears at colVolumeHeader+8.
    let shift = 0;
    if (colVolumeHeader >= 0) {
      const atHeader = (cells[colVolumeHeader] ?? "").trim();
      const atShift8 = (cells[colVolumeHeader + 8] ?? "").trim();
      if (!atHeader && atShift8 && parseMtNumber(atShift8) !== null) {
        shift = 8;
      }
    }

    const get = (col: number): string => (col >= 0 ? (cells[col + (col >= 4 ? shift : 0)] ?? "") : "");
    // For columns before the shift point (0-3) no shift; from 4 onward apply shift.
    const getFixed = (col: number): string => {
      if (col < 0) return "";
      const actual = col >= 4 ? col + shift : col;
      return cells[actual] ?? "";
    };

    const symbol = getFixed(colSymbol).trim();
    const typeRaw = getFixed(colType).trim().toLowerCase();
    if (!symbol && !typeRaw) { skipped++; continue; }

    const openDt = parseMtDateTime(getFixed(colTimeOpen));
    const closeDt = parseMtDateTime(getFixed(colTimeClose));
    if (!openDt && !closeDt) {
      // not a data row
      rejected++;
      continue;
    }

    const direction = (typeRaw === "sell" || typeRaw === "short") ? "short" : "long";
    const volume = parseMtNumber(getFixed(colVolumeHeader));
    const entryPrice = parseMtNumber(getFixed(colOpenPriceHeader));
    const sl = parseMtNumber(getFixed(colSL));
    const tp = parseMtNumber(getFixed(colTP));
    const exitPrice = parseMtNumber(getFixed(colClosePriceHeader));
    const commission = parseMtNumber(getFixed(colCommission));
    const swap = parseMtNumber(getFixed(colSwap));
    const profit = parseMtNumber(getFixed(colProfit));

    // Validate: must have symbol and at least some numeric trade data
    if (!symbol || (volume == null && entryPrice == null && exitPrice == null && profit == null)) {
      rejected++;
      continue;
    }

    const id = (getFixed(colPosition).trim()) || createId();
    const feesRaw = (commission ?? 0) + (swap ?? 0);
    const fees = (commission == null && swap == null) ? null : Number(feesRaw.toFixed(10));

    const notesParts: string[] = [];
    if (openDt) notesParts.push(`Open: ${openDt.date} ${openDt.time}`.trim());
    if (closeDt) notesParts.push(`Close: ${closeDt.date} ${closeDt.time}`.trim());
    if (sl != null) notesParts.push(`SL: ${sl}`);
    if (tp != null) notesParts.push(`TP: ${tp}`);
    if (commission != null) notesParts.push(`Commission: ${commission}`);
    if (swap != null) notesParts.push(`Swap: ${swap}`);

    trades.push({
      id,
      date: (closeDt ?? openDt)!.date, // use close date as trade date
      time: (closeDt ?? openDt)!.time,
      symbol: symbol.toUpperCase(),
      direction,
      entryPrice,
      exitPrice,
      size: volume,
      fees,
      pnl: profit,
      setup: "",
      notes: notesParts.join(" | "),
      tags: ["mt-import"],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }

  return { trades, skipped, rejected, detected: true };
}

function countMeaningful(trades: Trade[]) {
  const visible = trades.filter((t) => t.symbol || t.date).length;
  const closed = trades.filter((t) => t.pnl != null).length;
  const missingDetails = trades.filter((t) => !t.symbol && t.pnl == null && t.entryPrice == null && t.exitPrice == null).length;
  return { visible, closed, missingDetails };
}

export default function ImportExportPage({ trades, onImport, saving, canPersist }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [result, setResult] = useState<ImportResult | null>(null);

  const exportJson = () => {
    download(`yunix-trades-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), trades }, null, 2), "application/json");
    setResult({ kind: "success", message: `Exported ${trades.length} trades as JSON.` });
  };

  const exportCsv = () => {
    download(`yunix-trades-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(trades), "text/csv");
    setResult({ kind: "success", message: `Exported ${trades.length} trades as CSV.` });
  };

  const handleFile = async (file: File) => {
    setResult(null);
    try {
      const text = await file.text();
      let incoming: Trade[] = [];
      let rawCount = 0;
      let skipped = 0;
      if (file.name.toLowerCase().endsWith(".csv")) {
        const mt = parseMetaTraderPositionsCsv(text);
        if (mt && mt.detected) {
          incoming = mt.trades;
          rawCount = mt.trades.length + mt.skipped + mt.rejected;
          skipped = mt.skipped + mt.rejected;
          if (incoming.length === 0) {
            throw new Error("MetaTrader/FundingPips report detected (Positions section), but no valid position rows could be imported. Check that the Positions rows contain symbol, dates, and numeric trade values.");
          }
        } else {
          const rows = parseCsv(text);
          rawCount = rows.length;
          incoming = normalizeTrades(rows);
          skipped = Math.max(0, rawCount - incoming.length);
        }
      } else {
        const parsed = JSON.parse(text) as unknown;
        const rawRows = Array.isArray(parsed)
          ? parsed
          : (typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { trades?: unknown }).trades))
            ? (parsed as { trades: unknown[] }).trades
            : null;
        if (!rawRows) {
          throw new Error("JSON must be an array of trades or an object with a 'trades' array.");
        }
        rawCount = rawRows.length;
        incoming = normalizeTrades(rawRows);
        skipped = Math.max(0, rawCount - incoming.length);
      }
      if (incoming.length === 0) {
        throw new Error("No valid trades found in the file. Check that the file contains trade rows with recognizable fields (date/symbol/pair/pnl/profit/etc.).");
      }

      // Duplicate detection (fingerprint: date/time/symbol/direction/entry/exit/size/pnl)
      const existingKeys = new Set(trades.map(tradeFingerprint));
      const seenIncoming = new Set<string>();
      let duplicates = 0;
      const deduped: Trade[] = [];
      for (const t of incoming) {
        const fp = tradeFingerprint(t);
        const isDup = seenIncoming.has(fp) || (mode === "merge" && existingKeys.has(fp));
        if (isDup) { duplicates++; continue; }
        seenIncoming.add(fp);
        deduped.push(t);
      }

      if (deduped.length === 0) {
        throw new Error(`No new trades to import. ${duplicates} duplicate trade${duplicates === 1 ? "" : "s"} detected (same date/time/symbol/direction/entry/exit/size/P&L).`);
      }

      if (mode === "replace") {
        const ok = await showConfirmCard({
          title: "Replace trades",
          message: `Replace all ${trades.length} existing trades with ${deduped.length} imported trades${duplicates ? ` (${duplicates} duplicates removed)` : ""}?`,
          confirmText: "Replace",
          cancelText: "Cancel",
          variant: "danger",
        });
        if (!ok) return;
      } else {
        const ok = await showConfirmCard({
          title: "Import trades",
          message: `Import ${deduped.length} new trades and merge with your existing ${trades.length} trades${duplicates ? ` (${duplicates} duplicates skipped)` : ""}?`,
          confirmText: "Import",
          cancelText: "Cancel",
          variant: "primary",
        });
        if (!ok) return;
      }
      await onImport(deduped, mode);
      const stats = countMeaningful(deduped);
      const totalAfter = mode === "replace" ? deduped.length : trades.length + deduped.length;
      setResult({
        kind: "success",
        imported: deduped.length,
        mode,
        totalAfter,
        visible: stats.visible,
        closed: stats.closed,
        missingDetails: stats.missingDetails,
        skipped,
        duplicates,
        message: `All ${deduped.length} trades were imported successfully.`,
      });
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setResult({ kind: "error", message: e instanceof Error ? e.message : String(e) });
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

        {result && result.kind === "error" && (
          <div className="notice notice-error" role="alert">
            <span>{result.message}</span>
          </div>
        )}

        {result && result.kind === "success" && (
          <div className="card card-pad import-result-card" role="status" style={{ marginBottom: 16 }}>
            <div className="import-result-title">
              {result.imported != null ? `All ${result.imported} trades were imported successfully.` : result.message}
            </div>
            {result.imported != null ? (
              <div className="import-result-body">
                <div className="import-result-stats">
                  <span className="import-result-stat"><span className="import-result-label">Imported</span><strong>{result.imported}</strong></span>
                  <span className="import-result-stat"><span className="import-result-label">Mode</span><strong>{result.mode}</strong></span>
                  <span className="import-result-stat"><span className="import-result-label">Total in journal</span><strong>{result.totalAfter}</strong></span>
                  <span className="import-result-stat"><span className="import-result-label">With P&amp;L</span><strong>{result.closed}</strong></span>
                  {result.skipped ? <span className="import-result-stat"><span className="import-result-label">Skipped (invalid)</span><strong>{result.skipped}</strong></span> : null}
                  {result.duplicates ? <span className="import-result-stat"><span className="import-result-label">Duplicates skipped</span><strong>{result.duplicates}</strong></span> : null}
                </div>
                {result.missingDetails ? (
                  <div className="notice notice-warn" style={{ marginTop: 12, marginBottom: 0 }}>
                    <span>
                      {result.missingDetails} imported trade{result.missingDetails === 1 ? "" : "s"} are missing key details (symbol/P&amp;L/price).
                      They were imported, but may look empty in Dashboard, Trade Journal, or Analytics until the source file includes those fields.
                    </span>
                  </div>
                ) : (
                  <p className="page-sub" style={{ margin: "10px 0 0" }}>
                    Your trades are saved and should now appear in Dashboard, Trade Journal, and Analytics.
                  </p>
                )}
              </div>
            ) : (
              <p className="page-sub" style={{ margin: "8px 0 0" }}>{result.message}</p>
            )}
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
              Import a Yunix JSON/CSV export, or a web-app/CSV export with common trade columns (pair, profit, trade_date, etc.).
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
              {saving ? "Importing." : "Choose file"}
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
