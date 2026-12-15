<div align="center">

<img src="./src/assets/yunix-logo.svg" alt="Yunix" width="120" />

# YUNIX

**The disciplined trading workspace for funded and independent traders.**

<p>
  <a href="https://yunixofficial.com"><strong>Website</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="https://github.com/obsx-dev/yunix"><strong>Repository</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#desktop-application-preview"><strong>Desktop Preview</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#getting-started"><strong>Get Started</strong></a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#subscription-plans"><strong>Plans</strong></a>
</p>

<p>
  <img alt="React 18" src="https://img.shields.io/badge/React-18-0B0F14?style=for-the-badge&logo=react&logoColor=61DAFB" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5-0B0F14?style=for-the-badge&logo=typescript&logoColor=3178C6" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-Backend-0B0F14?style=for-the-badge&logo=supabase&logoColor=3FCF8E" />
  <img alt="Gemini AI" src="https://img.shields.io/badge/Gemini-AI_Assistant-0B0F14?style=for-the-badge&logo=googlegemini&logoColor=8E75FF" />
  <img alt="Windows Desktop" src="https://img.shields.io/badge/Windows-Desktop_App-0B0F14?style=for-the-badge&logo=windows&logoColor=00A4EF" />
  <img alt="License" src="https://img.shields.io/badge/License-Private-0B0F14?style=for-the-badge" />
</p>

</div>

---

Yunix is a full-stack trading platform built for traders who treat performance like a craft. It combines a structured trade journal, analytics, backtesting, MT5 integration, a Gemini-powered AI assistant, and a role-based education/subscription system into one disciplined workflow — available as a web platform and a native Windows desktop workspace.

---

## Desktop Application Preview

<div align="center">

<!--
  Desktop screenshots (drop real captures here):
  - ./public/screenshots/desktop-workspace.png   (main workspace / dashboard view)
  - ./public/screenshots/desktop-backtester.png   (backtest / charting view)
  Recommended: 1600x900+ PNG, dark UI captures from the Yunix desktop app.
-->

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./public/screenshots/desktop-workspace.png" alt="Yunix Desktop Workspace" width="100%" />
      <br />
      <sub><strong>Desktop Workspace</strong> — multi-pane trading command center</sub>
    </td>
    <td align="center" width="50%">
      <img src="./public/screenshots/desktop-backtester.png" alt="Yunix Desktop Backtester" width="100%" />
      <br />
      <sub><strong>Backtest &amp; Charting</strong> — strategy replay with performance context</sub>
    </td>
  </tr>
</table>

<sub>Preview frames reference local assets. Add real captures to <code>./public/screenshots/</code> (or <code>./docs/assets/</code>) to render them on GitHub.</sub>

</div>

