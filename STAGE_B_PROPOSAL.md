# YUNIX DESKTOP — STAGE B: ARCHITECTURE & UI DESIGN PROPOSAL

**Date:** 2026-11-28  
**Status:** READ-ONLY INVESTIGATION AND PLANNING ONLY. No implementation until explicit approval.  
**Context:** Stage A completed — desktop entry point verified (Test G passed). Local storage Rust layer functional. Now defining the standalone desktop product architecture.

---

## TABLE OF CONTENTS

1. Current Architecture Assessment
2. Recommended Desktop Application Structure
3. Proposed Navigation Hierarchy
4. Design System Recommendations
5. Component Reuse Assessment
6. Proposed Screen Inventory
7. Milestone-by-Milestone Implementation Plan
8. Risks and Safeguards
9. Exact Files Expected to Change

---

## 1. CURRENT ARCHITECTURE ASSESSMENT

### What Exists Today

| Layer | Status | Evidence |
|-------|--------|----------|
| Tauri v2 scaffold | ✅ Complete | `src-tauri/tauri.conf.json`, `build.rs`, `src/main.rs` |
| Rust local storage | ✅ Functional | `local_save`, `local_load`, `list_backups`, `restore_backup` exposed via `invoke_handler` in `lib.rs` |
| Web app (full) | ✅ Operational | `App.tsx` with full React Router, AuthProvider, ProtectedRoute, 40+ routes |
| Desktop entry point (proof of concept) | ✅ Minimal | `desktop.html` → `src/desktop/desktop-main.tsx` → `DesktopApp.tsx` placeholder |
| Desktop mode Vite config | ✅ Configured | `vite.config.ts` conditionally builds `desktop.html` to `dist-desktop/` when `mode === "desktop"` |
| Desktop build script | ✅ Present | `npm run build:desktop` in `package.json` |
| Gitignore for dist-desktop | ✅ Added in Stage A | `.gitignore` line 11: `dist-desktop/` |

### Critical Architectural Boundary

```
Browser (web.app.yunix.com)         Desktop App (Yunix.exe)
─────────────────────────           ───────────────────────
AuthProvider + Supabase             ❌ NO Supabase auth
BrowserRouter + Routes              ❌ NO react-router-dom
All 40+ web pages                   ❌ NO web page imports
Admin layouts, landing pages        ❌ WEB-ONLY
                                   ✅ Local JSON storage via Tauri invoke
                                   ✅ Completely independent module graph
```

The existing `src/desktop/DesktopApp.tsx` **intentionally does not import** from `src/App.tsx`, authentication providers, or any web-specific code. This boundary must be preserved.

### What Is Missing for Desktop MVP

- Desktop application shell (sidebar navigation, top bar, window controls)
- Desktop-specific routing (not browser history-based)
- Local data model integration (trades, accounts, strategies as TypeScript interfaces)
- Core trading features: Trade Journal view, Dashboard, Analytics summary
- Settings screen with local configuration
- Import/export UI using Rust `local_save`/`local_load` primitives

---

## 2. RECOMMENDED DESKTOP APPLICATION STRUCTURE

### Directory Layout

```
src/
├── desktop/                          # EXISTING — kept separate
│   ├── desktop-main.tsx              # Entry point (existing)
│   ├── DesktopApp.tsx                # Shell root component (existing)
│   ├── components/                   # NEW — desktop-only components
│   │   ├── DesktopShell.tsx          # Main layout: sidebar + content area
│   │   ├── SidebarNav.tsx            # Vertical navigation
│   │   ├── TopBar.tsx                # Window title, status indicator
│   │   └── DataStatusBadge.tsx       # Shows offline/local state
│   ├── pages/                        # NEW — desktop screens
│   │   ├── DashboardPage.tsx         # Overview: positions, P&L summary
│   │   ├── TradeJournalPage.tsx      # Trade list + detail
│   │   ├── AnalyticsPage.tsx         # Charts and statistics
│   │   ├── SettingsPage.tsx          # Local config
│   │   └── ImportExportPage.tsx      # Data management
│   └── hooks/                        # NEW — desktop-only hooks
│       ├── useLocalStorage.ts        # Wrapper around Tauri invoke
│       └── useUserData.ts            # Loads/updates user settings
├── shared/                           # NEW — truly shared (no web deps)
│   ├── types/
│   │   └── trade.ts                  # Trade interface
│   └── utils/
│       └── formatDate.ts             # Date formatting
└── pages/                            # EXISTING — untouched web pages
    └── ...                             (all 40+ pages remain web-only)
```

