# Phase 2 Plan — Search & Advanced Filters (Global FTS + TQL + Saved Filters + `Cmd/Ctrl+K`)

**Feature Flag:** `advanced_search` (per-organization, default `false` / OFF)  
**Target:** Global full-text search across tasks, comments, attachments, and projects; safe parameterized TQL (JQL-like) parser & visual filter builder; saved/shared filters; email filter subscriptions; quick filters; recent searches; and a `Cmd/Ctrl+K` command palette.

---

## 1. Reuse Inventory (G1)
- **RBAC & Tenant Context:** `requireRole`, `handleAuthError` (`shared/middleware/rbacGuard.ts`), `RequestContext` (`shared/types/context.ts`).
- **Feature Flag Gate:** `assertOrgFeatureEnabledUseCase(context, "advanced_search")` and `isOrgFeatureEnabledUseCase` (`domains/featureFlags/`).
- **HTTP Helpers:** `jsonNoCache`, `checkIdempotencyHeader` (`shared/http/apiResponse.ts`).
- **Audit, Rate Limit & Email:** `recordActivityLogUseCase` (`domains/activity/`), `checkRateLimit` (`infrastructure/redis/redisClient.ts`), `sendEmail` (`infrastructure/email/resendClient.ts`).
- **Navigation Shell:** `DashboardHeader.tsx` for a lightweight `Cmd/Ctrl+K` trigger button that dynamically loads `CommandPalette` only on demand.

---

## 2. Database Schema & Types (G3)
- **Full-Text Search Vectors (`tsvector` + GIN indexes):**
  - `tasks.search_vector` (`title` weight A, `issue_key` weight A, `description` weight B) + `idx_tasks_search_vector`
  - `task_comments.search_vector` (`body`) + `idx_task_comments_search_vector`
  - `task_attachments.search_vector` (`file_name`) + `idx_task_attachments_search_vector`
  - `projects.search_vector` (`key` weight A, `name` weight A, `description` weight B) + `idx_projects_search_vector`
- **New Tables (all `org_id NOT NULL`, RLS enabled, indexes, `deleted_at` where user-deletable):**
  1. `saved_filters` (`id`, `org_id`, `user_id`, `name`, `tql_query`, `filter_json`, `is_shared`, `is_quick_filter`, `created_at`, `updated_at`, `deleted_at`)
  2. `filter_subscriptions` (`id`, `org_id`, `filter_id`, `user_id`, `frequency` (`daily` | `weekly`), `is_active`, `last_sent_at`, `next_run_at`, `created_at`, `deleted_at`)
  3. `recent_searches` (`id`, `org_id`, `user_id`, `query_text`, `scope`, `created_at`)
- Regenerate `infrastructure/supabase/database.types.ts` and verify `npx tsc --noEmit`.

---

## 3. DDS Domain (`domains/search/`) (G2, G4)
- **Entities (`domains/search/entities/`):**
  - `TqlParser.ts`: Pure recursive-descent parser for TQL (`AND`, `OR`, `NOT`, `( )`, `=`, `!=`, `~`, `in (...)`, `not in (...)`, `<`, `<=`, `>`, `>=`, relative dates like `-7d` / `+7d`, and `me()`). Strictly whitelists fields (`status`, `priority`, `type`, `project`, `assignee`, `sprint`, `label`, `points`, `due`, `created`, `text`, `key`) and rejects unknown fields/operators, excessive depth (`>10`), or excessive clauses (`>25`). Compiles into a safe structured `CompiledTqlFilter` + safe PostgREST/SQL filter descriptor without string-concatenated raw SQL.
  - `SearchTypes.ts`: `SearchScope`, `SearchHit`, `SavedFilter`, `FilterSubscription`, `RecentSearch`.
- **Repository (`domains/search/repository/searchRepository.ts`):**
  - Executes org-scoped FTS + TQL queries across `tasks`, `task_comments`, `task_attachments`, `projects`; manages `saved_filters`, `filter_subscriptions`, and `recent_searches` (capped at 15 recent searches per user/org).
- **Usecases (`domains/search/usecases/searchUsecases.ts`):**
  - `executeGlobalSearchUseCase`: Enforces `advanced_search` flag, denies `guest`, parses TQL if provided, records recent search, enforces rate limit.
  - `listSavedFiltersUseCase`, `saveFilterUseCase` (only Admin/Manager can save `isShared = true`), `deleteSavedFilterUseCase`.
  - `listFilterSubscriptionsUseCase`, `createFilterSubscriptionUseCase`, `deleteFilterSubscriptionUseCase`, `runDueFilterSubscriptionsUseCase` (for cron digest).
- **Controller (`domains/search/api/searchController.ts`):** Thin Zod `.strict()` validation + Upstash rate limiting.

---

## 4. API Routes & Frontend UI (G7)
- **API Routes:**
  - `GET /api/v1/search`
  - `GET / POST / DELETE /api/v1/search/filters`
  - `GET / POST / DELETE /api/v1/search/subscriptions`
  - `GET /api/v1/cron/filter-subscriptions` (`CRON_SECRET` verified with `crypto.timingSafeEqual`)
- **Frontend:**
  - `components/search/CommandPalette.tsx` (`Cmd/Ctrl+K` modal loaded dynamically via `next/dynamic({ ssr: false })` inside `DashboardHeader.tsx` — keeping dashboard First-Load JS flat).
  - `components/search/SearchWorkspace.tsx` + `/[role]/search` pages (`admin`, `manager`, `employee`) with Visual Filter Builder, TQL Bar, Quick Filter chips, Saved/Shared Filters, Filter Subscriptions, and Recent Searches.

---

## 5. Risks & Mitigations
- **TQL DoS / SQL Injection:** Bounded AST depth (`10`), max clauses (`25`), max query length (`1000`), whitelisted field map only, zero raw SQL interpolation.
- **Resend Free-Tier Budget (100/day, 3,000/mo):** Filter subscriptions cap at 5 active subscriptions per user and 50 tasks per digest email, honoring `sendEmail` quota tracking.
- **Bundle Size:** `CommandPalette` is `next/dynamic({ ssr: false })` and only mounted when `Cmd/Ctrl+K` is pressed or clicked.
