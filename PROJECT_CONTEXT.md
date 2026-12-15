## Yunix Project Context

### 1. Product Overview
Yunix is a trading platform designed to help users manage and analyze their trades. The platform consists of two products:
- **Yunix Windows App**: A local-first desktop application for Windows users to manage trading data without relying on remote databases.
- **Yunix Web Platform**: An admin-only web interface for managing users, system settings, and providing a public download page for the Windows app.

### 2. Architecture Overview
#### **Yunix Windows App**
- **Framework**: Tauri 2 (Rust core) with React frontend.
- **Local Storage**: Versioned JSON files stored in the user's AppData directory.
- **Key Features**: Trade journaling, analytics, backtesting, and import/export.
- **Data Safety**: Atomic writes, backups, and local encryption.

#### **Yunix Web Platform**
- **Stack**: React, TypeScript, Vite, Supabase (auth, database, storage).
- **Admin Features**: User management, role-based access, system settings, Telegram bot integration, and plaque order tracking.
- **Public Interface**: Download page for the Windows app.

### 3. Repository Structure
- **`src/`**: Main application code (shared components, pages, services).
- **`src-tauri/`**: Tauri-specific configuration and Rust code.
- **`supabase/`**: Database migrations and Edge Functions.
- **`scripts/`**: Data import/export utilities and batch processes.
- **Key Files**: `package.json`, `vite.config.ts`, `tsconfig.json`, `.env` (local/production).

### 4. Authentication & Authorization
- **Web Admin**: Supabase Auth with custom JWT validation and database-backed roles.
- **Windows App**: Local session management using encrypted tokens stored in AppData.
- **Role System**: CEO, COO, CTO, Support, QA, etc., with route-based access control.

### 5. Data Management
#### **Windows App**
- **Storage**: JSON files with semantic versioning (e.g., `trades_v2.json`).
- **Safety Measures**: Atomic file writes, periodic backups, and manual import/export.
- **Data Types**: Trades, journal entries, analytics, user settings.

#### **Web Platform**
- **Supabase Database**: PostgreSQL with RLS policies for user data isolation.
- **Storage Buckets**: Trade screenshots, plaque order documents.

### 6. Build & Development
- **Commands**:
  - `npm run dev`: Web app development server.
  - `npm run build`: Production build for web.
  - `npm run tauri dev`: Windows app development.
  - `npm run tauri build`: Generate Windows installer.
- **Linting**: ESLint with React/TypeScript rules.
- **Testing**: Playwright for E2E tests (web only).

### 7. Migration Plan
- **Existing Web Users**: Export data via web interface → Import into Windows app.
- **Cloud Data Sunset**: Gradual deprecation of user-facing web features post-v1.0.0.

### 8. Known Limitations
- Windows app v1.0.0 lacks real-time collaboration and cloud sync.
- Web admin depends on Supabase uptime and latency.
- No automated data migration tool yet.

### 9. Security Requirements
- **Windows App**: Local data encryption, secure token storage.
- **Web Platform**: Regular Supabase security audits, RLS policies, and HTTPS enforcement.
- **Secrets Management**: Environment variables (never commit `.env` files).

### 10. Next Milestones
1. Complete Tauri scaffold and local storage implementation.
2. Migrate Trade Journal feature to Windows app.
3. Build Windows installer and test distribution.

---

*Last Updated: 2026-11-26*