### Why This Structure

- **Isolation**: `src/desktop/` is a self-contained module. It cannot accidentally pull in web code because Vite's `rollupOptions.input` points only to `desktop.html`.
- **Shared but safe**: `src/shared/` contains only pure TypeScript (interfaces, utility functions) with zero framework dependencies — safe for both web and desktop bundles.
- **No interference**: The web `App.tsx` remains the sole entry point for browser builds. Its bundle size, routing, and auth logic are unaffected.

---

## 3. PROPOSED NAVIGATION HIERARCHY

```
┌─────────────────────────────────────────────────────┐
│  Yunix Desktop                              [·□×]   │  ← TopBar
├──────────┬──────────────────────────────────────────┤
│ 🏠 Dash  │                                          │
│ 📓 Journal│     Page Content Area                    │
│ 📊 Analyt.│     (large charts, tables, panels)       │
│ ⚙️ Settngs│                                          │
│ 🔄 Import│                                          │
├──────────┴──────────────────────────────────────────┤
│ Offline · Local data stored on device               │  ← Status Bar
└─────────────────────────────────────────────────────┘
```

### Navigation Items and Purpose

| Item | Icon | Purpose | Data Source |
|------|------|---------|-------------|
| **Dashboard** | Home | At-a-glance: total P&L, open positions, recent trades, win rate | `trades_v2.json` via local storage |
| **Trade Journal** | Book | Full trade list with filtering, search, detail panel | `trades_v2.json` |
| **Analytics** | Chart | Win rate, profit factor, drawdown charts, equity curve | Computed from local trades |
| **Settings** | Gear | User preferences, account labels, theme, reset data | `settings.json` |
| **Import/Export** | Sync | Import CSV/XLSX, export JSON backup, restore from backup | Rust `local_save`/`list_backups`/`restore_backup` |

### Routing Approach

Use a lightweight hash-based router (or simple state-driven approach) **internal to the desktop module** — NOT `react-router-dom`. This avoids pulling in the full web routing library and keeps the desktop bundle small.

```typescript
// Inside DesktopApp.tsx
const [currentView, setCurrentView] = useState<"dashboard"|"journal"|"analytics"|"settings"|"import">("dashboard");
```

---

## 4. DESIGN SYSTEM RECOMMENDATIONS

### Color Palette (Dark Premium Trading Interface)

```css
/* Core colors */
--background: hsl(240 10% 4%)      /* near-black, slightly cool */
--surface: hsl(240 8% 10%)         /* card/panel backgrounds */
--border: hsl(240 5% 20%)          /* subtle dividers */

/* Accent — Green (profit, success) */
--success: hsl(152 69% 45%)        /* vibrant green */
--success-muted: hsl(152 69% 45% / 0.15)

/* Accent — Gold (premium, achievements) */
--gold: hsl(43 96% 56%)            /* warm gold */
--gold-muted: hsl(43 96% 56% / 0.12)

/* Text */
--foreground: hsl(0 0% 92%)        /* primary text */
--muted: hsl(240 5% 65%)           /* secondary text */
--accent-foreground: hsl(240 6% 10%) /* contrast for accent buttons */
```

### Typography

Per request: **Coolvetica Regular** where appropriate for display/headings. Use Tailwind font family extension:

```typescript
// tailwind.config.ts — add within extend.fontFamily.display[]
'coolvetica': ['Coolvetica', 'ui-sans-serif', 'system-ui', 'sans-serif'],
```

Apply to headings: `font-display font-coolvetica tracking-tight`

### Glass Effects

```css
.glass-panel {
  background: hsl(240 8% 10% / 0.7);
  backdrop-filter: blur(12px);
  border: 1px solid hsl(240 5% 20% / 0.5);
}
```

### Spacing System

Based on existing design tokens (`--radius`, etc.) plus new desktop-specific spacing:
- Sidebar width: `220px`
- Top bar height: `48px`
- Standard padding: `24px` (matching container padding in existing Tailwind config)
- Card gap: `16px`

### Visual Language Guidelines

- **SVG icons only** — no emoji or icon font libraries (keep bundle minimal)
- **Precise alignment** — grid-based, consistent 8px increments
- **Data visualization** — Recharts (already a dependency) with custom dark theme
- **No animations** on first load — clean, immediate rendering expected in desktop context
- **No playful fonts** — Coolvetica for display only; body text uses system sans-serif

