// TEMPORARY developer-only diagnostics screen for the local storage
// frontend-to-Rust integration. Lazily loaded and dev-only: it is absent
// from production builds (route and chunk). Delete when no longer needed.
import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  LocalEnvelope,
  localLoad,
  localSave,
  localSaveDevUnvalidated,
  listBackups,
  restoreBackup,
} from "@/lib/localApi";

export default function StorageDiagnostics() {
  const [key, setKey] = useState("diag");
  const [version, setVersion] = useState(1);
  const [payload, setPayload] = useState('{ "note": "hello", "n": 1 }');
  const [loaded, setLoaded] = useState<string | null>(null);
  const [backups, setBackups] = useState<string[]>([]);
  const [selectedBackup, setSelectedBackup] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const desktop = isTauri();

  const note = (msg: string) => setLog((l) => [...l.slice(-14), msg]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    try {
      const r = await fn();
      note(`${label} — OK${r === undefined ? "" : " " + JSON.stringify(r)}`);
    } catch (e) {
      note(`${label} — ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const save = () =>
    run(`save("${key}", ${version})`, () =>
      localSave(key, version, JSON.parse(payload) as Record<string, unknown>),
    );

  const load = () =>
    run(`load("${key}", ${version})`, async () => {
      const env: LocalEnvelope = await localLoad(key, version);
      setLoaded(JSON.stringify(env, null, 2));
    });

  const list = () =>
    run("list_backups()", async () => {
      const files = await listBackups();
      setBackups(files);
      return files;
    });

  const restore = () => run(`restore_backup("${selectedBackup}")`, () => restoreBackup(selectedBackup));

  const invalid = (label: string, fn: () => Promise<unknown>) => {
    note(`invalid payload test: ${label}`);
    return run(label, fn);
  };

  const selfTest = async () => {
    const k = `selftest_${Date.now()}`;
    setKey(k);
    const steps: [string, () => Promise<unknown>][] = [
      ["save first", () => localSave(k, 1, { v: 1 })],
      ["save overwrite", async () => {
        await new Promise((r) => setTimeout(r, 15));
        return localSave(k, 1, { v: 2 });
      }],
      ["list backups (expect 1)", async () => {
        const files = await listBackups();
        setBackups(files.filter((f) => f.startsWith(`${k}_v1.`)));
        return files;
      }],
      ["restore latest", async () => {
        const files = await listBackups();
        const mine = files.filter((f) => f.startsWith(`${k}_v1.`)).pop();
        if (!mine) throw new Error("no backup found for self-test key");
        await restoreBackup(mine);
      }],
      ["load after restore (expect v:1)", async () => {
        const env = await localLoad(k, 1);
        setLoaded(JSON.stringify(env, null, 2));
        return env;
      }],
      ["invalid: scalar rejected", () => localSaveDevUnvalidated(k, 1, 42)],
    ];
    for (const [label, fn] of steps) {
      await run(label, fn);
    }
  };

  useEffect(() => {
    // Evidence capture: when Tauri dev runs this screen, the console output
    // below lands in the terminal for the integration report.
    if (isTauri()) console.log("[StorageDiag] desktop runtime confirmed");
  }, []);

  const input: React.CSSProperties = { fontFamily: "monospace" };

  return (
    <div style={{ padding: 24, fontFamily: "sans-serif", maxWidth: 720, margin: "0 auto" }}>
      <h2>Storage Diagnostics (dev only)</h2>
      <p style={{ padding: 8, background: desktop ? "#0f3d2e" : "#3d2e0f", borderRadius: 6 }}>
        {desktop
          ? "Desktop (Tauri) runtime — commands reach the Rust backend."
          : "Browser runtime — no Tauri available; actions fail gracefully with LocalStorageUnavailableError."}
      </p>
      <button
        style={{ padding: "6px 12px", marginBottom: 16 }}
        onClick={() => {
          setLog([]);
          setLoaded(null);
          setBackups([]);
          selfTest();
        }}
      >
        Run Self Test
      </button>

      <section style={{ marginBottom: 16 }}>
        <h3>Save / Load</h3>
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          <input style={input} value={key} onChange={(e) => setKey(e.target.value)} aria-label="key" />
          <input
            style={input}
            type="number"
            value={version}
            onChange={(e) => setVersion(Number(e.target.value))}
            aria-label="version"
          />
        </div>
        <textarea
          style={{ ...input, width: "100%", height: 80 }}
          value={payload}
          onChange={(e) => setPayload(e.target.value)}
          aria-label="payload JSON"
        />
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button onClick={save}>Save</button>
          <button onClick={load}>Load</button>
        </div>
        {loaded && (
          <>
            <h4>Loaded envelope</h4>
            <pre style={{ ...input, background: "#111", color: "#0f0", padding: 8 }}>{loaded}</pre>
          </>
        )}
      </section>

      <section style={{ marginBottom: 16 }}>
        <h3>Invalid payload tests (Rust validation)</h3>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={() => invalid("save scalar 42", () => localSaveDevUnvalidated(key, version, 42))}>
            scalar 42
          </button>
          <button onClick={() => invalid("save string", () => localSaveDevUnvalidated(key, version, "hello"))}>
            string
          </button>
          <button onClick={() => invalid("empty key", () => localSave("", version, {}))}>empty key</button>
          <button onClick={() => invalid("version 0", () => localSave(key, 0, {}))}>version 0</button>
        </div>
      </section>

      <section style={{ marginBottom: 16 }}>
        <h3>Backups</h3>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button onClick={list}>List</button>
          <select
            style={input}
            value={selectedBackup}
            onChange={(e) => setSelectedBackup(e.target.value)}
            aria-label="backup file"
          >
            <option value="">— select —</option>
            {backups.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <button onClick={restore} disabled={!selectedBackup}>
            Restore
          </button>
        </div>
      </section>

      <section>
        <h3>Log</h3>
        <pre style={{ ...input, background: "#111", color: "#eee", padding: 8, minHeight: 60 }}>
          {log.join("\n") || "(no events yet)"}
        </pre>
      </section>
    </div>
  );
}
