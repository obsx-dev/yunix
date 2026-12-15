import type { Trade } from "./tradeTypes";
import { normalizeTrades } from "./tradeTypes";

export const CURRENT_SCHEMA_VERSION = 1 as const;

export interface LocalDocV1 {
  schema_version: 1;
  trades: unknown[];
  settings: Record<string, unknown>;
  metadata: {
    created_at: number;
    updated_at: number;
  };
  [key: string]: unknown;
}

export type LocalDoc = LocalDocV1;

function nowMs(): number {
  return Date.now();
}

function asObject(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
}

function normalizeMetadata(v: unknown): { created_at: number; updated_at: number } {
  const o = asObject(v);
  const created = typeof o?.created_at === "number" && Number.isFinite(o.created_at) ? o.created_at : nowMs();
  const updated = typeof o?.updated_at === "number" && Number.isFinite(o.updated_at) ? o.updated_at : created;
  return { created_at: created, updated_at: updated };
}

function migrateToV1(input: unknown): LocalDocV1 {
  const o = asObject(input) ?? {};
  const trades = normalizeTrades(o.trades);
  const settings = asObject(o.settings) ?? {};
  return {
    ...o,
    schema_version: 1,
    trades: trades as unknown as Trade[],
    settings,
    metadata: normalizeMetadata(o.metadata),
  };
}

/**
 * Migration scaffold. Currently supports schema v1 only.
 * Future versions: add migrateV1ToV2, etc., then chain here.
 */
export function migrateLocalDoc(input: unknown): LocalDoc {
  const o = asObject(input);
  const version = o?.schema_version;
  // Unknown/missing version: attempt best-effort v1 normalization.
  if (version !== 1) {
    return migrateToV1(input);
  }
  return migrateToV1(input);
}

export function normalizeLocalDocTrades(doc: LocalDoc): { doc: LocalDoc; trades: Trade[] } {
  const trades = normalizeTrades(doc.trades);
  return { doc: { ...doc, trades: trades as unknown as Trade[] }, trades };
}