---

## 5. COMPONENT REUSE ASSESSMENT

### Category 1: Safe to Reuse Directly (No Web Dependencies)

These components have no Supabase, auth, or web-routing imports. They are pure presentational/UI components.

| Component | Location | Reason |
|-----------|----------|--------|
| `Button` | `src/components/ui/button.tsx` | shadcn primitive, zero external deps |
| `Card` / `CardContent` | `src/components/ui/card.tsx` | shadcn primitive |
| `Table` / `TableCell` | `src/components/ui/table.tsx` | shadcn primitive |
| `Badge` | `src/components/ui/badge.tsx` | shadcn primitive |
| `Input` | `src/components/ui/input.tsx` | shadcn primitive |
| `Dialog` | `src/components/ui/dialog.tsx` | shadcn primitive |
| `Tabs` | `src/components/ui/tabs.tsx` | shadcn primitive |
| `Select` | `src/components/ui/select.tsx` | shadcn primitive |
| `ScrollArea` | `src/components/ui/scroll-area.tsx` | shadcn primitive |
| `Separator` | `src/components/ui/separator.tsx` | shadcn primitive |
| `Skeleton` | `src/components/ui/skeleton.tsx` | shadcn primitive |
| `Tooltip` | `src/components/ui/tooltip.tsx` | shadcn primitive |
| `recharts` charts | NPM package | Already in `package.json` |

### Category 2: Requires Adaptation

These exist but reference web-specific APIs or need props simplified.

| Component | Required Change |
|-----------|----------------|
| `ThemeProvider` | Must accept a default dark theme without reading from localStorage (desktop may have different key) |
| `useTheme()` hook | Same as above — use desktop-appropriate storage key |
| `Toaster` / `sonner` | Works as-is for toast notifications |

### Category 3: Web-Specific — MUST NOT Enter Desktop Bundle

| Component/Page | Why Excluded |
|---------------|--------------|
| `AuthProvider` / `ProtectedRoute` | Uses Supabase client for JWT auth |
| All `pages/*.tsx` (40+ files) | Full web app, imported into `App.tsx` |
| `Layout.tsx`, `UserLayout.tsx`, `AdminLayout.tsx` | Web chrome, Supabase-dependent |
| `RoleSwitcher` | Depends on web role system |
| `Landing*` components (all landing page sections) | Public marketing site |
| `PropFirmFilter`, `CycleViewModal`, `PayoutModal` | Web prop firm workflows |
| `BridgeActivityLog`, `ConnectAccountModal` | Web bridge integration |
| `PlaqueOrderModal` | Web order tracking |
| `COO/Kanban/MetricCard` | Web admin dashboard |
| `DailyCheckinModal` | Web feature |
| `EconomicCalendarWidget`, `ForexTicker` | External API-dependent widgets |
| `AIExtractButton` | Depends on Google AI SDK in web context |
| `TradeForm` | May depend on web auth; needs audit before reuse |

**Note:** The Vite desktop build mode already isolates this at the bundle level — only modules reachable from `desktop.html` enter the bundle. So even if these files exist in `src/`, they won't ship unless explicitly imported from within `src/desktop/`.

### Category 4: New Components Required

| Component | File Path | Purpose |
|-----------|-----------|---------|
| `DesktopShell` | `src/desktop/components/DesktopShell.tsx` | Main layout wrapper |
| `SidebarNav` | `src/desktop/components/SidebarNav.tsx` | Left-side navigation |
| `TopBar` | `src/desktop/components/TopBar.tsx` | Window title + status |
| `DataStatusBadge` | `src/desktop/components/DataStatusBadge.tsx` | Online/offline indicator |
| `DashboardPage` | `src/desktop/pages/DashboardPage.tsx` | KPI cards + recent trades |
| `TradeJournalPage` | `src/desktop/pages/TradeJournalPage.tsx` | Trade list with filters |
| `AnalyticsPage` | `src/desktop/pages/AnalyticsPage.tsx` | Charts (Recharts) |
| `SettingsPage` | `src/desktop/pages/SettingsPage.tsx` | User preferences |
| `ImportExportPage` | `src/desktop/pages/ImportExportPage.tsx` | CSV import, JSON export |
| `useLocalStorage` | `src/desktop/hooks/useLocalStorage.ts` | Tauri invoke wrapper |

---

