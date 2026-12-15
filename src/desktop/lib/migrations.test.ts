import { describe, expect, it } from "vitest";
import { migrateLocalDoc } from "./migrations";

describe("migrateLocalDoc", () => {
  it("normalizes v1 doc and keeps trades/settings/metadata", () => {
    const doc = migrateLocalDoc({
      schema_version: 1,
      trades: [{ id: "1", symbol: "EURUSD", direction: "long", pnl: 10, date: "2026-01-01" }],
      settings: { foo: "bar" },
      metadata: { created_at: 1, updated_at: 2 },
    });
    expect(doc.schema_version).toBe(1);
    expect(Array.isArray(doc.trades)).toBe(true);
    expect((doc.settings as Record<string, unknown>).foo).toBe("bar");
    expect(doc.metadata.created_at).toBe(1);
  });

  it("best-effort normalizes unknown version to v1 shape", () => {
    const doc = migrateLocalDoc({ trades: [], settings: {} });
    expect(doc.schema_version).toBe(1);
    expect(Array.isArray(doc.trades)).toBe(true);
    expect(typeof doc.metadata.created_at).toBe("number");
  });
});