<br />

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  YUNIX DESKTOP                                              Windows Native   │
├──────────────┬───────────────────────────────────────────────┬───────────────┤
│  WORKSPACE   │  MULTI-PANE CHARTING / MARKET VIEW            │  AI ASSISTANT │
│  Dashboard   │  ─────────────────────────────────────────    │  Context-aware│
│  Journal     │  Price action · Sessions · Indicators         │  Gemini chat  │
│  Analytics   │  Backtest replay · Execution review           │  Chart review │
│  Backtesting │  Trade-by-trade performance context           │  Risk notes   │
│  Accounts    │                                               │               │
├──────────────┴───────────────────────────────────────────────┴───────────────┤
│  Native .exe / portable .zip  ·  Local-first workflow  ·  Built for focus    │
└──────────────────────────────────────────────────────────────────────────────┘
```

**What the desktop app delivers:** a native Windows workspace (`.exe` / portable `.zip`) with multi-pane charting, a structured trade journal, backtesting, account/leaderboard views, and a Gemini-powered AI assistant — designed for fast, distraction-free execution review.

---

## Features

### Trading Tools
- **Trade Journal** — Log and review daily trades with prop firm tracking
- **Trade Management** — Organise and manage open and closed positions
- **Analytics Dashboard** — Visual performance metrics, win rate, P&L stats
- **Backtesting** — Test strategies against historical data with session history
- **MT5 Connection** — Connect your MetaTrader 5 account directly (Pro plan)
- **Economic Calendar** — Stay informed on upcoming market events
- **Trading Sessions** — Track session-specific performance

### AI Assistant
- Context-aware chat powered by Google Gemini AI
- Personalised advice based on your live trading stats (win rate, best/worst trades, P&L)
- Image upload for chart analysis (Pro plan)
- Full markdown rendering in chat responses

### Certificates & Achievements
- View and print personalised trading achievement certificates
- Certificate size guide (Starter/Pro)

### Educational Courses
- Browse published video courses (all authenticated users)
- Admin-only course creation with YouTube/Vimeo/direct link support
- Category filtering and thumbnail support

### Admin & CEO Controls
- Role-based admin panel for course and user management
- CEO dashboard for toggling platform features globally
- Feature flags system with plan-level and toggle-level control

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite |
| UI Components | shadcn/ui, Radix UI, Tailwind CSS |
| State & Data | TanStack Query v5, React Hook Form, Zod |
| Routing | React Router DOM v6 |
| Backend / Database | Supabase (PostgreSQL, Auth, Edge Functions, RLS) |
| AI | Google Generative AI (Gemini) |
| Charts | Recharts |
| Desktop | Tauri (Windows native `.exe` / portable `.zip`) |
| Mobile | Capacitor (iOS/Android) |
| Deployment | Netlify, Cloudflare Workers (Wrangler) |
| Testing | Playwright, Vitest |
| Linting | ESLint, TypeScript ESLint, Husky, lint-staged |

---

## Project Structure

```text
yunix/
├── src/
│   ├── components/         # Reusable UI components
│   │   └── features/       # FeatureGate, UpgradePrompt, PlanBadge, etc.
│   ├── config/
│   │   └── features.ts     # Feature access config and useFeatureAccess hook
│   ├── pages/              # Route-level page components
│   │   └── admin/          # Admin-only pages (FeatureManagement, etc.)
│   ├── desktop/            # Desktop workspace UI (pages, charts, hooks)
│   ├── hooks/              # Custom React hooks
│   └── lib/                # Utilities, helpers, and examples
├── src-tauri/              # Tauri desktop shell (Rust) and native packaging
├── supabase/
│   ├── functions/          # Edge Functions
│   └── migrations/         # Versioned database migrations
├── public/                 # Static assets (icons, images, favicon)
├── scripts/                # Utility and setup scripts
├── .env.example            # Environment variable template
├── FEATURE_ACCESS_SYSTEM.md
├── REPOSITORY_STRUCTURE.md
├── SETUP.md
├── DEVELOPMENT_INSTRUCTIONS.md
└── vite.config.ts
```

---

## Getting Started

### Prerequisites

- Node.js >= 18.0.0
- npm >= 9.0.0
- A [Supabase](https://supabase.com) project

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/obsx-dev/yunix.git

# 2. Navigate into the project
cd yunix

# 3. Install dependencies
npm install

# 4. Set up environment variables
cp .env.example .env
# Fill in your values (see Environment Variables below)

# 5. Start the development server
npm run dev
```

The app will be available at `http://localhost:5173`.

### Other Scripts

```bash
npm run dev        # Start web dev server
npm run build      # Production build
npm run build:dev  # Development build
npm run preview    # Preview production build locally
npm run lint       # Run ESLint
```

---

## Environment Variables

Copy `.env.example` to `.env` and populate the following:

<details>
<summary><strong>Show environment variable template</strong></summary>

<br />

```env
# Supabase
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key

# Google AI (Gemini)
VITE_GOOGLE_AI_API_KEY=your-gemini-api-key

# Telegram Bot (for OTP auth)
TELEGRAM_BOT_TOKEN=your-telegram-bot-token
```

</details>

> **Never commit `.env` files.** The pre-commit hook will block this automatically.

---

## Subscription Plans