## 6. PROPOSED SCREEN INVENTORY

### Phase 1 Screens (MVP — First 2 milestones)

| Screen | Key Elements | Data Dependency |
|--------|-------------|-----------------|
| **Dashboard** | KPI row (total P&L, win rate, avg R:R, open positions), Recent Trades table, Mini equity curve chart | `trades_v2.json` |
| **Trade Journal** | Search/filter bar, sortable trade table, expandable detail row, import button | `trades_v2.json` + file picker |
| **Analytics** | Tabbed views: Overview (win rate pie), Performance (equity curve), Distribution (R-multiples histogram) | `trades_v2.json` computed |

### Phase 2 Screens

| Screen | Key Elements | Data Dependency |
|--------|-------------|-----------------|
| **Settings** | Profile section (name, broker), Appearance (theme toggle), Danger zone (clear/reset data) | `settings.json` |
| **Import/Export** | CSV/XLSX file drop zone, preview table, confirmation dialog, backup list with restore button | Rust `local_save`/`list_backups`/`restore_backup` |

### Screens Deferred (Future)

| Feature | Rationale for Deferral |
|---------|----------------------|
| Backtesting engine | Complex computation, requires separate Rust worker or WASM module |
| Screenshot manager | Needs local filesystem watcher; can be added post-MVP |
| AI Trading Assistant | Requires API key management; separate from core workflow |
| Multi-account support | Schema change to `trades_v2.json`; add after single-account works |

---

## 7. MILESTONE-BY-MILESTONE IMPLEMENTATION PLAN

### Milestone B1: Desktop Shell & Visual Foundation

**Objective:** Establish the visual language and application chrome that makes the desktop feel like a native trading app, not a website in a box.

**Files Created:**
- `src/desktop/components/DesktopShell.tsx`
- `src/desktop/components/SidebarNav.tsx`
- `src/desktop/components/TopBar.tsx`
- `src/desktop/index.css` (desktop-specific CSS overrides)

**Files Modified:**
- `src/desktop/DesktopApp.tsx` — replace placeholder with `<DesktopShell>`
- `tailwind.config.ts` — add `coolvetica` to font families

**Dependencies:** None (purely presentational)

**Verification Tests:**
- `npm run tauri dev` → desktop window opens with sidebar and topbar visible
- Inspect: no web branding, no login prompt, professional dark theme renders
- Chrome DevTools → Network tab confirms zero network requests on startup

**Expected Result:** Professional dark trading interface with sidebar navigation, top status bar, and correct color palette applied across all new components.

---

### Milestone B2: Local Storage Hook & Dashboard

**Objective:** Connect the desktop shell to real local data and render the first meaningful screen.

**Files Created:**
- `src/desktop/hooks/useLocalStorage.ts`
- `src/desktop/pages/DashboardPage.tsx`
- `src/shared/types/trade.ts`

**Files Modified:**
- `src/desktop/DesktopApp.tsx` — integrate routing state and `<DashboardPage>`
- `package.json` — no changes required

**Dependencies:** Milestone B1 (shell must exist first)

**Verification Tests:**
- Launch app with empty local storage → shows empty-state Dashboard
- Insert test trade JSON via Rust CLI or direct file edit → Dashboard reflects data
- Check: no console errors, no Supabase connection attempts

**Expected Result:** Dashboard displays KPI summary cards and recent trades table populated from local `trades_v2.json`.

---

### Milestone B3: Trade Journal Screen

**Objective:** Allow users to view, filter, and manage their trade journal.

**Files Created:**
- `src/desktop/pages/TradeJournalPage.tsx`

**Files Modified:**
- `src/desktop/components/SidebarNav.tsx` — add journal nav item
- `src/desktop/DesktopApp.tsx` — wire journal route

**Dependencies:** Milestone B2 (trade type definitions, local storage hook)

**Verification Tests:**
- Open Trade Journal → sees full trade list
- Filter by status (open/closed) → list updates
- Search by symbol → results narrow

**Expected Result:** Fully functional trade journal with client-side filtering and searching.

---

### Milestone B4: Analytics Screen

**Objective:** Render performance visualizations from local trade data.

**Files Created:**
- `src/desktop/pages/AnalyticsPage.tsx`

**Files Modified:**
- `src/desktop/components/SidebarNav.tsx` — add analytics nav item
- `src/desktop/DesktopApp.tsx` — wire analytics route

**Dependencies:** Milestone B2 (trade data shape, local storage hook)

