# Milestone 1 — Local-First Data Layer (Review Input, Revision 4)

Status: plan only. No implementation authorized. This document is the complete review input.
Revision 2 addressed all three findings from the Codex adversarial review of Revision 1: (1) integrity envelope with checksum/size validation, (2) collision-resistant UUID backup naming, (3) explicit validation before trusting the primary.
Revision 3 incorporated the decisions taken on the Codex adversarial review of Revision 2: (a) keep the no-auto-promotion rule for a valid `data.tmp` — intentional policy, §8 rule 5 + §12.2; (b) soften the dependency wording and add a `Cargo.lock`-diff acceptance gate — §2, §13; (c) document that round-2 findings #3/#4 were already addressed by the Revision 2 text — §12.3–12.4.
Revision 4 is a **documentation-only clarification pass** over Revision 3 (no architectural or recovery-policy change): (1) first-write empty-document initialization is permitted only when no primary, backup, or temp candidate exists, and never over an existing corrupt/unsupported/recoverable file — §8 rule 1, §6 note, tests #8/#19; (2) exact crash-safe backup-promotion procedure with the source backup intact until the new primary is validated, and recovery on promotion failure — §8 rule 3 + §8.1, test #20; (3) exact canonical SHA-256 byte sequence (payload-only, envelope fields excluded, UTF-8, BTreeMap-ordered) and how `payload_size` is measured — §3, test #21; (4) `ReplaceFileW` fault injection expanded to multiple failure states, each preserving the old primary + temp + backup on any uncertain outcome and never taking a delete-then-rename fallback — §6 step 4, §7, tests #14–16. Test count updated 16 → 21. Final clarification requested after Revision 4 (policy unchanged, accepted in principle): a failed backup promotion is **never presented as an ordinary successful load** — `load_data` reports recovery source and promotion failure explicitly, with the underlying filesystem error where available, via `RecoveryStatus` — §8.1 step 5, §9, test #20; a validated backup's payload is loaded even when promotion fails; `NoRecoverableData` is never returned when a valid backup is available.

## 1. Objective

Local-first persistence for the YUNIX desktop shell: a single JSON document (trades, settings, metadata) stored under Tauri `app.path().app_data_dir()`, wrapped in a checksummed integrity envelope, with crash-safe replacement on Windows (`ReplaceFileW` FFI), UUID-named timestamped backups, and deterministic recovery. No cloud sync, no UI, no Git operations, no PID 25812 termination.

## 2. File scope

| File | Change |
|---|---|
| `src-tauri/src/storage.rs` | Rewrite: single-store `LocalStorage` with `load_data`/`save_data`, FFI, envelope codec, backup + recovery |
| `src-tauri/src/lib.rs` | Handler list becomes exactly `[storage::load_data, storage::save_data]`; `setup` + `app.path().app_data_dir()?` + `create_dir_all(&base)` untouched |
| `src/desktop/hooks/useLocalData.ts` | New React wrapper around `invoke` with `isTauri()` guard; no web files touched |
| ⚠ `src-tauri/Cargo.toml` + `Cargo.lock` | **Requires your approval**: add `sha2 = "0.10"` and `uuid = { version = "1", features = ["v4"] }` (checksum + backup-name generation). **Verified at planning time (read-only inspection of `src-tauri/Cargo.lock`):** `sha2 0.10.9` and `uuid 1.29.3` are *present in the lock graph as transitive dependencies*, and the uuid 1.29.3 entry already lists `getrandom` — so resolution is *expected* to reuse existing versions. **Unverified, and not claimed:** the lock graph may still change when these become direct dependencies (feature unification, semver re-resolution). **No `cargo` command is run, and no dependency is installed, in this planning stage.** **Acceptance gate:** after the two lines are added to `Cargo.toml` at implementation time, inspect the resulting `Cargo.lock` diff against the current lock file *before accepting the implementation*; any new crate entries beyond expected bookkeeping must be reported and re-approved. The only alternative is a vendored ~150-line SHA-256 + UUIDv4 implementation in `storage.rs`, rejected as unreviewed crypto code on a data-integrity path. |

Commands: exactly `load_data` and `save_data`. Deferred to later milestones: `reset_data`, `list_backups`, `restore_backup`.
Untouched: web app, Supabase, `tauri.conf.json`, and all other source files.

