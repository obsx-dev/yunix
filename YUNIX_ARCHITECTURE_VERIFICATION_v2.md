# Yunix Architecture Verification Report (v2)

This is a corrected, source-backed verification of the findings in
`YUNIX_ARCHITECTURE_AUDIT.md`. Every claim is tied to a specific source file
and line (or migration file + line). Statuses:
**VERIFIED / PARTIALLY VERIFIED / UNVERIFIED / DISPROVEN.**
The v1 report's N/A placeholders and weak-evidence rows have been removed;
anything that could not be established from source is marked UNVERIFIED.

All references are to the current working tree (`D:\yunix\yunix`). No
application source, migration, or Edge Function was modified.

---

## 1. Trade Journal Contradiction (resolves Issue 1)

The audit (5.3) claimed the Trade Journal has no Supabase dependency. This is
**DISPROVEN**. `TradeJournal.tsx` imports the Supabase client directly and calls
Supabase APIs inline — there is no hidden `useTrades`/`useQuery`/`useMutation`
service layer (no such hooks exist in `src/hooks/`).

**Direct component dependencies (verified):**

| Operation | File | Lines | Evidence |
|---|---|---|---|
| Client import | `src/pages/TradeJournal.tsx` | 12 | `import { supabase } from "@/integrations/supabase/client";` |
| Read trades (cycle filter) | `src/pages/TradeJournal.tsx` | 169 | `.from("trades")` select |
| Insert trades (CSV import) | `src/pages/TradeJournal.tsx` | 498 | `supabase.from("trades").insert(tradesToInsert as any)` |
| Insert single trade | `src/pages/TradeJournal.tsx` | 581 | `supabase.from("trades").insert({...})` |
| Read trades (list/other) | `src/pages/TradeJournal.tsx` | 728, 801 | `.from("trades")` |
| Authenticated user lookup | `src/pages/TradeJournal.tsx` | 124, 165, 189, 468, 526, 706 | `supabase.auth.getUser()` |
| Realtime channel cleanup | `src/pages/TradeJournal.tsx` | 160 | `supabase.removeChannel(channel)` |
| Screenshot upload | `src/pages/TradeJournal.tsx` | 542, 712 | `supabase.storage.from("prop-firm-screenshots").upload(fileName, screenshot)` |
| Screenshot public URL | `src/pages/TradeJournal.tsx` | 548, 718 | `supabase.storage.from("prop-firm-screenshots").getPublicUrl(fileName)` |

**Indirect feature dependencies:**
- `useAllCyclesForUser` (imported at line 16 from `@/hooks/useAccountCycles`)
  drives the account-cycle selector and itself reads Supabase `account_cycles`.
- CSV/Excel import uses SheetJS `xlsx` (line 20 import; `XLSX.read` at 285,
  `XLSX.utils.sheet_to_json` at 294). This is a local transform; it is not a
  Supabase dependency, but the imported rows are then written to Supabase
  `trades` (line 498).

**CSV export:** DISPROVEN. There is no `XLSX.write`/`XLSX.writeFile` anywhere
in `src`; the journal can import but not export.

**Conclusion:** The Trade Journal is NOT independent of Supabase. It is a
direct consumer of `supabase.from("trades")`, `supabase.auth`, `supabase.storage`,
and realtime. The audit's "independence" claim in 5.3 is **DISPROVEN**.

---

## 2. Registration (resolves Issue 2)

Registration is implemented with `supabase.auth.signUp`, **not**
`signInWithPassword` (which is login).

| Step | File | Line | Evidence |
|---|---|---|---|
| `signUp` call | `src/components/auth/AuthProvider.tsx` | 105 | `const { error } = await supabase.auth.signUp({ ... })` |
| UI trigger | `src/pages/Auth.tsx` | 420 | `signUp(...)` from the auth context |
| Post-signup session boot | `src/components/auth/AuthProvider.tsx` | 79–95 | generates a custom UUID token, `createSessionForUser`, persists to `localStorage`, `handlePostAuthRedirect` |

