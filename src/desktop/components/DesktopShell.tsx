import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SidebarNav, { type NavPage } from "./SidebarNav";
import { isTauri } from "@tauri-apps/api/core";
import {
  useLocalData,
  type LoadLocalDataResult,
  type LocalDoc,
  type RecoveryError,
} from "../hooks/useLocalData";
import { normalizeTrades, type Trade } from "../lib/tradeTypes";
import { useMarketWorkspace } from "../hooks/useMarketWorkspace";
import DashboardPage from "../pages/DashboardPage";
import BacktestPage from "../pages/BacktestPage";
import TradeJournalPage from "../pages/TradeJournalPage";
import AnalyticsPage from "../pages/AnalyticsPage";
import SettingsPage from "../pages/SettingsPage";
import ImportExportPage from "../pages/ImportExportPage";
import UpdateNotification from "./UpdateNotification";
import {
  checkForUpdate,
  downloadAndInstallUpdate,
  formatBytes,
  isVersionPostponed,
  postponeVersion,
  shouldAutoCheck,
  type UpdateCheckResult,
  type UpdateProgress,
} from "../lib/updateService";

function formatRecoveryError(err: RecoveryError): string {
  switch (err.error) {
    case "aborted_write_detected":
      return `Aborted write detected (${err.temp}). Temporary file preserved for manual recovery.`;
    case "no_recoverable_data":
      return `No recoverable data found. Preserved files: ${err.preserved.join(", ") || "none"}`;
    case "unsupported_version":
      return `Unsupported data schema version ${err.found}. Update the app before opening this file.`;
    case "invalid_shape":
      return `Invalid file shape at ${err.path}.`;
    case "checksum_mismatch":
      return `Checksum mismatch at ${err.path}.`;
    case "size_mismatch":
      return `Payload size mismatch at ${err.path}.`;
    case "promotion_failed":
      return `Backup promotion failed for ${err.source}: ${err.detail}`;
    case "io":
      return `Storage I/O error (${err.context}): ${err.detail}`;
  }
}

function defaultDoc(): LocalDoc {
  const now = Date.now();
  return {
    schema_version: 1,
    trades: [],
    settings: {},
    metadata: { created_at: now, updated_at: now },
  };
}

function docWithTrades(base: LocalDoc | null, trades: Trade[]): LocalDoc {
  const now = Date.now();
  const src = base ?? defaultDoc();
  return {
    ...src,
    schema_version: 1,
    trades,
    metadata: {
      created_at: src.metadata?.created_at ?? now,
      updated_at: now,
    },
  };
}

interface BannerProps {
  isLocal: boolean;
  isLoading: boolean;
  isSaving: boolean;
  data: LoadLocalDataResult | null;
  error: RecoveryError | null;
  onRetryLoad: () => void;
  onSaveSnapshot: () => void;
}

