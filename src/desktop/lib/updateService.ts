import { isTauri } from "@tauri-apps/api/core";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "available"
  | "downloading"
  | "installing"
  | "installed"
  | "error"
  | "not-configured";

export interface UpdateInfo {
  currentVersion: string;
  availableVersion?: string;
  notes?: string;
  date?: string;
}

export interface UpdateProgress {
  downloaded: number;
  total?: number;
}

export interface UpdateCheckResult {
  status: UpdateStatus;
  info: UpdateInfo;
  message?: string;
}

const LAST_CHECK_KEY = "yunix.lastUpdateCheckAt";
const POSTPONED_VERSION_KEY = "yunix.postponedUpdateVersion";
const POSTPONED_UNTIL_KEY = "yunix.postponedUpdateUntilMs";
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours for long-running sessions
const POSTPONE_MS = 24 * 60 * 60 * 1000; // remind later = 24h

export function getLastUpdateCheckAt(): number | null {
  try {
    const v = localStorage.getItem(LAST_CHECK_KEY);
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function setLastUpdateCheckAt(ms: number): void {
  try { localStorage.setItem(LAST_CHECK_KEY, String(ms)); } catch { /* ignore */ }
}

export function getPostponedVersion(): string | null {
  try { return localStorage.getItem(POSTPONED_VERSION_KEY); } catch { return null; }
}

export function getPostponedUntilMs(): number | null {
  try {
    const v = localStorage.getItem(POSTPONED_UNTIL_KEY);
    if (!v) return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  } catch { return null; }
}

export function postponeVersion(version: string): void {
  try {
    localStorage.setItem(POSTPONED_VERSION_KEY, version);
    localStorage.setItem(POSTPONED_UNTIL_KEY, String(Date.now() + POSTPONE_MS));
  } catch { /* ignore */ }
}

export function clearPostponedVersion(): void {
  try {
    localStorage.removeItem(POSTPONED_VERSION_KEY);
    localStorage.removeItem(POSTPONED_UNTIL_KEY);
  } catch { /* ignore */ }
}

export function isVersionPostponed(version: string): boolean {
  const postponed = getPostponedVersion();
  const until = getPostponedUntilMs();
  if (!postponed || postponed !== version) return false;
  if (until == null) return true;
  return Date.now() < until;
}

export function shouldAutoCheck(now = Date.now()): boolean {
  const last = getLastUpdateCheckAt();
  if (last == null) return true;
  return now - last >= CHECK_INTERVAL_MS;
}

export async function getCurrentVersion(): Promise<string> {
  if (!isTauri()) return "0.1.0-dev";
  try {
    const { getVersion } = await import("@tauri-apps/api/app");
    return await getVersion();
  } catch {
    return "unknown";
  }
}

function isLikelyUnconfiguredError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes("pubkey") ||
    m.includes("public key") ||
    m.includes("endpoint") ||
    m.includes("no endpoint") ||
    m.includes("replace_with") ||
    m.includes("not configured")
  );
}

function isMissingReleaseManifestError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes("release json") ||
    m.includes("valid release") ||
    m.includes("latest.json") ||
    m.includes("404") ||
    m.includes("not found") ||
    (m.includes("fetch") && m.includes("release"))
  );
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  const currentVersion = await getCurrentVersion();
  if (!isTauri()) {
    return { status: "not-configured", info: { currentVersion }, message: "Update checks are available in the installed Yunix desktop app only." };
  }

  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    setLastUpdateCheckAt(Date.now());
    if (!update) {
      clearPostponedVersion();
      return { status: "up-to-date", info: { currentVersion } };
    }
    return {
      status: "available",
      info: {
        currentVersion,
        availableVersion: update.version,
        notes: update.body ?? undefined,
        date: update.date ?? undefined,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Record attempt time to avoid startup loops, but keep the error visible.
    setLastUpdateCheckAt(Date.now());
    if (isLikelyUnconfiguredError(message)) {
      return {
        status: "not-configured",
        info: { currentVersion },
        message: "Updater is not fully configured yet. Set the updater public key and release endpoint, then publish a signed release.",
      };
    }
    if (isMissingReleaseManifestError(message)) {
      return {
        status: "not-configured",
        info: { currentVersion },
        message: "No published update manifest was found. Publish a GitHub Release with a valid signed latest.json (and matching updater public key) before update checks can work. " + `(${message})`,
      };
    }
    return { status: "error", info: { currentVersion }, message: `Update check failed: ${message}` };
  }
}

export async function downloadAndInstallUpdate(
  onProgress?: (p: UpdateProgress) => void,
): Promise<{ status: "installed" | "error" | "not-configured"; message?: string }> {
  if (!isTauri()) return { status: "not-configured", message: "Updates can only be installed in the desktop app." };
  try {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check();
    if (!update) return { status: "error", message: "No update is currently available." };

    let downloaded = 0;
    let total: number | undefined;
    await update.downloadAndInstall((event) => {
      if (event.event === "Started") {
        total = event.data.contentLength ?? undefined;
        onProgress?.({ downloaded: 0, total });
      } else if (event.event === "Progress") {
        downloaded += event.data.chunkLength;
        onProgress?.({ downloaded, total });
      } else if (event.event === "Finished") {
        onProgress?.({ downloaded, total });
      }
    });

    // Rely on NSIS installMode passive/restart behavior; also attempt relaunch as fallback.
    try {
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch {
      // If relaunch fails, the installer may still complete; user can reopen manually.
    }
    return { status: "installed" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (isLikelyUnconfiguredError(message)) {
      return { status: "not-configured", message: "Updater is not fully configured yet (missing/invalid public key or endpoint)." };
    }
    return { status: "error", message };
  }
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "-";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