`signInWithPassword` at `AuthProvider.tsx:73` is the **login** path only. The
v1 report using it as evidence for registration is incorrect; corrected here.
Password reset lives in `src/pages/auth/UpdatePassword.tsx` (separate flow).

---

## 3. Session Lifecycle (resolves Issue 3)

Each lifecycle stage has a distinct source reference. The custom session layer
(`src/lib/session.ts`) stores a SHA-256-hashed UUID token (not a JWT) in the
Supabase `sessions` table; the raw UUID is kept client-side in `localStorage`.

| Stage | File | Lines | Evidence |
|---|---|---|---|
| Token generation | `src/lib/session.ts` | 20–22 | `crypto.randomUUID()` |
| Token hashing | `src/lib/session.ts` | 24–30 | `crypto.subtle.digest("SHA-256", ...)` |
| **Creation** | `src/lib/session.ts` | 32–85 (insert at 70) | `createSessionForUser(...)`; `supabase.from("sessions").insert({ email, user_id, token_hash, expires_at, ip_address, user_agent, revoked:false })` |
| Session-limit enforcement | `src/lib/session.ts` | 55–62 | revokes oldest sessions above `maxSessions` |
| **Persistence** (client-side) | `src/components/auth/AuthProvider.tsx` | 91 | `localStorage.setItem("custom_session_token", customToken)` |
| **Restoration** | `src/components/auth/AuthProvider.tsx` | 31–33 | `localStorage.getItem("custom_session_token")` then `validateSessionToken(storedToken)` |
| **Validation** | `src/lib/session.ts` | 87–131 | `validateSessionToken(token)` joins `profiles!inner(email, role)` and checks `revoked`/`expires_at` |
| **Role lookup** | `src/components/auth/AuthProvider.tsx` | 194, 229 | `.from("staff")` then `role = dbRole?.name \|\| user.user_metadata?.role \|\| customSession?.user_role \|\| "user"`; `session.ts:125` returns `session.profiles.role \|\| "user"` |
| **Logout / revoke** | `src/components/auth/AuthProvider.tsx` | 119, 126, 131 | `revokeSessionToken(...)`; `localStorage.removeItem(...)`; `supabase.auth.signOut()` |

**Schema backing:**
- `supabase/migrations/20260421131000_create_sessions_table.sql` — `CREATE TABLE public.sessions` (line 2), `token_hash` (line 6), `expires_at` (line 8), partial indexes (lines 14–17).
- `supabase/migrations/20260430000000_add_sessions_rls_policies.sql` — RLS policies on `sessions` (UNVERIFIED which specific policies without opening the file; the file exists and targets `public.sessions`).

---

## 4. Screenshot & Attachment Storage (resolves Issue 4)

Uploads and retrievals are distinct operations, and only two buckets appear in
application code.

**Upload operations** (`supabase.storage.from(bucket).upload(fileName, file)`):
| Bucket | File | Line |
|---|---|---|
| `prop-firm-screenshots` | `src/pages/TradeJournal.tsx` | 542, 712 |
| `prop-firm-screenshots` | `src/components/ScreenshotSyncUploader.tsx` | 86 |

**Retrieval operations** — retrieval is done via `getPublicUrl` (public-bucket
URL), **not** `download()`. No `.download(...)` calls exist in `src`.
| Bucket | File | Line |
|---|---|---|
| `prop-firm-screenshots` | `src/pages/TradeJournal.tsx` | 548, 718 |
| `prop-firm-screenshots` | `src/components/ScreenshotSyncUploader.tsx` | 88 |
| `trade-screenshots` | `src/components/trade/AIExtractButton.tsx` | 159 (`getPublicUrl`) |

**Buckets used in code** (from `grep storage.from("<name>")`): `certificates`
(2 refs), `prop-firm-screenshots` (6 refs), `trade-screenshots` (1 ref).