| Feature | Free | Starter | Pro |
|---|:---:|:---:|:---:|
| Dashboard & Trade Journal | ✅ | ✅ | ✅ |
| Trade Management | ✅ | ✅ | ✅ |
| Analytics | ✅ | ✅ | ✅ |
| Economic Calendar | ✅ | ✅ | ✅ |
| AI Chat (text) | ✅ | ✅ | ✅ |
| Certificate View | ✅ | ✅ | ✅ |
| Backtesting | ❌ | ✅ | ✅ |
| Screenshot Sharing | ❌ | ✅ | ✅ |
| Certificate Printing | ❌ | ✅ | ✅ |
| AI Image Upload | ❌ | ✅ | ✅ |
| Plug Orders | ❌ | ✅ | ✅ |
| MT5 Connection | ❌ | ❌ | ✅ |

Some features (e.g. loyalty program, partner program, invitation contest) are additionally controlled by CEO-level toggles independent of plan tier.

---

## Role-Based Access

Yunix uses three user roles:

| Role | Access Level |
|---|---|
| `user` | Restricted by subscription plan |
| `staff` | Full access to all features, bypasses plan restrictions |
| `ceo` | Full access + ability to toggle platform features globally |

<details>
<summary><strong>Show SQL role assignment</strong></summary>

<br />

```sql
-- Get the user's ID
SELECT id, email FROM auth.users WHERE email = 'user@example.com';

-- Assign a role
INSERT INTO user_roles (user_id, role)
VALUES ('USER_ID_HERE', 'admin');
```

For full details on the feature access system, see [FEATURE_ACCESS_SYSTEM.md](./FEATURE_ACCESS_SYSTEM.md).

</details>

---

## Routes Overview

### Public Routes
| Path | Description |
|---|---|
| `/landing` | Marketing landing page |
| `/auth` | Sign in / Sign up |

### Authenticated Routes
| Path | Description |
|---|---|
| `/` | Welcome dashboard |
| `/dashboard` | Main trading dashboard |
| `/trade-journal` | Daily trade logging |
| `/trade-management` | Position management |
| `/analytics` | Performance analytics |
| `/backtesting` | Strategy backtesting *(Starter/Pro)* |
| `/backtest-sessions` | Backtest history |
| `/prop-firms` | Prop firm tracking |
| `/certificates` | Achievement certificates |
| `/calendar` | Economic calendar |
| `/ai-chat` | AI trading assistant |
| `/sessions` | Trading sessions |
| `/courses` | Educational courses |

### Admin Routes
| Path | Description |
|---|---|
| `/admin/profile` | Admin profile management |
| `/app/admin/feature-management` | CEO feature toggle dashboard |

---

## Database Schema

<details>
<summary><strong>Show core tables</strong></summary>

<br />

### Core Tables

**`user_roles`** — Maps users to roles (`user`, `admin`)

**`profiles`** — Extended user profile (name, bio, avatar)

**`courses`** — Educational course content with video URLs, categories, and publish state

**`system_settings`** — Stores CEO-controlled feature toggle states as JSONB

All tables use Row Level Security (RLS). A security-definer function `public.has_role(_user_id, _role)` is used to safely check roles without triggering RLS recursion.

Database schema is fully versioned under `supabase/migrations/`.

</details>

---

## Deployment

### Netlify (Recommended)

The project includes a `netlify.toml` configuration. To deploy:

1. Push your code to GitHub
2. Connect your repository to [Netlify](https://netlify.com)
3. Set all environment variables in Netlify's dashboard
4. Deploy — Netlify will run `npm run build` automatically

### Cloudflare Workers

A `wrangler.jsonc` configuration is included for Cloudflare Workers deployment.

### Mobile (Capacitor)

The project supports iOS and Android builds via Capacitor:

```bash
npm run build
npx cap sync
npx cap open ios     # or android
```

---

## Development Guidelines

This project follows a structured three-phase development workflow:

1. **Problem Identification** — Diagnose before writing code. Classify issues as Critical / Big / Tiny.
2. **Solution Strategy** — Plan a portable, migration-safe fix before executing.
3. **Execution & Validation** — Implement incrementally, test each step, document what changed.

For the full workflow, coding standards, and migration readiness checklist, see [DEVELOPMENT_INSTRUCTIONS.md](./DEVELOPMENT_INSTRUCTIONS.md).

---

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/your-feature-name`
3. Commit your changes with a clear message
4. Push to your fork and open a pull request

Please ensure your changes pass linting (`npm run lint`) before submitting.

---

<div align="center">

*Built with care for traders who take discipline seriously.*

</div>
