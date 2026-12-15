import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import { migrateLocalDoc } from "../lib/migrations";

export interface LocalDoc {
  schema_version: 1;
  trades: unknown[];
  settings: Record<string, unknown>;
  metadata: {
    created_at: number;
    updated_at: number;
  };
  [key: string]: unknown;
}

export type RecoverySource =
  | { kind: "primary" }
  | { kind: "backup"; path: string };

export interface RecoveryStatus {
  source: RecoverySource;
  promotion_failed: boolean;
  promotion_error: string | null;
}

export type RecoveryError =
  | { error: "aborted_write_detected"; temp: string }
  | { error: "no_recoverable_data"; preserved: string[] }
  | { error: "unsupported_version"; found: number }
  | { error: "invalid_shape"; path: string }
  | { error: "checksum_mismatch"; path: string }
  | { error: "size_mismatch"; path: string }
  | { error: "promotion_failed"; source: string; detail: string }
  | { error: "io"; detail: string; context: string };

export interface LoadLocalDataResult {
  doc: LocalDoc;
  recovery: RecoveryStatus;
}

const KNOWN_RECOVERY_ERRORS = new Set<RecoveryError["error"]>([
  "aborted_write_detected",
  "no_recoverable_data",
  "unsupported_version",
  "invalid_shape",
  "checksum_mismatch",
  "size_mismatch",
  "promotion_failed",
  "io",
]);

function isRecoveryError(value: unknown): value is RecoveryError {
  if (typeof value !== "object" || value === null || !("error" in value)) {
    return false;
  }
  const tag = (value as { error: unknown }).error;
  return typeof tag === "string" && KNOWN_RECOVERY_ERRORS.has(tag as RecoveryError["error"]);
}

function normalizeRecoveryError(err: unknown, context: string): RecoveryError {
  if (isRecoveryError(err)) {
    return err;
  }
  if (typeof err === "string") {
    try {
      const parsed: unknown = JSON.parse(err);
      if (isRecoveryError(parsed)) {
        return parsed;
      }
    } catch {
      // Fall through to typed IO error wrapper
    }
    return { error: "io", detail: err, context };
  }
  if (err instanceof Error) {
    try {
      const parsed: unknown = JSON.parse(err.message);
      if (isRecoveryError(parsed)) {
        return parsed;
      }
    } catch {
      // Fall through to typed IO error wrapper
    }
    return { error: "io", detail: err.message, context };
  }
  return { error: "io", detail: String(err), context };
}

export const useLocalData = () => {
  const [data, setData] = useState<LoadLocalDataResult | null>(null);
  const [error, setError] = useState<RecoveryError | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(() => isTauri());

  const loadLocalData = useCallback(async (): Promise<LoadLocalDataResult | null> => {
    if (!isTauri()) {
      setIsLoading(false);
      return null;
    }

    setIsLoading(true);
    setError(null);
    try {
      const [doc, recovery] = await invoke<[LocalDoc, RecoveryStatus]>("load_data");
      const migrated = migrateLocalDoc(doc) as LocalDoc;
      const result: LoadLocalDataResult = { doc: migrated, recovery };
      setData(result);
      return result;
    } catch (err) {
      const typedError = normalizeRecoveryError(err, "load_data");
      setError(typedError);
      throw typedError;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const saveLocalData = useCallback(async (doc: LocalDoc): Promise<void> => {
    if (!isTauri()) {
      return;
    }

    setError(null);
    try {
      await invoke<void>("save_data", { data: doc });
    } catch (err) {
      const typedError = normalizeRecoveryError(err, "save_data");
      setError(typedError);
      throw typedError;
    }
  }, []);

  useEffect(() => {
    if (!isTauri()) {
      return;
    }
    loadLocalData().catch(() => {
      // Error state is recorded in `error` for explicit UI handling.
    });
  }, [loadLocalData]);

  return {
    data,
    error,
    isLoading,
    loadLocalData,
    saveLocalData,
  };
};