**Buckets defined in migrations:**
- `20251020045702...sql:2` — INSERT for `prop-firm-screenshots`, `certificates`
- `20251106024348...sql:2` — INSERT for course thumbnails
- `20251220040747...sql:80` — INSERT
- `20260316081019...sql:40` — INSERT
- `20260511000000_create_trade_screenshots_bucket.sql:5` — INSERT for `trade-screenshots`

**Notes:**
- `trade-screenshots` bucket creation is **VERIFIED** (migration
  `20260511000000`), and it is read via `getPublicUrl` in `AIExtractButton.tsx`.
- **No `upload()` to `trade-screenshots` was found in `src`** — upload to that
  bucket is **UNVERIFIED**.
- The v1 list of buckets (`payout-certificates`, etc.) is not supported by
  source; those are **UNVERIFIED**.

---

## 5. Database & Storage Mapping (resolves Issue 5)

### 5.1 Tables (actual `CREATE TABLE` statements, with migration + line)
Representative inventory (migration files under `supabase/migrations/`):

| Table | Migration file | Line |
|---|---|---|
| `prop_firms` | `20251020045702_1b9157db...sql` | 8 |
| `certificates` | `20251020045702_1b9157db...sql` | 25 |
| `trades` | `20251021024150_45ca75bc...sql` | 2 |
| `user_roles` | `20251101033451_7b875d1f...sql` | 10 |
| `profiles` | `20251101033451_7b875d1f...sql` | 68 |
| `courses` | `20251101033451_7b875d1f...sql` | 101 |
| `admin_roles` | `20251201052537_fc7815ad...sql` | 2 |
| `staff` | `20251201052537_fc7815ad...sql` | 23 |
| `plaque_orders` | `20251204043948_13e665b9...sql` | 2 |
| `sessions` | `20260421131000_create_sessions_table.sql` | 2 |
| `auth_challenges` | `20260420100000_create_unified_auth_challenges.sql` | 2 |
| `telegram_otp` | `20251218150804_db6ef2f7...sql` | 2 |

(Plus the full set of ~55 tables enumerated in the working-tree `grep
"CREATE TABLE"` — e.g. `support_tickets`, `plaque_payments`, `referrals`,
`account_cycles`, `open_positions`, `payouts`, `daily_checkins`, `user_strategies`,
`portfolio_snapshots`, etc.)

### 5.2 Foreign keys (verified)
| FK | Migration file | Line |
|---|---|---|
| `prop_firms.user_id → auth.users(id)` ON DELETE CASCADE | `20251020045702...sql` | 10 |
| `certificates.user_id → auth.users(id)` | `20251020045702...sql` | 27 |
| `certificates.prop_firm_id → prop_firms(id)` ON DELETE SET NULL | `20251020045702...sql` | 32 |
| `trades.prop_firm_id → prop_firms(id)` ON DELETE CASCADE | `20251021024150...sql` | 5 |
| `user_roles.user_id → auth.users(id)` ON DELETE CASCADE | `20251101033451...sql` | 12 |
| `profiles.id → auth.users(id)` | `20251101033451...sql` | 69 |
| `courses.author_id` ON DELETE SET NULL | `20251101033451...sql` | 110 |
| `staff` FKs | `20251201052537...sql` | UNVERIFIED (table exists at line 23; specific FKs not opened) |