function LocalStatusBanner({ isLocal, isLoading, isSaving, data, error, onRetryLoad, onSaveSnapshot }: BannerProps) {
  if (!isLocal) {
    return (
      <PageBanner>
        <div className="notice notice-warn" role="status">
          <span>Browser preview: trades are held in memory and not written to disk.</span>
        </div>
      </PageBanner>
    );
  }

  if (error) {
    return (
      <PageBanner>
        <div className="notice notice-error" role="alert">
          <span>
            <span className="notice-strong">Local storage error ({error.error})</span>
            <br />
            {formatRecoveryError(error)}
          </span>
          <span className="notice-actions">
            <button type="button" className="btn btn-sm" onClick={onRetryLoad}>
              Retry load
            </button>
          </span>
        </div>
      </PageBanner>
    );
  }

  if (isLoading && !data) {
    return (
      <PageBanner>
        <div className="notice" role="status">
          <span>Loading local storage…</span>
        </div>
      </PageBanner>
    );
  }

  if (!data) return null;

  const { doc, recovery } = data;
  const isBackup = recovery.source.kind === "backup";
  const sourcePath = recovery.source.kind === "backup" ? recovery.source.path : "the primary store";
  const promotionFailed = recovery.promotion_failed;

  // The primary-verified state is the normal case; it lives in Settings instead of
  // repeating on every page. Only surface the states a trader needs to act on.
  if (!isBackup && !promotionFailed) return null;

  return (
    <PageBanner>
      <div className="notice notice-warn" role="status">
        <span>
          <span className="notice-strong">
            {promotionFailed ? "Running from backup" : "Recovered from backup"}
          </span>
          <br />
          {promotionFailed && recovery.source.kind === "backup"
            ? `Loaded from ${sourcePath}. Promotion failed: ${recovery.promotion_error ?? "unknown"}.`
            : `Loaded from ${sourcePath}. Local store v${doc.schema_version}, ${Array.isArray(doc.trades) ? doc.trades.length : 0} trades.`}
        </span>
        <span className="notice-actions">
          {promotionFailed && (
            <button type="button" className="btn btn-sm" onClick={onRetryLoad}>
              Retry promotion
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={onSaveSnapshot} disabled={isSaving}>
            {isSaving ? "Saving…" : "Save snapshot"}
          </button>
        </span>
      </div>
    </PageBanner>
  );
}

function PageBanner({ children }: { children: React.ReactNode }) {
  return (
    <div className="page-banner">
      <div className="page-banner-inner">{children}</div>
    </div>
  );
}

export default function DesktopShell() {
  const [currentPage, setCurrentPage] = useState<NavPage>("dashboard");
  const [isLocal] = useState(() => isTauri());
  const [isSaving, setIsSaving] = useState(false);
  const { data, error, isLoading, loadLocalData, saveLocalData } = useLocalData();
  const market = useMarketWorkspace();

  // Update check (non-blocking, once per interval, no repeated same-version nag)
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const autoCheckRanRef = useRef(false);

  useEffect(() => {
    if (!isLocal || autoCheckRanRef.current) return;
    if (!shouldAutoCheck()) return;
    autoCheckRanRef.current = true;
    void (async () => {
      const result = await checkForUpdate();
      if (result.status === "available" && result.info.availableVersion && isVersionPostponed(result.info.availableVersion)) {
        return; // user postponed this version
      }
      if (result.status === "available") {
        setUpdateResult(result);
      }
      // For up-to-date/error/not-configured we do not interrupt startup; Settings shows details.
    })();
  }, [isLocal]);

  // Local in-memory trades for browser preview mode; in Tauri we source from loaded doc.
  const [localTrades, setLocalTrades] = useState<Trade[]>([]);

  // When Tauri data loads, keep a normalized view.
  const tauriTrades = useMemo(() => normalizeTrades(data?.doc?.trades), [data]);
  const trades = isLocal ? tauriTrades : localTrades;

  useEffect(() => {
    // no-op; keeps hook deps honest when switching modes during dev
  }, [isLocal]);

  const persistTrades = useCallback(async (nextTrades: Trade[]) => {
    if (!isLocal) {
      setLocalTrades(nextTrades);
      return;
    }
    setIsSaving(true);
    try {
      const nextDoc = docWithTrades(data?.doc ?? null, nextTrades);
      await saveLocalData(nextDoc);
      await loadLocalData();
    } finally {
      setIsSaving(false);
    }
  }, [isLocal, data, saveLocalData, loadLocalData]);

  const handleImport = useCallback(async (incoming: Trade[], mode: "merge" | "replace") => {
    const next = mode === "replace" ? incoming : [...incoming, ...trades];
    await persistTrades(next);
  }, [trades, persistTrades]);

  const handleRetryLoad = () => { void loadLocalData().catch(() => {}); };

  const handleSaveSnapshot = () => {
    if (!data || isSaving) return;
    setIsSaving(true);
    void saveLocalData(data.doc).then(() => loadLocalData()).catch(() => {}).finally(() => setIsSaving(false));
  };

  const handleUpdateNow = async () => {
    if (!updateResult || updateResult.status !== "available") return;
    const confirmed = window.confirm(
      `Install Yunix v${updateResult.info.availableVersion ?? "update"} now?\n\nThe update will be downloaded, verified, and installed. Yunix may restart. Your journal, backtest sessions, and settings will be preserved.`
    );
    if (!confirmed) return;
    setUpdateInstalling(true);
    setUpdateProgress(null);
    const res = await downloadAndInstallUpdate((p) => setUpdateProgress(p));
    if (res.status === "error" || res.status === "not-configured") {
      setUpdateResult((prev) => prev ? { ...prev, status: "error", message: res.message } : prev);
      setUpdateInstalling(false);
      return;
    }
    // If relaunch didn't happen, keep UI responsive.
    setUpdateInstalling(false);
  };

  const handleRemindLater = () => {
    const v = updateResult?.info.availableVersion;
    if (v) postponeVersion(v);
    setUpdateDismissed(true);
  };

  const banner = (
    <LocalStatusBanner
      isLocal={isLocal}
      isLoading={isLoading}
      isSaving={isSaving}
      data={data}
      error={error}
      onRetryLoad={handleRetryLoad}
      onSaveSnapshot={handleSaveSnapshot}
    />
  );

  const page = (() => {
    switch (currentPage) {
      case "dashboard":
        return (
          <DashboardPage
            trades={trades}
            onNavigate={setCurrentPage}
            storagePathHint={isLocal ? "Stored locally on this PC." : "Browser preview, not persisted."}
          />
        );
      case "backtest":
        return (
          <BacktestPage
            market={market}
            localDoc={data?.doc ?? null}
            onSaveDoc={async (doc) => {
              await saveLocalData(doc);
              await loadLocalData();
            }}
            canPersist={isLocal}
            saving={isSaving}
          />
        );
      case "trade-journal":
        return <TradeJournalPage trades={trades} onSave={persistTrades} saving={isSaving} canPersist={isLocal} />;
      case "analytics":
        return <AnalyticsPage trades={trades} />;
      case "settings":
        return (
          <SettingsPage
            isLocal={isLocal}
            tradeCount={trades.length}
            schemaVersion={data?.doc?.schema_version ?? (isLocal ? null : 1)}
            updatedAt={data?.doc?.metadata?.updated_at ?? null}
            onReload={handleRetryLoad}
            onSaveSnapshot={handleSaveSnapshot}
            saving={isSaving}
            loading={isLoading}
          />
        );
      case "import-export":
        return <ImportExportPage trades={trades} onImport={handleImport} saving={isSaving} canPersist={isLocal} />;
    }
  })();

  const showUpdateNotification = !!updateResult && updateResult.status === "available" && !updateDismissed;
  const progressText = updateInstalling && updateProgress
    ? `Downloading: ${formatBytes(updateProgress.downloaded)}${updateProgress.total ? ` / ${formatBytes(updateProgress.total)}` : ""}`
    : null;

  return (
    <div className="desktop-root app-shell">
      <SidebarNav currentPage={currentPage} onNavigate={setCurrentPage} isLocal={isLocal} />
      <div className="main-col">
        <div className="page-scroll">
          {showUpdateNotification && updateResult ? (
            <UpdateNotification
              result={updateResult}
              onUpdateNow={() => void handleUpdateNow()}
              onRemindLater={handleRemindLater}
              onDismiss={() => setUpdateDismissed(true)}
              installing={updateInstalling}
              progressText={progressText}
            />
          ) : null}
          {banner}
          {page}
        </div>
      </div>
    </div>
  );
}
