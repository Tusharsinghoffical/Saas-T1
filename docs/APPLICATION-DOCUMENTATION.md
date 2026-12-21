# TASQ-ONE (v3.0.0) — Complete Application Documentation

> **Live Production Worker:** `https://saas-t1.tasqoneworkos.workers.dev`  
> **Tech Stack:** Next.js 15.5.29 (App Router, React 18) • TypeScript 5.6 • Tailwind CSS • Supabase (Auth, PostgreSQL + RLS, Realtime) • Upstash Redis • Groq AI (`Llama 3.3 70B`) • Cloudflare Workers (`@opennextjs/cloudflare`) & R2 • Resend • PostHog • Sentry • Capacitor Android

---

## 1. System Architecture & Domain Boundaries

TASQ-ONE uses a modular **Domain-Driven Layered Architecture** with strict multi-tenant PostgreSQL Row-Level Security (RLS):

```text
app/                     → Next.js App Router pages (Admin, Manager, Employee, Auth, Public) + /api/v1/* REST endpoints
components/              → Role-adaptive client workspaces, sticky collapsible sidebar, fluid Logo, notifications
domains/                 → Business domains (api controllers, usecases, entities, repositories)
  ├── activity/          → Immutable audit & activity trail
  ├── ai/                → Hybrid pgvector + live workspace Q&A, summaries, NL-to-TQL, msg-to-task (ephemeral_media excluded)
  ├── auth/              → Session, onboarding, password/invite auth helpers
  ├── automation/        → Automation rule engine (Coming Soon in UI)
  ├── docs/              → Doc spaces, nested pages, versions, sanitized HTML, whiteboards
  ├── featureFlags/      → Per-organization module toggles (org_feature_flags)
  ├── integrations/      → Public API keys, outgoing/incoming webhooks, app connections (Coming Soon in UI)
  ├── media/             → Live P2P WebRTC Quick Calls & auto-deleting R2 voice/video clips
  ├── messaging/         → Team Chat channels, DMs, threads, mentions, reactions, guest scoping
  ├── notifications/     → Targeted @mention notifications, workspace update broadcasts, preferences
  ├── organization/      → Org settings, GDPR export, deletion requests, Stripe billing hooks
  ├── projects/          → Projects, issue keys, members, workflows, custom fields, views, CSV import
  ├── reports/           → Burndown, burnup, sprint velocity, CFD, lead/cycle time, custom CSV & schedules
  ├── search/            → Role-isolated full-text search & TQL query builder, saved filters, subscriptions
  ├── serviceDesk/       → Help Desk queues, tickets, SLA timers, internal/public comments
  ├── sprints/           → Sprint planning, active sprints, backlog ordering
  ├── tasks/             → Tasks, dependencies (DAG), comments, attachments, worklogs, reassignments
  ├── users/             → Personal profile (My Profile), team directory, RBAC member management
  └── views/             → Saved project views (Board, List, Calendar, Timeline)
infrastructure/          → Supabase clients (browser/server/admin/db-fallback), Upstash Redis, Groq, R2, Resend
shared/                  → RBAC guard, roleFeatureConfig, domain errors, API response helpers
supabase/migrations/     → SQL schema & RLS policies across Phases 0–10
tests/                   → 34 Vitest test files (RLS isolation, domain logic, integration) + Playwright E2E
```

---

## 2. Role-Based Portals & Pages

All navigation is configured in `shared/rbac/roleFeatureConfig.ts` with plain-English role-tailored menus and a sticky, collapsible left sidebar (`components/navigation/DashboardSidebar.tsx`) plus responsive fluid branding (`components/ui/Logo.tsx`).

### Public & Authentication Routes (`app/(auth)/`)
- `/` — Product landing page & live simulator
- `/login` — Email/password login with Cloudflare Turnstile
- `/signup` — Organization & founder signup
- `/onboarding` — Initial workspace setup
- `/accept-invite` — Team member / guest invitation acceptance

