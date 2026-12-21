# Phase 0 — Discovery, Capacity Gate, Roadmap & Foundations Plan

**Status:** Planned (Phase 0 — Discovery, Capacity Gate, Threat Model, ERD, Feature Flags & Shared Test Fixtures; no feature code)  
**Date:** 2026-12-03  
**Architecture Standard:** DDS (`entities` / `usecases` / `repository` / `api`) + PostgreSQL RLS + Upstash Redis + Cloudflare R2 + Resend + Groq

---

## 1. What Already Exists & Can Be Reused

Based on direct inspection of the codebase:

### 1.1 Auth, RBAC & Tenant Context
- **`shared/middleware/rbacGuard.ts`**: `requireAuth()`, `requireRole(allowedRoles)`, `handleAuthError(error)`, `invalidateAuthCache(userId)`. Extracts `orgId`, `role`, `userId`, `email` from Supabase JWT claims (`app_metadata` / `user_metadata`), falls back to `profiles`, and rejects deactivated (`deleted_at`) or role-less accounts (fail-closed `ForbiddenError`). Note: lines 129-149 contain a legacy auto-heal fallback attaching a role-verified user without `org_id` to the first organization — this is flagged as a risk in Phase 0 and must never be used for guests or new roles.
- **`shared/types/context.ts`**: `RequestContext` (`userId`, `orgId`, `role`, `email`).
- **`middleware.ts`**: `evaluateRoleAccess(role, pathname)` enforces route confinement for `/admin/*`, `/manager/*`, `/employee/*`, `evaluateCanonicalRedirect`, email verification enforcement, and sets `Cache-Control: private, no-cache, no-store, must-revalidate` on `/api/v1/*`.
- **`shared/errors/domainErrors.ts`**: `DomainError`, `UnauthorizedError` (401), `ForbiddenError` (403), `NotFoundError` (404), `ValidationError` (400), `RateLimitError` (429).

### 1.2 Database, Types & Migrations
- **`supabase/database.sql`**: Master schema with `organizations`, `profiles`, `teams`, `team_members`, `tasks`, `task_reassignments`, `task_assignees`, `task_dependencies`, `task_subtasks`, `task_comments`, `task_attachments`, `notifications`, `activity_logs`, `slack_integrations`, `subscriptions`, `email_dlq`, `current_org_id()`, `current_role()`, `custom_access_token_hook`, `get_db_size()`, and RLS policies.
- **`infrastructure/supabase/database.types.ts`**: TypeScript `Database` types (`UserRole`, `TaskStatus`, `TaskPriority`, table `Row`/`Insert`/`Update` definitions).
- **`infrastructure/supabase/supabaseServer.ts` & `supabaseClient.ts`**: Server cookie-scoped client (`createClient()`), service-role client (`createAdminClient()`), browser client.

### 1.3 Infrastructure & Cross-Cutting Services
- **`infrastructure/redis/redisClient.ts`**: `redisGet`, `redisSet`, `redisDel`, `invalidateOrgDashboardCache`, `checkRateLimit` (Upstash REST pipeline with L1 memory fallback), `incrementQuota`, `acquireIdempotencyKey`.
- **`infrastructure/storage/r2Storage.ts`**: Zero-AWS SigV4 presigned PUT (`getR2PresignedPutUrl`), `deleteR2Object`, `listR2Objects`, `MAX_FILE_SIZE_BYTES` (25 MB).
- **`infrastructure/email/resendClient.ts` & `emailDlqRepository.ts`**: `sendEmail`, `buildNotificationEmailHtml` (using `sanitize-html` allow-list), DLQ persistence, daily Resend quota increment (`quota:resend:emails:${today}`).
- **`infrastructure/ai/groqClient.ts` & `promptTemplates.ts`**: Groq OpenAI-compatible fetch wrapper (currently defaults to `llama-3.3-70b-versatile` with demo fallback — flagged in Gap Analysis & G9).
- **`infrastructure/slack/slackClient.ts` & `domains/organization/usecases/testSlackWebhook.ts`**: Outgoing Slack webhook client with `https://hooks.slack.com/services/` prefix guard.
- **`lib/env.ts`**: Zod env schema (`clientEnvSchema`, `serverEnvSchema`, `getEnv()`).
- **`lib/billing/config.ts`**: Env-based billing flag pattern (`FEATURE_FLAG_BILLING_ENABLED`).
- **`app/api/v1/cron/quota-alert/route.ts`**: Cron endpoint verifying `CRON_SECRET` via `crypto.timingSafeEqual`, checking Upstash, Resend, and Supabase DB size at 70% thresholds.