## 3. Integrity envelope (Codex finding 1)

Every persisted file (primary, backup, temp) is an **envelope**, not the bare document:

```json
{
  "checksum": "<lowercase hex SHA-256 of canonical payload bytes>",
  "payload": {
    "schema_version": 1,
    "trades": [],
    "settings": {},
    "metadata": { "created_at": 0, "updated_at": 0 }
  },
  "payload_size": 0,
  "schema_version": 1
}
```

**Exact canonical byte sequence (no ambiguity):**

1. **What is hashed — the payload only, never the envelope.** Let `P` be the `payload` value (the schema-v1 document: `schema_version`, `trades`, `settings`, `metadata`). The canonical byte sequence is `B := serde_json::to_vec(P)`. The envelope's own fields — `checksum`, `payload_size`, and the top-level `schema_version` — are **excluded from `B`**. Only the payload's JSON bytes are hashed, so the `checksum` field can never be part of its own input.
2. **Byte-determinism.** `P` is a `serde_json::Value`. Object keys are held in a `BTreeMap` (ordered by key byte order) → key order in `B` is sorted and stable; array order is preserved; all schema fields are integers or nested objects/arrays (no floating-point), so serialization is byte-deterministic for a given value. Re-serialization of the parsed payload reproduces the identical `B`.
3. **Encoding and `payload_size`.** `serde_json::to_vec` emits **UTF-8** JSON bytes. `payload_size := B.len()` is the **UTF-8 byte length** of the serialized payload — not a character count, not the envelope size.
4. **`checksum`.** `checksum :=` the lowercase hex encoding of `sha2::Sha256::digest(B)` (the `sha2` crate).
5. **Write path.** Build the whole envelope as `serde_json::json!({ "schema_version": 1, "payload_size": B.len(), "checksum": hex, "payload": P })` and write `serde_json::to_vec(envelope)`. `P` is embedded as a `Value`, so the on-disk `payload` field's bytes equal `B` exactly, and `payload_size`/`checksum` were computed from `B`.
6. **Verify path (run on every candidate read — primary, backup, or temp).** Parse the file → take `envelope.payload` as a `Value` → recompute `B' = serde_json::to_vec(envelope.payload)` → check `B'.len() == envelope.payload_size` (else `SizeMismatch`) → check `lowercase hex(sha256(B')) == envelope.checksum` (else `ChecksumMismatch`).
   - A truncated/partial file fails JSON parsing → `InvalidShape`.
   - A bit-flip inside the payload (valid JSON, wrong content) fails the checksum → `ChecksumMismatch`.
   - A tampered or inconsistent `payload_size` (e.g., wrong UTF-8 byte length) fails the size check → `SizeMismatch`.
   - Because the hash is over the payload only, tampering any envelope field other than the payload (e.g., the `checksum` string itself) is caught by the checksum, and tampering `payload_size` is caught by the size check; `B' == B` byte-for-byte is then guaranteed by SHA-256, so the two checks are not redundant.

**Acceptance pipeline (before any file is trusted — primary, backup, or temp; Codex finding 3):**
1. JSON-parse the whole file → `InvalidShape` on failure.
2. Envelope fields present: `schema_version` integer, `payload_size` u64, `checksum` 64-char hex string, `payload` value.
3. `schema_version == 1`. If `schema_version > 1` (unsupported future version): reject with `UnsupportedVersion{found}` and **stop the entire cascade immediately** — no backup promotion, no writes; source file bytes remain byte-identical. A v1 backup is never used to overwrite or shadow a v2 file (that would be silent data loss).
4. Size check, then checksum check (per §3.5).
5. Payload schema validation: `schema_version == 1`, `trades` array, `settings` object, `metadata` object with integer `created_at`/`updated_at`; unknown extra fields tolerated.

No historical schema exists → no migration functions, no synthetic migration tests.

## 4. Storage layout (all under the existing `base` dir)