### Admin Portal (`app/(admin)/admin/`)
- `/admin/dashboard` — Global workspace overview, productivity charts, Kanban board, task management
- `/admin/projects` & `/admin/projects/[id]` — Projects, Board/List/Calendar/Timeline views, Sprints, Backlog
- `/admin/chat` — Team Chat channels, DMs, threads, `@mentions`, hashtags, task links
- `/admin/docs` — Notes & Docs spaces, rich pages, versions, inline comments, whiteboards
- `/admin/media` — Quick Calls (WebRTC P2P) & auto-deleting R2 voice/video clips
- `/admin/search` — Find Anything (role-scoped search + visual filter / TQL builder)
- `/admin/ai` — Workspace AI Helper (Q&A, Summaries, Filter Builder, Msg-to-Task with 1-click Task Creation)
- `/admin/service-desk` — Help Desk queues, SLA tracking, ticket responses
- `/admin/reports` — Team Reports (Burndown/Burnup toggle, Sprint Velocity, 7-day CFD, Workload, Custom CSV)
- `/admin/automation` — Rules & Connected Apps (**Coming Soon**)
- `/admin/team` — People & Access (member roster, role/manager/team assignment, bulk add)
- `/admin/activity` — Immutable Activity & Audit Trail
- `/admin/settings` — Organization settings & module toggles
- `/admin/profile` — My Profile (Name, Email, Designation, Phone, Department, Bio with global real-time sync)
- `/admin/analytics-debug` — PostHog live event debugger
- `/admin/pricing` — Plan & quota overview

### Manager Portal (`app/(manager)/manager/`)
- `/manager/dashboard`, `/manager/projects`, `/manager/projects/[id]`, `/manager/chat`, `/manager/docs`, `/manager/media`, `/manager/search`, `/manager/ai`, `/manager/service-desk`, `/manager/reports`, `/manager/automation` (**Coming Soon**), `/manager/team`, `/manager/profile`

### Employee Portal (`app/(employee)/employee/`)
- `/employee/dashboard`, `/employee/projects`, `/employee/projects/[id]`, `/employee/chat`, `/employee/docs`, `/employee/media`, `/employee/search`, `/employee/ai`, `/employee/service-desk`, `/employee/reports`, `/employee/profile`

> **Note:** The standalone **Security & Access** page (`/admin/security`) has been removed from the web UI and sidebar navigation.

---

## 3. Core Data Flows & Real-Time Features

1. **My Profile & Global Workspace Sync (`/api/v1/user/profile`)**
   - `GET` reads the authenticated user's profile (with Upstash Redis L2 caching and `no-store` HTTP headers).
   - `PATCH` validates `fullName`, `email`, `position` (designation), `phoneNumber`, `department`, `bio`, and `avatarUrl` via Zod, preserves existing `notification_preferences`, updates `profiles` in PostgreSQL, syncs `user_metadata` and `email` in Supabase Auth, invalidates Redis (`profile:<userId>`, `members:<orgId>`) and in-memory auth caches, logs `member.profile_updated` to `activity_logs`, and broadcasts `tasq:profile_updated` + `BroadcastChannel("tasq-profile-channel")` + `router.refresh()` so the sidebar, header, and team directory update immediately.

2. **Targeted Notifications & Postgres Realtime**
   - `@mention` alerts route strictly to the tagged user(s), while workspace task/doc/ticket updates notify relevant workspace members.
   - `supabase_realtime` publication is enabled on core tables (`tasks`, `task_comments`, `notifications`, `messages`, `doc_pages`, `service_requests`, `profiles`, `activity_logs`) using StrictMode-safe channel subscriptions (`subscribeRealtimeChannel`).

3. **Role-Isolated Search & Workspace AI Copilot**
   - **Find Anything (`/api/v1/search`)**: Enforces strict `org_id` + `role` + `userId` scoping so employees only search tasks assigned to/created by them, accessible channels/DMs, and org/own docs.
   - **AI Helper (`/api/v1/ai/parity`)**: Combines pgvector `content_embeddings` with role-scoped live workspace lookup (`tasks`, `doc_pages`, `messages`), strictly excludes `ephemeral_media` / Quick Calls / voice clips, and provides local extractive/structured fallbacks if `GROQ_API_KEY` is unconfigured.

4. **Resilient Edge / Workers DB Access**
   - Server repositories use `createServerDbClient()`, falling back safely to the authenticated cookie-scoped Supabase client when `SUPABASE_SERVICE_ROLE_KEY` is unavailable or unconfigured in Cloudflare Workers.