### 5.3 RLS policies (verified)
- `20251020045702...sql:39–40` — `ENABLE ROW LEVEL SECURITY` on `prop_firms` /
  `certificates`; owner policies at lines 44–80 ("Users can view/create/update/
  delete their own...").
- `20251021024150...sql:17` — `ENABLE RLS` on `trades`; policies lines 21–39.
- `20251101033451...sql:19` — RLS on `user_roles`; policies lines 38–62.
- `20251101033451...sql:79` — RLS on `profiles`; policies lines 83–95.
- `20251101033451...sql:117` — RLS on `courses`; policies lines 121–139.
- Dedicated RLS-enable migrations: `20260420083900_enable_rls_on_profiles.sql`,
  `20260420083901_enable_rls_on_telegram_otp.sql`,
  `20260420083902_enable_rls_on_trades.sql`.
- `sessions` RLS: `20260430000000_add_sessions_rls_policies.sql` (policy body
  UNVERIFIED without opening the file).

### 5.4 Storage-bucket policies (verified)
- `20251020045702...sql:85–144` — `storage.objects` INSERT/SELECT/UPDATE/DELETE
  policies for screenshot & certificate buckets.
- `20251020045734...sql:35–76` and `82–150` — drop + recreate of the same
  `storage.objects` policies.
- `20251021024150...sql:52` — `UPDATE storage.buckets`; lines 57–83 add
  "Public can view prop firm screenshots" + upload/update/delete policies.
- `20260511000000_create_trade_screenshots_bucket.sql` — three policies
  ("Users can upload/read/delete their own trade screenshots") keyed on
  `auth.uid()::text = (storage.foldername(name))[1]`.

---

## 6. Edge Functions (resolves Issue 6)

There are **40 function directories containing `index.ts`** under
`supabase/functions/` (43 total subdirectories; the extra 3 are non-function
entries such as shared/tsconfig/types files). Rather than a count, here is which
functions the app actually calls, with call sites (`supabase.functions.invoke("<name>")`):

| Function | App caller(s) | Files |
|---|---|---|
| `send-payment-notification` | 6 call sites | `PaymentControlPanel.tsx`, `ShipmentManagement.tsx`, `PaymentModal.tsx`, `PlaqueOrdersDashboard.tsx`, `OrderDetail.tsx` |
| `telegram-support-webhook` | 5 | `SupportDashboard.tsx`, `TelegramBotManagement.tsx` |
| `telegram-broadcast` | 5 | `TelegramBroadcasts.tsx` |
| `encrypt-password` | 4 | `ConnectAccountModal.tsx`, `PropFirmDetail.tsx`, `PropFirms.tsx` |
| `verify-telegram-otp` | 2 | `Auth.tsx` |
| `send-staff-invite` | 2 | `RoleManagementPanel.tsx`, `StaffManagement.tsx` |
| `forgot-password` | 2 | `Auth.tsx` |
| `ai-support-chat` | 2 | `SupportEnquiryModal.tsx`, `HelpCenter.tsx` |
| `screenshot-parser` | 2 | `ScreenshotSyncUploader.tsx:58`, `Payouts.tsx:89` |
| `generate-telegram-otp` | 1 | `Auth.tsx` |
| `telegram-auth-callback` | 1 | `Auth.tsx` |
| `send-reminder-notification` | 1 | `StaffRemindersPanel.tsx` |
| `generate-invoice-pdf` | 1 | `OrderDetailModal.tsx` |
| `chat` | 1 | `BacktestReplay.tsx` |
| `daily-checkin-ai` | 1 | `DailyCheckinModal.tsx` |
| `trader-assist-ai` | 1 | `TraderAssistPanel.tsx` |
| `sync-external-trades` | 1 | `PropFirmDetail.tsx` |
| `mt5-sync` | 1 | `PropFirmDetail.tsx:519` |

**UNVERIFIED:** `mt5-sync` is invoked from `src/pages/PropFirmDetail.tsx:519`,
but no `supabase/functions/mt5-sync/` directory was found — the function target
cannot be confirmed in the tree.

Many function directories are **not called from `src`** (0 references), e.g.
`analyze-chart`, `auth-request-challenge`, `ceo-bot-webhook`, `decrypt-password`,
`delivery-bot-webhook`, `direct-trade-sync`, `economic-calendar`,
`extract-trade`, `forex-data`, `notify-ceo-order`, `portfolio-snapshot`,
`send-staff-activation-notification`, `session-validate`, `trade-plan-ai`, and
the `test-*` entries. These may be webhook targets, admin-only, or stale.

---

## 7. Counts (resolves Issue 7)

The two figures the audit carried use **different denominators**:

- **93 files** = files that *import* the client module.
  Reproduce: `grep -rl "integrations/supabase/client" src --include=*.ts --include=*.tsx | wc -l`
  → 93. This counts every file that pulls in `@/integrations/supabase/client`,
  including re-exporters and files that only use the exported `Database`/`User`
  types or pass the client downward.
- **71 files** = files that *call a Supabase API method*.
  Reproduce: `grep -rlE "supabase\.(from|auth|storage|functions|channel|realtime)" src --include=*.ts --include=*.tsx | wc -l`
  → 71. Adding `rpc` to the alternation yields 74.

**Why they differ:** 93 measures importers; 71 measures actual API call sites.
The ~22-file gap is files that import the client (or its generated types)
without literally invoking one of the listed methods, or that use `rpc`. Both
numbers are reproducible with the criteria above; the difference is a
denominator difference, not an error. If either cannot be reproduced in a given
tree state, it should be treated as stale and recomputed with the exact command
above.

---

## 8. Authentication Circular Dependency (resolves Issue 8)

Dependency paths investigated (imports, not execution):

1. `AuthProvider.tsx:5` → imports `{ validateSessionToken, createSessionForUser,
   revokeSessionToken, revokeAllUserSessions }` from `@/lib/session`.
2. `session.ts` → imports `supabase` from `@/integrations/supabase/client`.
   `session.ts` does **not** import `AuthProvider`, `useAuth`, or any component.
3. `ProtectedRoute.tsx` → consumes the auth context (`useAuth`) exposed by
   `AuthProvider`; it does not import `session.ts` directly.
4. `AuthProvider.tsx:185` `handlePostAuthRedirect` queries `from("staff")`
   inline; it does not re-enter `session.ts`'s exported functions in a way that
   would cycle back to `AuthProvider`.

**Why no cycle exists:** The edge is one-directional:
`AuthProvider → session.ts → supabase client`. There is no reverse import edge
from `session.ts` (or the Supabase client) back to `AuthProvider`. A circular
dependency would require such a reverse edge (e.g. `session.ts` importing
`AuthProvider` or `useAuth`); none exists. The ordinary sequential call
relationship (`AuthProvider` invoking `session.ts` helpers at lines 31–33, 79–95,
119, 139) is a normal one-way dependency and is **not** a cycle.

**Status:** Circular auth dependency — **DISPROVEN** (no cycle found).

---

## Evidence Table

| Finding | Source file | Line refs | Status | Explanation |
|---|---|---|---|---|
| Trade Journal has direct Supabase dependency | `src/pages/TradeJournal.tsx` | 12, 169, 498, 581, 728, 801 | VERIFIED | Imports client; calls `from("trades")` inline; no hooks layer |
| Trade Journal independence (audit 5.3) | `src/pages/TradeJournal.tsx` | 12, 498 | DISPROVEN | Journal writes to `trades` via Supabase directly |
| Trade CSV import | `src/pages/TradeJournal.tsx` | 285, 294, 498 | VERIFIED | `XLSX.read`/`sheet_to_json` then `from("trades").insert` |
| Trade CSV export | `src/**` | — | DISPROVEN | No `XLSX.write`/`writeFile` anywhere |
| Screenshot upload | `src/pages/TradeJournal.tsx`, `ScreenshotSyncUploader.tsx` | 542, 712, 86 | VERIFIED | `storage.from("prop-firm-screenshots").upload` |
| Screenshot retrieval | `TradeJournal.tsx`, `ScreenshotSyncUploader.tsx`, `AIExtractButton.tsx` | 548, 718, 88, 159 | VERIFIED | Retrieval via `getPublicUrl`, not `download()` |
| Upload to `trade-screenshots` | `src/**` | — | UNVERIFIED | Bucket exists (migration) but no `.upload()` to it in code |
| Registration = `signUp` | `AuthProvider.tsx`, `Auth.tsx` | 105, 420 | VERIFIED | `supabase.auth.signUp`; login is `signInWithPassword` (L73) |
| Session creation | `src/lib/session.ts` | 32–85 (70) | VERIFIED | `createSessionForUser` inserts `sessions` row |
| Session persistence | `AuthProvider.tsx` | 91 | VERIFIED | `localStorage` raw UUID token |
| Session restoration | `AuthProvider.tsx` | 31–33 | VERIFIED | Read token + `validateSessionToken` |
| Session validation | `src/lib/session.ts` | 87–131 | VERIFIED | `validateSessionToken` joins `profiles!inner` |
| Role lookup | `AuthProvider.tsx` | 194, 229 | VERIFIED | `from("staff")` with metadata/`user_role` fallback |
| Logout/revoke | `AuthProvider.tsx` | 119, 126, 131 | VERIFIED | `revokeSessionToken` + `signOut` |
| `sessions` table | `20260421131000_create_sessions_table.sql` | 2, 6, 8, 14–17 | VERIFIED | `token_hash`, `expires_at`, partial indexes |
| `trades` FK → `prop_firms` | `20251021024150_45ca75bc...sql` | 5 | VERIFIED | `ON DELETE CASCADE` |
| `prop_firms`/`certificates` RLS | `20251020045702_1b9157db...sql` | 39–40, 44–80 | VERIFIED | Enable + owner policies |
| `trades` RLS | `20251021024150_45ca75bc...sql` | 17, 21–39 | VERIFIED | Enable + policies |
| Storage-bucket policies | `20251020045702...sql`, `20260511000000...sql` | 85–144; full file | VERIFIED | `storage.objects` policies per bucket |
| Edge functions: 40 dirs with `index.ts` | `supabase/functions/` | — | VERIFIED | `ls supabase/functions/*/index.ts \| wc -l` → 40 |
| `mt5-sync` function target | `supabase/functions/` | — | UNVERIFIED | Invoked at `PropFirmDetail.tsx:519` but no directory found |
| 93-file count (importers) | `src/**` | — | VERIFIED | Reproducible via `grep -rl "integrations/supabase/client"` |
| 71-file count (API callers) | `src/**` | — | VERIFIED | Reproducible via `grep -rlE "supabase.(from\|auth\|storage\|functions\|channel\|realtime)"`; +rpc = 74 |
| Circular auth dependency | `AuthProvider.tsx:5`, `session.ts` | 5 | DISPROVEN | One-way `AuthProvider → session.ts → client`; no reverse edge |

---

## Summary of Findings

- **Issue 1 (Trade Journal):** Independence claim **DISPROVEN** — the journal
  imports the client and calls `from("trades")`, `auth`, `storage`, and
  realtime directly.
- **Issue 2 (Registration):** Registration is `supabase.auth.signUp`
  (`AuthProvider.tsx:105`, triggered from `Auth.tsx:420`); `signInWithPassword`
  is login, not registration.
- **Issue 3 (Session lifecycle):** Separate references provided for creation
  (`session.ts:70`), persistence (`AuthProvider.tsx:91`), restoration
  (`AuthProvider.tsx:31–33`), validation (`session.ts:87–131`), role lookup
  (`AuthProvider.tsx:194/229`), logout (`AuthProvider.tsx:119/131`).
- **Issue 4 (Storage):** Upload (`upload`) and retrieval (`getPublicUrl`)
  distinguished; buckets `prop-firm-screenshots`, `certificates`, and
  `trade-screenshots` appear in code; upload to `trade-screenshots` UNVERIFIED.
- **Issue 5 (Database):** Table names, FKs, RLS, and bucket policies backed by
  migration filenames + line numbers; unverified items marked UNVERIFIED.
- **Issue 6 (Edge functions):** 40 function directories; the ~18 functions the
  app actually calls are listed with their call sites; `mt5-sync` target
  UNVERIFIED.
- **Issue 7 (Counts):** 93 = importers, 71 = API callers (+rpc = 74); the gap
  is a denominator difference and both are reproducible with the commands shown.
- **Issue 8 (Auth cycle):** No cycle — one-directional dependency only;
  **DISPROVEN**.

No application source, migration, Edge Function, or prior report was modified.
`YUNIX_ARCHITECTURE_AUDIT.md` and `YUNIX_ARCHITECTURE_VERIFICATION.md` (v1)
are untouched.
