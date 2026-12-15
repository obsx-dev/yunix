import React, { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { showConfirmCard } from "@/lib/uiDialogs";
import {
  checkForUpdate,
  downloadAndInstallUpdate,
  formatBytes,
  getCurrentVersion,
  getLastUpdateCheckAt,
  type UpdateCheckResult,
  type UpdateProgress,
} from "../lib/updateService";

interface Props {
  isLocal: boolean;
  tradeCount: number;
  schemaVersion: number | null;
  updatedAt: number | null;
  onReload: () => void;
  onSaveSnapshot: () => void;
  saving: boolean;
  loading: boolean;
}

function fmtTs(ms: number | null): string {
  if (!ms) return "-";
  try { return new Date(ms).toLocaleString(); } catch { return String(ms); }
}

export default function SettingsPage({ isLocal, tradeCount, schemaVersion, updatedAt, onReload, onSaveSnapshot, saving, loading }: Props) {
  const [appVersion, setAppVersion] = useState<string>("0.1.0");
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<UpdateProgress | null>(null);
  const [lastCheckAt, setLastCheckAt] = useState<number | null>(() => getLastUpdateCheckAt());

  useEffect(() => {
    void getCurrentVersion().then(setAppVersion);
  }, []);

  const dataPathHint = isLocal
    ? "On this device (app data folder). Technical path: %APPDATA%\\com.yunix.desktop\\ (data.json + backup-*.json)."
    : "Browser preview only (not saved to this device).";

  const handleCheck = async () => {
    setChecking(true);
    setProgress(null);
    try {
      const result = await checkForUpdate();
      setUpdateResult(result);
      setLastCheckAt(getLastUpdateCheckAt());
    } finally {
      setChecking(false);
    }
  };

  const handleInstall = async () => {
    if (!updateResult || updateResult.status !== "available") return;
    const confirmed = await showConfirmCard({
      title: "Install update",
      message: `Install Yunix ${updateResult.info.availableVersion ?? "update"}?\n\nThe update will be downloaded, verified, and installed. Yunix will restart when required. Your local journal, backtest sessions, and settings are preserved.`,
      confirmText: "Install update",
      cancelText: "Not now",
      variant: "primary",
    });
    if (!confirmed) return;
    setInstalling(true);
    setProgress(null);
    try {
      const res = await downloadAndInstallUpdate((p) => setProgress(p));
      if (res.status === "error" || res.status === "not-configured") {
        setUpdateResult((prev) => prev ? { ...prev, status: "error", message: res.message } : prev);
      }
      // On success, relaunch is attempted by the service; if it returns, show message.
      if (res.status === "installed") {
        setUpdateResult((prev) => prev ? { ...prev, status: "error", message: "Update installed. Please restart Yunix if it did not restart automatically." } : prev);
      }
    } finally {
      setInstalling(false);
    }
  };

  const statusLabel = (() => {
    if (checking) return "Checking for updates...";
    if (installing) return "Downloading and installing update...";
    if (!updateResult) return "Not checked yet.";
    switch (updateResult.status) {
      case "up-to-date": return "Yunix is up to date.";
      case "available": return `Update available: v${updateResult.info.availableVersion}`;
      case "error": return "Update check/install failed.";
      case "not-configured": return "Updater not fully configured.";
      default: return "Not checked yet.";
    }
  })();

  return (
    <div className="page">
      <div className="page-inner narrow">
        <div className="page-head">
          <div>
            <h1 className="page-title">Settings</h1>
            <p className="page-sub">Local storage, updates, and app information.</p>
          </div>
        </div>

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="section-title">Storage</div>
          <div className="kv-grid">
            {[
              ["Storage", isLocal ? "Stored locally on this device" : "Browser preview (not saved to this device)"],
              ["Data location", dataPathHint],
              ["Schema version", schemaVersion != null ? String(schemaVersion) : "-"],
              ["Trades stored", String(tradeCount)],
              ["Last updated", fmtTs(updatedAt)],
            ].map(([k, v]) => (
              <React.Fragment key={k}>
                <span className="kv-key">{k}</span>
                <span className="kv-val wide">{v}</span>
              </React.Fragment>
            ))}
          </div>
          <div className="form-actions">
            <button className="btn" onClick={onReload} disabled={loading || !isLocal}>
              {loading ? "Loading..." : "Reload from disk"}
            </button>
            <button className="btn" onClick={onSaveSnapshot} disabled={saving || !isLocal}>
              {saving ? "Saving..." : "Save snapshot now"}
            </button>
          </div>
        </div>

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="section-title">Updates</div>
          <div className="kv-grid">
            {[
              ["Installed version", `v${appVersion}`],
              ["Update status", statusLabel],
              ["Latest available", updateResult?.info.availableVersion ? `v${updateResult.info.availableVersion}` : "-"],
              ["Last checked", fmtTs(lastCheckAt)],
              ["Update channel", "Stable (GitHub Releases)"],
            ].map(([k, v]) => (
              <React.Fragment key={k}>
                <span className="kv-key">{k}</span>
                <span className="kv-val wide">{v}</span>
              </React.Fragment>
            ))}
          </div>

          {updateResult?.status === "available" ? (
            <div className="notice notice-info" role="status" style={{ marginTop: 12 }}>
              <span>
                <span className="notice-strong">Update available: v{updateResult.info.availableVersion}</span>
                <br />
                Current version: v{updateResult.info.currentVersion}
                {updateResult.info.notes ? <><br />{updateResult.info.notes}</> : null}
              </span>
            </div>
          ) : null}

          {updateResult?.status === "up-to-date" ? (
            <div className="notice notice-info" role="status" style={{ marginTop: 12 }}>
              <span>Yunix is up to date (v{updateResult.info.currentVersion}).</span>
            </div>
          ) : null}

          {(updateResult?.status === "error" || updateResult?.status === "not-configured") && updateResult.message ? (
            <div className="notice notice-warn" role="status" style={{ marginTop: 12 }}>
              <span>
                <span className="notice-strong">{updateResult.status === "not-configured" ? "Updater setup required" : "Update check failed"}</span>
                <br />
                {updateResult.message}
              </span>
            </div>
          ) : null}

          {installing && progress ? (
            <div className="notice" role="status" style={{ marginTop: 12 }}>
              <span>
                Downloading update: {formatBytes(progress.downloaded)}
                {progress.total ? ` / ${formatBytes(progress.total)}` : ""}
              </span>
            </div>
          ) : null}

          <div className="form-actions">
            <button className="btn" onClick={() => void handleCheck()} disabled={checking || installing || !isTauri()}>
              {checking ? "Checking..." : "Check for Updates"}
            </button>
            {updateResult?.status === "available" ? (
              <button className="btn btn-primary" onClick={() => void handleInstall()} disabled={installing || checking}>
                {installing ? "Installing..." : "Update Now"}
              </button>
            ) : null}
          </div>

          {!isLocal ? (
            <div className="muted" style={{ marginTop: 10, fontSize: 12 }}>
              Updates are only available in the installed Yunix desktop app.
            </div>
          ) : (
            <div className="muted" style={{ marginTop: 10, fontSize: 12 }}>
              Updates are verified before install. Your journal, backtest sessions, and settings stay on this PC.
            </div>
          )}
        </div>

        <div className="card card-pad" style={{ marginBottom: 16 }}>
          <div className="section-title">About Yunix Desktop</div>
          <div className="prose-block">
            <p>Yunix Desktop is a local-first trading workspace. Trades, backtest sessions, and settings live on this computer.</p>
            <p>Version {appVersion} (desktop). Use Import / Export to keep your own copies.</p>
          </div>
        </div>

        <div className="card card-pad">
          <div className="section-title">Data safety</div>
          <ul className="rule-list">
            <li>Writes go to a temp file, then replace, to reduce corruption risk.</li>
            <li>A rolling backup is kept next to the primary data file.</li>
            <li>If the primary file is damaged, the app recovers from that backup.</li>
            <li>Export a JSON backup before major changes or migrations.</li>
            <li>App updates do not delete local journal or backtest data.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