- Primary: `data.json`
- Temp: `data.tmp` — same directory as primary → same NTFS volume; same-volume rename semantics apply.
- Backups: `backup-{unix_ms:016}-{uuid-v4}.json` (Codex finding 2), e.g. `backup-00000001795882362429-3f2a...c1.json`.
  - **Uniqueness comes from the UUID (122 random bits), never from the timestamp. There is no counter — in-process or persistent — so nothing can reset across restarts.** Two saves at the same millisecond in different processes produce distinct names.
  - **The 16-digit zero-padded unix-ms prefix is ordering-only.** Lexicographic filename sort == chronological order. Newest-first discovery = descending filename sort (ms, then UUID string as deterministic same-ms tie-break; same-ms ties are equal-instant, the tie-break is arbitrary but stable). Discovery does not need to read file contents, so ordering survives even corrupt envelopes.
  - The generator never overwrites: `name = backup-{ms:016}-{uuid4}.json; while name exists in dir: redraw uuid`. (Exists-check is a safety net; a 122-bit collision is not the mechanism.)
  - Discovery regex: `^backup-[0-9]{16}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.json$`.

## 5. Windows FFI (kernel32, auto-linked by std)

```rust
#[cfg(windows)]
mod win {
    extern "system" {
        fn ReplaceFileW(
            lp_replaced_file_name:  *const u16, // existing primary
            lp_replacement_file_name: *const u16, // temp
            lp_backup_file_name:    *const u16,  // NULL — we create our own validated backup
            dw_replace_flags:       u32,        // 0
            lp_exclude:             *const u16, // NULL
            lp_reserved:            *const u16, // NULL (reserved)
        ) -> i32; // nonzero = success
    }
}
```

- UTF-16 paths: `OsStr::new(&p).encode_wide().chain(std::iter::once(0)).collect::<Vec<u16>>()`; each Vec lives through its call.
- On failure, capture immediately: `io::Error::last_os_error()` and carry it in the returned error.
- With `lpBackupFileName = NULL` no OS backup is created; the expected (not guaranteed) failure state is "old primary intact + temp still present". The protocol below never assumes either state — it inspects.

## 6. `save_data` procedure