---

## 4. API Endpoints Overview (`app/api/v1/`)

| Area | Endpoints |
| :--- | :--- |
| **Health & Auth** | `GET /api/v1/health`, `POST /api/v1/auth/logout` |
| **User Profile & Org** | `GET/PATCH /api/v1/user/profile`, `GET/PATCH /api/v1/org/settings`, `GET/PATCH /api/v1/org/features`, `GET/POST/PATCH/DELETE /api/v1/org/members`, `POST /api/v1/team/bulk-add`, `GET /api/v1/org/export`, `POST /api/v1/org/delete-request` |
| **Dashboards** | `GET /api/v1/dashboard/admin`, `GET /api/v1/dashboard/manager`, `GET /api/v1/dashboard/me` |
| **Tasks & Sprints** | `GET/POST /api/v1/tasks`, `GET/PATCH/DELETE /api/v1/tasks/[id]`, `/bulk`, `/comments`, `/attachments`, `/links`, `/reassign`, `/reassignments`, `/watchers`, `/worklogs` |
| **Projects** | `GET/POST /api/v1/projects`, `/[id]`, `/sprints`, `/backlog/reorder`, `/custom-fields`, `/import`, `/members`, `/metadata`, `/views`, `/workflows` |
| **Chat, Docs, Media** | `/api/v1/chat/{channels,messages,moderation,presence,scheduled,link-preview}`, `/api/v1/docs/{spaces,pages,comments,whiteboards}`, `/api/v1/media/{huddles,clips}`, `/api/v1/guests` |
| **Search, AI, Reports** | `/api/v1/search`, `/api/v1/search/{filters,subscriptions}`, `/api/v1/ai/{parity,enhance-task,weekly-summary,workload-suggestion}`, `/api/v1/reports/{agile,flow,custom,schedules}` |
| **Help Desk & Notifications** | `/api/v1/service-desk/{queues,requests,comments}`, `/api/v1/notifications`, `/api/v1/notifications/{preferences,email}`, `/api/v1/activity` |
| **Automation & Cron** | `/api/v1/automation/rules`, `/api/v1/public/{keys,tasks}`, `/api/v1/webhooks/{endpoints,deliveries/replay,incoming/[token]}`, `/api/v1/integrations`, `/api/v1/cron/*` |

---

## 5. Local Development, Testing & Verification

### Environment Variables (`.env.local`)
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `DATABASE_URL` (PostgreSQL connection string for live RLS tests)
- `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (optional; falls back safely in-memory)
- `GROQ_API_KEY`, `RESEND_API_KEY`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`
- `CLOUDFLARE_R2_ACCESS_KEY_ID`, `CLOUDFLARE_R2_SECRET_ACCESS_KEY`, `CLOUDFLARE_R2_ENDPOINT`, `CLOUDFLARE_R2_BUCKET`
- `NEXT_PUBLIC_APP_URL`

### Commands
```bash
# 1. Start local development server
npm run dev

# 2. Typecheck & Lint
npx tsc --noEmit && npm run lint

# 3. Full Vitest suite (34 files, 186 tests including live Postgres RLS tests)
DATABASE_URL="postgresql://..." npm test

# 4. Production Next.js build (Node.js server / Render)
npm run build && npm run start
```

---

## 6. Deployment Guide (GitHub, Cloudflare Workers & Render)

1. **GitHub (`main` branch):**
   ```bash
   git push origin main
   ```
2. **Cloudflare Workers (`saas-t1.tasqoneworkos.workers.dev`):**
   - Configured via `wrangler.jsonc` (`name: "saas-t1"`, `@opennextjs/cloudflare`).
   - Requires **Node.js >= 22.0.0** (`engines` in `package.json`) and configured Workers secrets (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, etc.).
   - Deploy via Cloudflare Git integration (auto-builds on push to `main` when Build Token is active) or locally with Node 22+:
     ```bash
     npx opennextjs-cloudflare build
     npx wrangler deploy
     ```
3. **Render (Node.js Web Service):**
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm run start`
   - **Node Version:** `22` (`NODE_VERSION=22`)
   - Set the same environment variables in Render Dashboard → Environment, and enable Auto-Deploy from `main` (or click **Manual Deploy → Deploy latest commit**).