### 1.4 Existing Domains & Patterns
- **`domains/activity/`**: `recordActivityLogUseCase`, `listActivityLogsUseCase`, `exportActivityLogsCsvUseCase` with 1-second idempotency check in `activityRepository.ts`.
- **`domains/notifications/`**: `listNotificationsUseCase`, `markNotificationsAsReadUseCase`, `dispatchEmailNotificationUseCase`.
- **`domains/organization/`**: `orgController`, `getOrgSettingsUseCase`, `updateOrgSettingsUseCase` (cross-org `targetOrgId` check), `exportOrgDataUseCase`, `requestOrgDeletionUseCase`.
- **`domains/users/`**: `userController`, `inviteUserUseCase`, `removeUserUseCase` (soft delete + GoTrue ban), `updateUserRoleUseCase`, `listOrgMembersUseCase` (manager team scoping).
- **`domains/tasks/`**: `taskController`, `createTaskUseCase`, `updateTaskUseCase` (dependency prerequisites, employee assignment checks), `deleteTaskUseCase` & `reassignTaskUseCase` (manager team-scope IDOR guard), `getPresignedUploadUrlUseCase` (tenant-scoped R2 key `${orgId}/${taskId}/...`, MIME allow-list), `getAdminDashboardUseCase`, `getManagerDashboardUseCase`, `getEmployeeDashboardUseCase`.
- **`lib/supabase/useRealtimeTasks.ts`**: Client Realtime subscription hook (`postgres_changes` scoped by `org_id` on `tasks`).
- **`tests/`**: Vitest unit, domain, integration, and real-Postgres RLS tests (`tests/rls/multi_tenant_isolation.test.ts`, `tests/rls/cross_role_routing.test.ts`).

---

## 2. What Is New in Phase 0

### 2.1 Discovery, Capacity & Architecture Documentation (`docs/parity/`)
1. `docs/parity/PHASE-0-PLAN.md` (this file).
2. `docs/parity/GAP-ANALYSIS.md`: Feature-by-feature inventory comparing current TASQ-ONE capabilities against the Phases 1–10 Slack & Atlassian (Jira, Confluence, Trello, Jira Service Management) parity scope, referencing verified codebase files and identifying existing technical debt (e.g., `groqClient.ts` deprecated model & demo fallbacks, `dashboardRepository.ts` adminClient fallbacks, `activityRepository.ts` backfill, `quota-alert` stale Upstash 10k/day check).
3. `docs/parity/CAPACITY-GATE.md`: Quantitative capacity model computing per-active-user consumption across Supabase Postgres/Auth/Realtime, Upstash Redis, Resend, Groq, Cloudflare R2, Cloudflare Realtime TURN, and Render CPU/RAM once chat, automation, and search are active; exact active-user break-even thresholds and monthly paid upgrade costs.
4. `docs/parity/THREAT-MODEL.md`: STRIDE/abuse threat model covering (a) chat & guests (and why cross-org tenant bridging is excluded), (b) public API keys, (c) outgoing webhooks & link unfurlers (SSRF), (d) OAuth integrations & token storage, (e) rich-text docs & whiteboard (XSS/CSRF), (f) ephemeral media (WebRTC huddles & R2 auto-deleting clips).
5. `docs/parity/DATA-MODEL-ERD.md`: Full Mermaid ERD covering all Phases 1–10 tables, verifying `org_id NOT NULL`, RLS isolation, soft-delete (`deleted_at`), and confirming Admin/Manager/Employee preservation with `guest` confined to a restricted 4th role via explicit RLS and route confinement.

### 2.2 Per-Org Feature-Flag Mechanism (G8)
- New DDS domain `domains/featureFlags/`:
  - `entities/FeatureFlag.ts`: Typed catalog of parity module flags (`work_management_v2`, `advanced_search`, `analytics_reports`, `automation_engine`, `public_api`, `outgoing_webhooks`, `integrations_hub`, `team_chat`, `guest_access`, `docs_wiki`, `whiteboard_canvas`, `ephemeral_huddles`, `ephemeral_clips`, `enterprise_security`, `ai_parity`, `service_desk`, `i18n_hi`), all **default `false`**. Pure helper `isModuleEnabledForOrg` and `requireFeatureEnabled`.
  - `repository/featureFlagRepository.ts`: `IFeatureFlagRepository` & `SupabaseFeatureFlagRepository` querying `public.org_feature_flags` (using user-scoped client for reads, admin-checked writes, L1/Upstash cache with invalidation on toggle).
  - `usecases/listOrgFeatureFlags.ts` & `usecases/updateOrgFeatureFlag.ts`: Enforces `requireRole(["admin"])` for mutations, `orgId` ownership check, idempotency (no-op update emits no `activity_logs` entry), and records `feature_flag.updated` in `activity_logs`.
  - `api/featureFlagController.ts`: Thin controller with Zod `.strict()` schema validation and rate limiting (`checkRateLimit`).