**Verification Tests:**
- Navigate to Analytics → charts render correctly
- Switch tabs (Overview / Performance / Distribution) → correct chart displays
- Empty data set → graceful fallback displayed

**Expected Result:** Three-tab analytics view with Recharts-powered visualizations.

---

### Milestone B5: Import/Export & Settings

**Objective:** Provide data portability and user configuration.

**Files Created:**
- `src/desktop/pages/ImportExportPage.tsx`
- `src/desktop/pages/SettingsPage.tsx`

**Files Modified:**
- `src/desktop/components/SidebarNav.tsx` — add import/export and settings nav items
- `src/desktop/DesktopApp.tsx` — wire both routes

**Dependencies:** Milestone B2 (local storage hook), existing Rust backup APIs

**Verification Tests:**
- Import CSV file → trades appear in journal
- Export JSON → valid file downloaded
- Restore backup → data rolls back correctly
- Settings → save/load persists across launches

**Expected Result:** Complete data lifecycle: import → store → view → export → restore.

---

## 8. RISKS AND SAFEGUARDS

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Desktop bundle accidentally includes web code | Medium | High — bloats installer, violates separation principle | Vite's `rollupOptions.input` enforces isolation at build time. Code review checklist to verify no `@/pages/*` or `@/components/auth/*` imports slip into `src/desktop/`. |
| `react-router-dom` bloat in desktop bundle | Low | Medium — adds ~50KB unneeded | Do NOT import `react-router-dom` in desktop module. Use simple state-based routing as proposed. |
| Supabase client initialization in desktop | Low | High — would break offline operation | Explicit prohibition in code review. The `isTauri()` guard in `localApi.ts` prevents misuse. |
| Tailwind classes clash between web and desktop | Low | Low — each build has its own output directory | Separate `outDir` (`dist-desktop/`) ensures CSS is isolated per build. |
| Locale/font loading issues with Coolvetica | Medium | Low — degraded typography if font missing | Fallback to DM Sans (already loaded by web app) if Coolvetica fails. Define in `@font-face` or use system font stack. |
| Large trade datasets slow the main thread | Medium | Medium — UI freezes during re-render | Implement virtualized table (e.g., `@tanstack/react-virtual`) for Trade Journal if dataset exceeds ~500 rows. Defer to post-MVP if MVP performs well. |
| Rust storage path conflicts with web development | Low | Low — they use separate AppData directories | Verify via `app.path().app_data_dir()` which resolves differently per platform. Document the path in code comments. |

---

## 9. EXACT FILES EXPECTED TO CHANGE

### New Files (to be created)

```
src/desktop/components/DesktopShell.tsx
src/desktop/components/SidebarNav.tsx
src/desktop/components/TopBar.tsx
src/desktop/components/DataStatusBadge.tsx
src/desktop/pages/DashboardPage.tsx
src/desktop/pages/TradeJournalPage.tsx
src/desktop/pages/AnalyticsPage.tsx
src/desktop/pages/SettingsPage.tsx
src/desktop/pages/ImportExportPage.tsx
src/desktop/hooks/useLocalStorage.ts
src/shared/types/trade.ts
src/shared/utils/formatDate.ts
```

### Modified Files

```
src/desktop/DesktopApp.tsx          — Replace placeholder with full shell + routing
tailwind.config.ts                  — Add 'coolvetica' font family entry
```

### Files Explicitly NOT Modified

```
src/App.tsx                         — Web app unchanged
src/pages/*                         — All web pages untouched
src/integrations/supabase/*         — Web auth/storage untouched
src-tauri/src/*                     — Rust code untouched
src-tauri/tauri.conf.json           — Configuration unchanged
package.json                        — No new dependencies required
.vite.config.ts                     — Build config unchanged
```

---

## FIRST IMPLEMENTATION MILESTONE

**Recommendation: Start with Milestone B1 — Desktop Shell & Visual Foundation.**

**Why first?**
- It establishes the visual identity that separates the desktop product from the web
- It is purely presentational — zero business logic risk
- It provides immediate tangible progress (a professional-looking window)
- Every subsequent milestone depends on the shell existing

**What you'll see after B1:**
A dark-themed desktop window with a left sidebar navigation and top status bar — looking like trading software, not a website stretched into a Tauri window. The rest of the UI skeleton will be ready for content population in B2–B5.

---

*End of Stage B Proposal. Awaiting explicit approval to proceed with implementation.*
