// Typed wrapper for the Rust local storage commands (src-tauri/src/storage.rs).
// Browser-safe: every call throws a descriptive error outside a Tauri runtime,
// so the web app never depends on Tauri.
import { invoke, isTauri } from "@tauri-apps/api/core";

export class LocalStorageUnavailableError extends Error {
  constructor() {
    super("Local storage is only available in the desktop app");
    this.name = "LocalStorageUnavailableError";
  }
}

function guard() {
  if (!isTauri()) throw new LocalStorageUnavailableError();
}

/** Payload shape accepted by the Rust side: JSON object or array. */
export type LocalData = Record<string, unknown> | unknown[];

/** Envelope exactly as serialized by Rust: `#[serde(rename_all = "camelCase")]`. */
export interface LocalEnvelope {
  version: number;
  updatedAt: number;
  data: unknown;
}

export function localSave(key: string, version: number, data: LocalData): Promise<void> {
  guard();
  return invoke("local_save", { key, version, data });
}

export function localLoad(key: string, version: number): Promise<LocalEnvelope> {
  guard();
  return invoke("local_load", { key, version });
}

export function listBackups(): Promise<string[]> {
  guard();
  return invoke("list_backups");
}

export function restoreBackup(file: string): Promise<void> {
  guard();
  return invoke("restore_backup", { file });
}

// Developer-only escape hatch: submit payloads that violate the Rust
// validation rules (scalars, empty key, version 0) to test error handling.
// The production API above stays strongly typed; this is not for app code.
export function localSaveDevUnvalidated(
  key: string,
  version: number,
  raw: unknown,
): Promise<void> {
  guard();
  return invoke("local_save", { key, version, data: raw });
}