- New API Route: `app/api/v1/org/features/route.ts` (`GET` for authenticated org members to check enabled flags, `PATCH` for `admin` only to toggle a flag; `Cache-Control: private, no-cache, no-store, must-revalidate`).

### 2.3 Database Schema & TypeScript Types (G3) & Guest Role Confinement Groundwork
- `supabase/database.sql`:
  - Add `public.org_feature_flags` table (`id`, `org_id uuid not null references organizations(id) on delete cascade`, `flag_key text not null`, `enabled boolean not null default false`, `updated_by uuid references profiles(id) on delete set null`, `created_at`, `updated_at`, `unique(org_id, flag_key)`).
  - Enable RLS on `org_feature_flags`: `SELECT` for authenticated users in `public.current_org_id()` (excluding guests except explicit `guest_access` evaluation if needed, or restricted to non-guests for admin catalog); `INSERT`/`UPDATE`/`DELETE` strictly `org_id = public.current_org_id() AND public.current_role() = 'admin'`.
  - Update `profiles.role` check constraint to `('admin', 'manager', 'employee', 'guest')`, while keeping `handle_new_user()` trigger defaulting unverified/unknown roles to `'employee'` (never `'admin'` or `'guest'`).
  - Add `guest` PostgreSQL role alias inheriting `authenticated` if needed by PostgREST claim switching, and restrict `guest` in `organizations`, `profiles`, `teams`, `tasks`, `activity_logs` RLS policies so `guest` cannot read org directory or unrelated tasks even before Phase 5!
- `middleware.ts`: Update `UserRole` and `evaluateRoleAccess` to confine `"guest"` strictly to `/guest/*` (blocking `/admin/*`, `/manager/*`, `/employee/*` with redirect to `/guest/dashboard`), while keeping unknown/empty roles failing closed to least-privilege employee/guest confinement.
- `infrastructure/supabase/database.types.ts`: Update `UserRole` (`"admin" | "manager" | "employee" | "guest"`) and add `org_feature_flags` table types.

### 2.4 Quota-Alert Cron Update (G6)
- Update `app/api/v1/cron/quota-alert/route.ts` to:
  - Track Upstash Redis against the current **500,000 commands/month** free-tier limit (70% = 350,000/mo, plus daily burst check at 70% of 16,666/day = 11,666/day) in addition to legacy daily counter.
  - Check **Resend** at 70% of 100/day (70) and 3,000/month (2,100).
  - Check **Supabase** DB size at 70% of 500 MB (350 MB).
  - Check **Cloudflare R2** storage/object count at 70% of 10 GB (7 GB) when R2 env vars are configured.

### 2.5 Shared Multi-Tenant & Role Test Fixtures (Phase 0 item 5)
- `tests/fixtures/multiTenantFixtures.ts`: Shared deterministic UUIDs, `RequestContext` factories, and real-Postgres seed/cleanup helpers covering:
  - **Two isolated organizations**: Org Alpha (`11111111-...`) & Org Beta (`22222222-...`)
  - **All 4 roles in each org**: `admin`, `manager` (with managed team `Team A` and separate `Team B`), `employee`, and `guest`
  - **JWT claim helper** (`withPostgresJwtContext`) for real Postgres RLS tests (`SET LOCAL ROLE authenticated`, `request.jwt.claim.sub`, `request.jwt.claim.org_id`, `request.jwt.claim.user_role`).
- Tests for Phase 0:
  - `tests/domains/feature_flags.test.ts`: Unit & usecase tests (default-off behavior, admin-only toggle, cross-org IDOR rejection, idempotent no-op skips activity log, Zod strict rejection).
  - `tests/rls/cross_role_routing.test.ts`: Extend existing matrix with `guest` confinement negative tests.
  - `tests/rls/feature_flags_rls.test.ts`: Real Postgres RLS tests (using shared fixtures, `describe.skipIf(!databaseUrl)`) verifying cross-tenant isolation on `org_feature_flags` and non-admin/guest denial on writes, plus `guest` denial on `profiles` / `tasks` / `activity_logs` directory access.

