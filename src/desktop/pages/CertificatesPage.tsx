import React, { useEffect, useMemo, useState } from "react";
import { X, Upload, Trash2, Eye } from "lucide-react";
import { showConfirmCard } from "@/lib/uiDialogs";

interface Certificate {
  id: string;
  title: string;
  milestone: string;
  issuedDate: string;
  notes: string;
  imageDataUrl: string | null;
  fileName: string;
  createdAt: number;
}

const STORAGE_KEY = "yunix.certificates.v1";

function loadCerts(): Certificate[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((c) => c && typeof c.id === "string");
  } catch { return []; }
}
function saveCerts(certs: Certificate[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(certs));
}
function uid() { return `cert_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`; }
function fmtDate(iso: string) {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
function fmtDateTime(ts: number) {
  try { return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); } catch { return "—"; }
}

export default function CertificatesPage() {
  const [certs, setCerts] = useState<Certificate[]>(() => loadCerts());
  const [showModal, setShowModal] = useState(false);
  const [viewCert, setViewCert] = useState<Certificate | null>(null);
  const [title, setTitle] = useState("");
  const [milestone, setMilestone] = useState("");
  const [issuedDate, setIssuedDate] = useState("");
  const [notes, setNotes] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);

  useEffect(() => { saveCerts(certs); }, [certs]);

  const reset = () => { setTitle(""); setMilestone(""); setIssuedDate(""); setNotes(""); setImageDataUrl(null); setFileName(""); setFileError(null); };

  const onFile = async (file: File | null) => {
    if (!file) return;
    setFileError(null);
    setFileName(file.name);
    if (!file.type.startsWith("image/")) {
      // allow non-image but no preview
      setImageDataUrl(null);
      setFileError("Preview available for images only. File name will be saved.");
      return;
    }
    if (file.size > 2_500_000) {
      setFileError("Image is large (over 2.5MB). It may not persist in local storage.");
    }
    const reader = new FileReader();
    reader.onload = () => setImageDataUrl(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => setFileError("Could not read file.");
    reader.readAsDataURL(file);
  };

  const addCert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) { setFileError("Title / Firm is required."); return; }
    const cert: Certificate = {
      id: uid(),
      title: title.trim(),
      milestone: milestone.trim(),
      issuedDate,
      notes: notes.trim(),
      imageDataUrl,
      fileName,
      createdAt: Date.now(),
    };
    setCerts((prev) => [cert, ...prev]);
    setShowModal(false);
    reset();
  };

  const removeCert = async (cert: Certificate) => {
    const ok = await showConfirmCard({
      title: "Delete certificate",
      message: `Delete "${cert.title}"? This cannot be undone.`,
      confirmText: "Delete",
      cancelText: "Cancel",
      variant: "danger",
    });
    if (!ok) return;
    setCerts((prev) => prev.filter((c) => c.id !== cert.id));
    if (viewCert?.id === cert.id) setViewCert(null);
  };

  return (
    <div className="page ynx-accounts-page">
      <header className="ynx-acc-header">
        <div>
          <h1 className="page-title">Certificates</h1>
          <p className="ynx-acc-subtitle">Store and manage your funded, evaluation, and milestone certificates.</p>
        </div>
        <button type="button" className="ynx-btn-light" onClick={() => { reset(); setShowModal(true); }} style={{ minWidth: 170, textAlign: "center" }}>+ Upload Certificate</button>
      </header>

      {certs.length === 0 ? (
        <div className="ynx-empty-state-card">
          <div className="ynx-empty-icon"><AwardPlaceholder /></div>
          <div className="ynx-empty-title">No certificates yet</div>
          <div className="ynx-muted-sm">Upload your first certificate to keep milestones in one place.</div>
        </div>
      ) : (
        <div className="ynx-grid-3">
          {certs.map((c) => (
            <article key={c.id} className="ynx-dark-card">
              <button type="button" className="ynx-cert-thumb" onClick={() => setViewCert(c)} aria-label={`View ${c.title}`}>
                {c.imageDataUrl ? <img src={c.imageDataUrl} alt={c.title} /> : <div className="ynx-cert-fallback"><span className="ynx-eyebrow">CERTIFICATE</span><div className="ynx-cert-fallback-title">{c.title}</div></div>}
                {c.milestone ? <span className="ynx-cert-badge">{c.milestone}</span> : null}
              </button>
              <div className="ynx-card-content">
                <div className="ynx-acc-name">{c.title}</div>
                <div className="ynx-muted-sm">Issued: {fmtDate(c.issuedDate)}</div>
                <div className="ynx-muted-sm">{c.milestone || "Milestone not set"}</div>
                <div className="ynx-card-foot-row">
                  <span className="ynx-muted-sm">Uploaded {fmtDateTime(c.createdAt)}</span>
                  <div className="ynx-card-actions">
                    <button type="button" className="ynx-icon-btn" onClick={() => setViewCert(c)} aria-label="View"><Eye size={14} /></button>
                    <button type="button" className="ynx-icon-btn ynx-icon-btn-danger" onClick={() => void removeCert(c)} aria-label="Delete"><Trash2 size={14} /></button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {showModal ? (
        <div className="ynx-modal-backdrop" role="dialog" aria-modal="true" aria-label="Upload certificate" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="ynx-modal">
            <div className="ynx-modal-head">
              <div>
                <div className="ynx-eyebrow">NEW CERTIFICATE</div>
                <h2 className="ynx-modal-title">Upload certificate</h2>
              </div>
              <button type="button" className="ynx-icon-btn" onClick={() => setShowModal(false)} aria-label="Close"><X size={16} /></button>
            </div>
            <form className="ynx-form" onSubmit={addCert}>
              <label className="ynx-field"><span>Title / Firm</span><input className="ynx-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nostro, Quant Tekel, Equity Edge..." /></label>
              <label className="ynx-field"><span>Milestone / Tag</span><input className="ynx-input" value={milestone} onChange={(e) => setMilestone(e.target.value)} placeholder="Funded Trader, Phase 1 Passed..." /></label>
              <label className="ynx-field"><span>Issued date</span><input type="date" className="ynx-input" value={issuedDate} onChange={(e) => setIssuedDate(e.target.value)} /></label>
              <label className="ynx-field"><span>Image / File</span><input className="ynx-input" type="file" accept="image/*,.pdf" onChange={(e) => void onFile(e.target.files?.[0] ?? null)} /></label>
              <label className="ynx-field ynx-field-span2"><span>Notes</span><input className="ynx-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional notes" /></label>
              {fileName || fileError ? <div className={`ynx-import-status ynx-field-span2 ${fileError ? "is-error" : "is-ready"}`}>{fileError || `${fileName} selected.`}</div> : null}
              {imageDataUrl ? <div className="ynx-cert-preview ynx-field-span2"><img src={imageDataUrl} alt="Preview" /></div> : null}
              <div className="ynx-form-actions">
                <button type="button" className="ynx-btn-ghost" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="ynx-btn-light">Save certificate</button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {viewCert ? (
        <div className="ynx-modal-backdrop" role="dialog" aria-modal="true" aria-label="Certificate preview" onClick={(e) => { if (e.target === e.currentTarget) setViewCert(null); }}>
          <div className="ynx-modal ynx-modal-wide">
            <div className="ynx-modal-head">
              <div>
                <div className="ynx-eyebrow">{viewCert.milestone || "CERTIFICATE"}</div>
                <h2 className="ynx-modal-title">{viewCert.title}</h2>
                <div className="ynx-muted-sm">Issued {fmtDate(viewCert.issuedDate)} • Uploaded {fmtDateTime(viewCert.createdAt)}</div>
              </div>
              <button type="button" className="ynx-icon-btn" onClick={() => setViewCert(null)} aria-label="Close"><X size={16} /></button>
            </div>
            {viewCert.imageDataUrl ? <div className="ynx-cert-preview ynx-cert-preview-lg"><img src={viewCert.imageDataUrl} alt={viewCert.title} /></div> : <div className="ynx-empty-state-card"><div className="ynx-muted-sm">No image preview for this certificate.</div></div>}
            {viewCert.notes ? <p className="ynx-muted-p" style={{ marginTop: 12 }}>{viewCert.notes}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AwardPlaceholder() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="5" /><path d="M8.21 13.89 7 23l5-3 5 3-1.21-9.12" />
    </svg>
  );
}