**Overwrite (primary exists):**
1. Build payload (`metadata.updated_at` = now ms) → envelope per §3.4 → write to `data.tmp` → flush (`sync_all()`).
2. Read `data.tmp` back; run the full §3 acceptance pipeline (JSON, fields, version, size, checksum, payload schema) → abort on any failure (primary untouched; error names the failure and path).
3. Create backup of the existing primary: copy `data.json` bytes verbatim to `backup-{ms:016}-{uuid}.json` (§4); flush (`sync_all()`); read back; run the acceptance pipeline. **Backup failure aborts the save; primary untouched.** A byte copy of a previously-verified primary re-verifies with the same checksum — no recomputation needed.
4. Call `ReplaceFileW(primary, temp, NULL, 0, null, null)` — six parameters exactly as declared in §5. On any failure (access-denied, sharing violation, or an outcome whose file state is uncertain), do **not** fall back to delete-then-rename; the outcome is handled by §7 — inspect the actual on-disk state of the old primary, the temp, and the just-created backup, preserve whichever are valid, and never delete the only valid copy. (Fault-injected in tests #14–16.)
5. **Verify the resulting primary: read back + full acceptance pipeline. The new primary must pass validation before any pruning. `ReplaceFileW` success is a filesystem property, not a logical-integrity guarantee — the primary is trusted only after step 5 passes.**
6. Prune: discovery (§4) → sort newest-first → drop all but the 10 newest **validated** backups. Never prune the newest; never prune the only valid backup; **never prune when the primary is invalid or unverified** (i.e., pruning only ever runs in this step, after step 5). Unparseable/unchecksummed backup files are never auto-deleted — they are preserved and only manageable later (`list_backups` in a future milestone).

**First write (no primary):**
Note: "first write" writes the **caller's document** into `data.json` via `fs::rename`. It is *not* the empty-document initialization. An **empty document is created only by the `load_data` fresh path, and only when no primary, backup, or `data.tmp` candidate exists (§8 rule 1)** — it is never written over an existing corrupt, unsupported, or recoverable file.
1–2. As above (temp write + flush + full verification).
3. No backup step (nothing to back up). `ReplaceFileW` is NOT called when the destination does not exist.
4. `fs::rename(temp, primary)` — same directory → same volume; destination absent, so no replace semantics; NTFS rename is atomic.
5. Read back and run the acceptance pipeline on the new primary.

**First-write durability limitation (documented, not guaranteed):** `sync_all()` on temp precedes the rename; Windows has no `syncfs(dir)`, so durability of the rename metadata itself relies on the NTFS journal. On rename or post-rename verification failure: preserve the valid temp or primary, never overwrite another valid copy, no file deletion after an uncertain failure.

## 7. Failure handling — no auto-fallback

On `ReplaceFileW` / rename / verify failure:
- Never fall back to delete-then-rename.
- Inspect actual on-disk states of primary, temp, and every discovered backup (MS documents failure states where files may have been moved or renamed; do not assume success or failure without inspection).
- Run the §3 acceptance pipeline on **every candidate** (primary, temp, each backup).
- Promote only a validated file; never delete or overwrite the only remaining valid copy.
- When ambiguous: preserve all files and return an error describing the observed states.
- No absolute-atomicity claim. The guarantee: a committed valid copy exists, or an explicit error with every candidate preserved.

## 8. `load_data` — recovery protocol and authority

Committed vs uncommitted:
- Committed: `data.json` (primary); successfully created, validated backups.
- Uncommitted: `data.tmp` — passing the acceptance pipeline alone does NOT prove a completed save. A temp is **never** auto-promoted (intentional policy; rule 5 below, §12.2).

**Explicit rule (Codex finding 3): no candidate — including the primary — is trusted before passing the full §3 acceptance pipeline (parse → version → size → checksum → payload schema), regardless of how it was placed on disk (ReplaceFileW, rename, or promotion).**

Deterministic priority:
1. **Nothing exists — no `data.json`, no discovered backup, and no `data.tmp`** → and *only then* create and return the empty envelope document (§6 first-write). **If any candidate exists — a corrupt, unsupported (v2), or valid primary/backup/temp — this initialization never runs: no existing file is ever overwritten by an empty document, and the matching rule below (3, 4, 5, or 6) governs instead.**
2. Primary passes pipeline → return its payload. (A stale temp from an aborted save is preserved, not deleted; no error.)
3. Primary missing or fails pipeline → walk discovered backups newest-first (§4); first backup passing the pipeline is promoted by the crash-safe procedure in §8.1 (byte-copy to `data.json`, flush, read back, re-run pipeline); return payload. **The source backup file is left in place and is not modified or deleted during promotion.**
4. **`schema_version > 1` in the primary (or in any candidate encountered) → `UnsupportedVersion` immediately; no cascade, no writes; all bytes identical (short-circuit rule §3).**
5. No valid primary, no valid backup, temp exists and passes pipeline → `AbortedWriteDetected { temp }`: temp preserved on disk for manual recovery, **never auto-promoted**. **Intentional policy decision (Codex round 2, finding #1 — its "promote a validated temp" recommendation was explicitly rejected):** a temp passing the §3 pipeline proves *structural* integrity (envelope, checksum, size, schema), not that the save transaction *completed* — a `ReplaceFileW` failure can leave a valid temp alongside a stale or corrupt primary. Auto-promotion would silently resurrect an uncommitted snapshot and shadow the newest committed backup; manual recovery from the preserved file is the safe path.
6. No valid primary, no valid backup, and temp missing or failing pipeline → `NoRecoverableData { preserved }` listing every existing candidate file; **never return an empty document as success; every existing file is preserved on disk.**

### 8.1 Backup promotion procedure (crash-safe)

Promoting a validated backup `B` to re-establish the primary `data.json`:

1. **Source is read-only.** `B` is opened read-only and is never written, renamed, or moved during promotion. Its intact state is what makes the operation retryable.
2. **Copy + flush.** Copy `B`'s bytes to `data.json`; `sync_all()` so the new primary's content is durable.
3. **Read back + full pipeline.** Reopen `data.json` and run the full §3 acceptance pipeline (parse → version → size → checksum → payload schema). The new primary is trusted *only* after this passes.
4. **Promotion succeeded.** Return the payload with `RecoveryStatus { source: Backup { path: B }, promotion_failed: false, promotion_error: None }`. `B` stays on disk, intact, as a redundant committed copy; backup retention/pruning happens only in the save path (§6 step 6), never here.
5. **Promotion failed** — the copy hit an I/O error, or step 3's read-back/validate failed (partial or torn `data.json`, crash between write and validation). The failure is **never reported as an ordinary successful load** and **never silently absorbed**:
   - `B` is still intact on disk (read-only source, step 1), so **no data is lost** — `B` remains the durable committed copy; the partial/absent/corrupt `data.json` is not trusted.
   - `load_data` returns the payload (already fully validated during the backup walk) **and** `RecoveryStatus { source: Backup { path: B }, promotion_failed: true, promotion_error: <the underlying filesystem error string, where available> }`. Callers can therefore tell that the data came from a backup *and* that the promotion to `data.json` failed — it is not dressed up as a clean load.
   - A subsequent `load_data` retries the promotion (re-copy + re-validate). If `data.json` is still absent, `save_data` does **not** take the first-write path while a valid backup exists: it first retries the backup promotion (§8.1) and proceeds with its write only after a valid primary is established. If recovery cannot establish a valid primary, `save_data` aborts and returns `PromotionFailed { source: B, detail: <filesystem error text, where available> }` — **never `NoRecoverableData` while a valid candidate exists** — preserving every candidate on disk; it **never overwrites the only valid backup**. The first-write path (§6) runs only when no primary, backup, or `data.tmp` candidate exists at all (§8 rule 1).
   - **`NoRecoverableData` is NOT returned** — it is reserved for the case where *no* candidate is valid (rule 6). A valid, intact backup is a successful load (`Ok`) carrying an explicit recovery status, not an error.

## 9. Error types

```rust
pub enum RecoveryError {
    AbortedWriteDetected { temp: PathBuf },
    NoRecoverableData { preserved: Vec<PathBuf> },  // reserved: NO valid candidate exists (rule 6)
    UnsupportedVersion { found: i64 },
    InvalidShape { path: PathBuf },        // JSON parse failure / missing envelope fields
    ChecksumMismatch { path: PathBuf },
    SizeMismatch { path: PathBuf },
    PromotionFailed { source: PathBuf, detail: String }, // §8.1 step 5: copy/validate to data.json failed;
                                                          // the valid backup `source` and all other candidates preserved
    Io { source: io::Error, context: String },
}

pub struct RecoveryStatus {
    pub source: RecoverySource,             // what the payload actually came from
    pub promotion_failed: bool,            // true when a backup had to be copied to data.json and that copy/validate failed
    pub promotion_error: Option<String>,   // underlying filesystem error string, where available (None on success or when unavailable)
}

pub enum RecoverySource {
    Primary,                                // data.json passed the pipeline (or fresh first-write)
    Backup { path: String },                // a discovered backup was promoted (§8.1); absolute path string of the source backup
}
```

`load_data` → `Result<(Value, RecoveryStatus), RecoveryError>` — the payload `Value` plus a `RecoveryStatus` that makes the recovery path explicit (an `Ok` whose payload came from a backup carries `source: Backup` and, when promotion itself failed, `promotion_failed: true` + `promotion_error` — it is never presented as an ordinary load; the envelope stays internal to Rust, React never sees it). `save_data` → `Result<(), RecoveryError>`.

**Serialization contract (exact wire forms).** Both types derive `serde::Serialize` with internal tags; paths serialize as absolute OS-native path strings.

```rust
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RecoverySource {
    Primary,                                  // wire: {"kind":"primary"}
    Backup { path: String },                  // wire: {"kind":"backup","path":"C:\\…\\backup-{ms}-{uuid}.json"}
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
pub struct RecoveryStatus {
    pub source: RecoverySource,               // wire: nested as above under "source"
    pub promotion_failed: bool,               // wire: "promotion_failed"
    pub promotion_error: Option<String>,      // wire: "promotion_error" (null on success/unavailable)
}
```

`RecoveryError` crosses the Tauri boundary the same way (derive `Serialize`, internally tagged):

| variant | wire JSON |
|---|---|
| `AbortedWriteDetected { temp }` | `{"error":"aborted_write_detected","temp":"<abs path>"}` |
| `NoRecoverableData { preserved }` | `{"error":"no_recoverable_data","preserved":["<abs paths>"]}` |
| `UnsupportedVersion { found }` | `{"error":"unsupported_version","found":<i64>}` |
| `InvalidShape { path }` | `{"error":"invalid_shape","path":"<abs path>"}` |
| `ChecksumMismatch { path }` | `{"error":"checksum_mismatch","path":"<abs path>"}` |
| `SizeMismatch { path }` | `{"error":"size_mismatch","path":"<abs path>"}` |
| `PromotionFailed { source, detail }` | `{"error":"promotion_failed","source":"<abs backup path>","detail":"<fs error text>"}` |
| `Io { source, context }` | `{"error":"io","detail":"<io::Error Display text>","context":"<context>"}` |

`io::Error` is not `Serialize`, so the `Io` wire form carries its `Display` text (implementation detail, no behavior change). The primary vs. backup source is unambiguous by construction: `{"kind":"primary"}` never carries a path; `{"kind":"backup"}` always carries the absolute source-backup path.

## 10. React wrapper — `src/desktop/hooks/useLocalData.ts`

- `import { invoke } from "@tauri-apps/api/core"` + the existing `isTauri()` detection (as used by `DesktopShell.tsx`).
- `loadLocalData(): Promise<{ doc: LocalDoc; recovery: RecoveryStatus } | null>` — `null` **only** outside Tauri (no invoke); `LocalDoc` = the schema-v1 payload type; `RecoveryStatus` is the §9 wire type — `source` = `{ kind: "primary" } | { kind: "backup"; path: string }`, `promotion_failed: boolean`, `promotion_error: string | null` — and is **preserved in the returned result, never discarded by the hook**.
- `saveLocalData(doc: LocalDoc): Promise<void>` — no-op outside Tauri; rejects with the typed `RecoveryError` mirror on failure.
- **Error contract (typed TS mirror of the §9 wire forms):**
  ```ts
  type RecoverySource = { kind: "primary" } | { kind: "backup"; path: string };
  interface RecoveryStatus {
    source: RecoverySource;
    promotion_failed: boolean;
    promotion_error: string | null;
  }
  type RecoveryError =
    | { error: "aborted_write_detected"; temp: string }
    | { error: "no_recoverable_data"; preserved: string[] }
    | { error: "unsupported_version"; found: number }
    | { error: "invalid_shape"; path: string }
    | { error: "checksum_mismatch"; path: string }
    | { error: "size_mismatch"; path: string }
    | { error: "promotion_failed"; source: string; detail: string }
    | { error: "io"; detail: string; context: string };
  ```
- **Three outcomes are distinct and never conflated:** `null` = outside Tauri (no invoke); a **rejected** Promise = `RecoveryError` (the discriminated union above); a resolved value = success. `UnsupportedVersion`, `PromotionFailed`, and every other variant must surface to the caller as a rejection — **no error is silently converted into an empty journal, `null`, or a fresh document**.
- Typed results; no web files, routes, or components touched.

## 11. Tests (22; existing scratch-dir `#[cfg(test)]` pattern)

| # | Setup | Act | Expected |
|---|---|---|---|
| 1 | Empty dir | `load_data` | Fresh first-write: valid empty envelope doc created; subsequent `save_data` works |
| 2 | Fresh doc saved | `load_data` | Payload roundtrip field-equal; envelope checksum/size consistent |
| 3 | Seeded valid primary | `save_data` | New primary validated; exactly one new `backup-{ms}-{uuid}.json`, byte-identical to the old primary, re-validated |
| 4 | 12 successive saves | `save_data` ×12 | ≤10 validated backups kept; newest preserved; pruning observed only after each new primary validated |
| 5 | Truncated primary (bytes cut mid-file) + valid backup | `load_data` | Truncated primary rejected at JSON parse (`InvalidShape`); newest valid backup promoted + re-validated; truncated primary preserved on disk |
| 6 | Valid JSON primary, tampered payload byte (checksum broken) + valid backup | `load_data` | `ChecksumMismatch` on primary; backup promoted; tampered primary preserved |
| 7 | Valid JSON primary, `payload_size` field wrong | `load_data` | `SizeMismatch`; cascade to backup or `NoRecoverableData` if none; file preserved |
| 8 | Corrupt primary, no backups, no temp | `load_data` | `NoRecoverableData`; corrupt primary **byte-identical** on disk after the load; no empty doc returned — initialization is not run over an existing candidate (§8 rule 1) |
| 9 | Corrupt primary + valid temp + no backup | `load_data` | `AbortedWriteDetected { temp }`; temp preserved for manual recovery; **never auto-promoted** (intentional policy, §8 rule 5, §12.2) |
| 10 | Corrupt primary + corrupt backups + valid temp | `load_data` | `AbortedWriteDetected { temp }` (a valid temp alone is never a promotion source — §8 rule 5); all corrupt backups preserved |
| 11 | Missing/corrupt primary + corrupt temp + valid backup | `load_data` | Valid backup promoted (byte-copy, flush, re-validate); corrupt temp preserved |
| 12 | Corrupt primary + corrupt backups + corrupt/missing temp | `load_data` | `NoRecoverableData` with every existing file listed and preserved |
| 13 | Primary with `schema_version: 2` + valid v1 backups present | `load_data` | `UnsupportedVersion` immediately; v1 backups NOT promoted over the v2 primary; every file byte-identical after |
| 14 | Injected `ReplaceFileW` failure — expected state: old primary intact + temp still present | `save_data` then `load_data` | Save fails with captured OS error; inspect-all path enumerates primary/temp/backups; old primary + temp + new backup **all preserved**; no delete+rename fallback executed; subsequent `load_data` returns the (still valid) old primary |
| 15 | Injected `ReplaceFileW` failure — uncertain state: old primary intact, **temp gone** (moved/renamed, outcome unknown) | `save_data` then `load_data` | Save fails with captured OS error; protocol inspects actual on-disk state instead of assuming (§7); old primary + new backup preserved; no delete+rename fallback; subsequent `load_data` returns the old primary — the missing temp is reported, not fabricated |
| 16 | `ReplaceFileW` succeeds but step-5 verification fails (new primary on disk is corrupt in place) | `save_data` then `load_data` | **No pruning runs** (step 6 skipped; §6 step 5 gate); the just-created backup is preserved; next `load_data`: new primary fails pipeline → cascade promotes the intact backup via §8.1 (byte-identical to the old primary) → old primary's data returned; no data loss |
| 17 | Two fresh `LocalStorage` instances, clock fixed to the same ms (simulated restart); one instance pre-creates the other's would-be name | generate backup names ×2 | Names distinct (UUID differs); collision path redraws until free; no overwrite of the pre-existing name |
| 18 | Backups crafted with ms values m1 < m2 = m2b < m3 (m2/m2b same ms, different UUIDs) | discovery + prune | Newest-first order: m3, then the two m2 files by deterministic UUID tie-break, then m1; pruning removes oldest-first; never removes below 10-kept rule |
| 19 | Dir holding a corrupt `data.json` only (no backup, no temp); second dir holding a `schema_version: 2` primary only | `load_data` | Corrupt-only → `NoRecoverableData`; v2-only → `UnsupportedVersion`; in **both** cases the sole file is byte-identical afterward and **no empty-document initialization is executed over an existing candidate** (§8 rule 1, §6 first-write note) |
| 20 | Valid backup `B`; promotion fault (§8.1 step-2 copy I/O error **or** step-3 read-back/validate failure, torn `data.json`) injected **only for the first `load_data` call**; the fault is removed before the second call | `load_data` ×2, then `save_data` | **First call (fault injected):** source backup byte-identical and intact on disk (read-only source, §8.1 step 1); partial/absent `data.json` never trusted; returned payload is `B`'s already-validated payload (field-equal to `B`'s payload — required behavior 1); **recovery status asserted on the `Ok`** — `source == Backup { path = B }`, `promotion_failed == true`, `promotion_error` = `Some(underlying filesystem error text where available)` — the load is **not** an ordinary successful load (§9, required behavior 3–4); **no `NoRecoverableData` returned while a valid backup is available** (required behavior 5). **Second call (fault removed):** the promotion retry succeeds — `data.json` is re-copied, `sync_all`'d, and passes the full §3 acceptance pipeline; status is now `promotion_failed == false`, `promotion_error == None`; the original backup `B` remains byte-identical and intact on disk. **`save_data`:** a valid primary now exists, so the normal §6 sequence (backup + `ReplaceFileW` + verify-before-prune) runs; if `data.json` were still absent, `save_data` retries backup promotion first (§8.1 step 5) and **never overwrites the only valid backup** |
| 21 | Payload containing multi-byte UTF-8 string content; two tamper variants: (a) envelope `checksum` field altered, (b) envelope `payload_size` field altered | save → `load_data` on each | `B` is the UTF-8 byte sequence of the canonical payload; `payload_size` = `B.len()` UTF-8 bytes, **not a character count** (multi-byte content makes the two differ); variant (a) → `ChecksumMismatch` (envelope fields are excluded from the hash input, §3 item 1); variant (b) → `SizeMismatch` (§3 item 6); the valid original round-trips byte-identical |
| 22 | `data.json` absent; valid backup `B` present; promotion fault active during `save_data`'s §8.1 retry (copy I/O error or read-back/validate failure) | `save_data` | The save does **not** proceed — no §6 write, no new backup, no pruning runs; the returned error is `Err(PromotionFailed { source = B, detail = <fs error text where available> })` — **not `NoRecoverableData`** (a valid candidate exists); `B` remains byte-identical and intact; the partial/absent `data.json` is never trusted; **no candidate is deleted or overwritten** (other backups and any `data.tmp` are byte-identical afterward) |

## 12. Safeguards unchanged + Codex round-2 reconciliation

### 12.1 Safeguards (atomic replacement, backup preservation, pruning — nothing weakened)

- **Atomic replacement**: `ReplaceFileW` six-parameter FFI call is unchanged (primary, temp, NULL, 0, NULL, NULL); still only called when the primary exists; first-write still plain `fs::rename`; the no-auto-fallback / inspect-validate-preserve rule (§7) is unchanged and now applies to checksum-validated candidates.
- **Backup preservation**: backups are now never-overwritable by construction (UUID identity, no counters to reset); pruning is strictly more conservative than Revision 1 — it may delete only *validated* valid backups, never the newest, never the last valid one, and only after the new primary validated; corrupt files are never auto-deleted.
- **Pruning safeguards**: cap ≤10 unchanged; runs only post-primary-verification; a primary that is invalid or unverified freezes pruning entirely.
- What Revision 2 **adds**: detection of silent corruption (truncation, bit-flips, size inconsistency) that a JSON-parse-only check would have accepted, at no cost to the guarantees above.

### 12.2 Round-2 finding #1 — rejected, intentional

Codex recommended auto-promoting a `data.tmp` that passes the §3 pipeline. **Rejected by explicit user decision; this is an intentional recovery-policy choice, not an oversight.** A pipeline-passing temp proves structural integrity, not that the save transaction completed (§8 rule 5). `AbortedWriteDetected` is returned; the temp is preserved for manual recovery; tests #9 and #10 lock this in.

### 12.3 Round-2 finding #3 — already addressed; no equality comparison with the primary

Every backup is **validated independently**: before use in save (§6 step 3), promotion (§8 rule 3), or pruning (§6 step 6), each backup file must pass the full §3 acceptance pipeline (JSON parse → version → size → checksum → payload schema). A backup is **deliberately not compared for equality with the current primary**: a backup intentionally holds an *older committed snapshot*, so byte- or content-equality with the live document holds only at the moment the backup was created and would *fail* against any newer primary — that failure is correct behaviour, not corruption. Codex's "validate backup contents against the primary" misreads the design; the required check is the backup's *own* envelope integrity, which the text already demands.

### 12.4 Round-2 finding #4 — already addressed; pruning runs strictly after the validated primary write

Pruning runs **only after the replacement primary has been written to disk and successfully validated**. §6 step order: (3) create + validate backup → (4) `ReplaceFileW` (primary now on disk) → (5) read-back + full pipeline validation of the new primary → (6) prune. Pruning is unreachable when `ReplaceFileW` fails, validation fails, or the primary is unverified. A crash between steps 4 and 6 leaves old primary + backups + possibly a temp, all of which the §8 protocol handles — no unvalidated state is ever pruned.

## 13. Change control

No source edits until explicit approval. No Git operations. No Supabase changes. No UI changes. No cargo commands and no dependency installation at this planning stage. PID 25812 not terminated. The only files created so far are this plan document and its revisions. Approval gates: (1) sign-off on the two-line `Cargo.toml` dependency addition (§2 ⚠ row); (2) after the declaration is made and before accepting the implementation, inspect the `Cargo.lock` diff per the §2 acceptance gate. No implementation is started and no implementation approval is requested until the user has reviewed this Revision 4 document.