---

## 3. Files to Touch / Create

| File | Action | Purpose |
| :--- | :--- | :--- |
| `docs/parity/PHASE-0-PLAN.md` | Create | Phase 0 architecture plan (G1) |
| `docs/parity/GAP-ANALYSIS.md` | Create | Current vs Slack/Atlassian parity inventory |
| `docs/parity/CAPACITY-GATE.md` | Create | Free-tier break-even math & paid upgrade budget |
| `docs/parity/THREAT-MODEL.md` | Create | Security threat model for new surfaces |
| `docs/parity/DATA-MODEL-ERD.md` | Create | Full Mermaid ERD (Phases 1–10) & role confinement |
| `docs/parity/PHASE-0-REPORT.md` | Create | Phase 0 verification report (G11) |
| `supabase/database.sql` | Modify | Add `org_feature_flags`, RLS policies, `guest` role constraint & restrictive RLS |
| `infrastructure/supabase/database.types.ts` | Modify | Add `org_feature_flags` type & `guest` in `UserRole` |
| `middleware.ts` | Modify | Confine `guest` role in `evaluateRoleAccess` |
| `domains/featureFlags/**` | Create | DDS domain (`entities`, `usecases`, `repository`, `api`, `index.ts`) |
| `app/api/v1/org/features/route.ts` | Create | Thin REST handler for org feature flags |
| `app/api/v1/cron/quota-alert/route.ts` | Modify | Add R2 70% check + updated Upstash/Resend 70% thresholds |
| `tests/fixtures/multiTenantFixtures.ts` | Create | Shared 2-org, 4-role (incl. guest) fixtures |
| `tests/domains/feature_flags.test.ts` | Create | Feature flag entity/usecase/controller unit tests |
| `tests/rls/feature_flags_rls.test.ts` | Create | Real-Postgres RLS tests for feature flags & guest role |
| `tests/rls/cross_role_routing.test.ts` | Modify | Add `guest` confinement assertions |
| `docs/01-PRD.md`, `docs/03-ARCHITECTURE.md`, `docs/16-PRIVACY-POLICY.md`, `docs/18-SECURITY-POLICY.md`, `docs/19-TERMS-AND-CONDITIONS-AUP.md`, `README.md` | Modify | Document Phase 0 feature flags, guest role architecture, and roadmap alignment (G10) |

---

## 4. Risks & Mitigations

1. **Guest Role Leakage on Existing Tables**: Adding `'guest'` to `profiles.role` without tightening existing RLS policies (`tasks_select_policy`, `profiles_select_policy`, `teams_select_policy`, `activity_logs_policy`) would let a guest read org-wide tasks, directory profiles, and logs.
   - *Mitigation*: Update existing `SELECT` RLS policies on `profiles`, `teams`, `tasks`, `activity_logs` in `supabase/database.sql` to explicitly exclude `public.current_role() = 'guest'` (guests can only read their own profile; channel/project-scoped access will be granted via explicit membership policies in Phase 5).
2. **Stale TypeScript Types**: Modifying `supabase/database.sql` without updating `infrastructure/supabase/database.types.ts` causes silent type drift.
   - *Mitigation*: Update `database.types.ts` synchronously and run `npx tsc --noEmit` to verify zero errors.
3. **Middleware / `requireAuth` Privilege Fallback**: `requireAuth()` currently falls back to linking an org-less user to the first org in `organizations` (lines 129–149 of `rbacGuard.ts`), and `middleware.ts` treated `!role` as `'employee'`.
   - *Mitigation*: Document this risk in `THREAT-MODEL.md` & `GAP-ANALYSIS.md`, ensure `evaluateRoleAccess` confines `'guest'` to `/guest/*` and never leaks `/admin/*`, `/manager/*`, or `/employee/*`, and keep `guest` invite creation disabled until Phase 5.
4. **Local Postgres / Playwright Availability**: Local sandbox lacks Docker/PostgreSQL and Playwright browser binaries.
   - *Mitigation*: Write real-Postgres RLS tests compatible with CI's PostgreSQL 15 service (`tests/rls/feature_flags_rls.test.ts` using `DATABASE_URL`), verify all unit/domain/controller tests locally, and honestly report any skipped real-DB / Playwright runs in `docs/parity/PHASE-0-REPORT.md` per G11.
