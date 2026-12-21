# Phase 0 — Discovery, Capacity Gate, Roadmap & Foundations Report

**Phase:** Phase 0 (Discovery, Capacity Gate, Threat Model, ERD, Feature Flags & Shared Fixtures)  
**Date:** 2026-12-03  
**Status:** Phase 0 deliverables implemented and verified locally; **STOPPING HERE** at the Capacity Gate before Phase 1 as instructed.

---

## 1. Deliverables Produced

1. **`docs/parity/PHASE-0-PLAN.md`**: Reuse inventory, new component design, file list, schema changes, and risks.
2. **`docs/parity/GAP-ANALYSIS.md`**: Feature-by-feature inventory vs. Slack & Atlassian (Jira, Confluence, Trello, JSM) parity scope plus verified technical debt findings (`groqClient.ts` deprecated `llama-3.3-70b-versatile` model & demo fallback, `dashboardRepository.ts` / `activityRepository.ts` admin fallbacks, `teamVelocityDays` timestamp drift, stale `quota-alert` limits).
3. **`docs/parity/CAPACITY-GATE.md`**: Quantitative free-tier break-even analysis and monthly paid upgrade roadmap.
   - **Key Break-Even Summary:**
     - **Render Free (`512 MB / 0.1 vCPU / 15m sleep`):** breaks at **1–15 concurrent users** (immediate breakage for incoming webhooks / Slack `<3s` slash-command SLA). Upgrade: Starter (`$7/mo`) or Standard (`$25/mo`).
     - **Groq Free (`8,000 TPM / 200,000 TPD`):** breaks at **~20–25 DAU** (or **4 concurrent 2k-token calls/min**). Upgrade: Developer PAYG (~`$5–$15/mo`).
     - **Resend Free (`100/day`, `3,000/mo`):** breaks at **~25–40 DAU** (or Monday digest bursts). Upgrade: Pro (`$20/mo`).
     - **Supabase Realtime Messages (`2M/mo`):** breaks at **~45 DAU** (~30 DAU if Yjs docs heavily active; ~44.4k fan-out messages/DAU/mo). Upgrade: Pro (`$25/mo` base + `$2.50/1M` extra msgs + `$10/1k` peak connections).
     - **Upstash Redis (`500k cmds/mo`):** breaks at **~110 DAU** (~4.45k cmds/DAU/mo). Upgrade: PAYG (`$0.20/100k`) or Fixed (`$10/mo`).
     - **Supabase Realtime Connections (`200 peak`):** breaks at **~145 concurrent users**.
     - **Cloudflare R2 (`10 GB/mo`):** breaks at **~285 DAU (month 1)** / **~95 DAU (over 3 months)**. Upgrade: `$0.015/GB-mo`.
     - **Supabase Postgres DB (`500 MB`):** breaks at **~200 DAU (12 mos)** or **~50 DAU** once `pgvector` HNSW indexes exist.
     - **Cloudflare Realtime TURN (`1,000 GB/mo`):** breaks at **~300–400 active huddle users**. Upgrade: `$0.05/GB`.
4. **`docs/parity/THREAT-MODEL.md`**: Threat analysis across Chat & Guests (including why cross-org tenant bridging was NOT built), Public API Keys, Outgoing Webhooks/SSRF, OAuth Integrations, Rich-Text Docs/XSS, and Ephemeral Audio/Video Huddles & Clips.
5. **`docs/parity/DATA-MODEL-ERD.md`**: Unified Mermaid ERD across Phases 0–10 and formal confirmation of `admin`/`manager`/`employee` preservation + restricted 4th `guest` role confinement.
6. **Per-Org Feature Flag Mechanism (G8):**
   - `supabase/database.sql`: `public.org_feature_flags` table + indexes + RLS policies + `guest` role constraint & restrictive RLS policies.
   - `infrastructure/supabase/database.types.ts`: Added `org_feature_flags` table types and `"guest"` to `UserRole`.
   - `domains/featureFlags/`: Complete DDS domain (`entities/FeatureFlag.ts`, `repository/featureFlagRepository.ts`, `usecases/listOrgFeatureFlags.ts`, `usecases/isOrgFeatureEnabled.ts`, `usecases/updateOrgFeatureFlag.ts`, `api/featureFlagController.ts`, `index.ts`). All 17 module flags default `false`.
   - `app/api/v1/org/features/route.ts`: Thin `GET` / `PATCH` handler with `Cache-Control: private, no-cache, no-store, must-revalidate` and `Idempotency-Key` support.
7. **Quota-Alert Cron Update (G6):** `app/api/v1/cron/quota-alert/route.ts`, `infrastructure/redis/redisClient.ts`, `infrastructure/email/resendClient.ts`, `infrastructure/storage/r2Storage.ts` updated to monitor Upstash (`500k/mo` + daily pacing), Resend (`100/day` + `3k/mo`), Supabase DB (`500MB`), and Cloudflare R2 (`10GB`) at **70% thresholds**.
8. **Shared Test Fixtures & Tests:**
   - `tests/fixtures/multiTenantFixtures.ts`: Two isolated orgs (`alpha`, `beta`), all 4 roles (`admin`, `manager`, `employee`, `guest`), two teams, `RequestContext` builders, and real-Postgres JWT/seed helpers.
   - `tests/domains/feature_flags.test.ts`: Unit, RBAC, IDOR, idempotency, and Zod `.strict()` tests.
   - `tests/rls/cross_role_routing.test.ts`: Added `guest` confinement and unknown-role fail-closed assertions.
   - `tests/rls/feature_flags_rls.test.ts`: Real-Postgres RLS negative tests for cross-tenant flags and `guest` confinement.
   - `tests/integration/quota_alert_cron.test.ts`: Cron auth and 70% threshold alert tests across all 4 quotas.
9. **Docs & Legal Updates (G10):** Updated `README.md`, `docs/01-PRD.md`, `docs/03-ARCHITECTURE.md`, `docs/16-PRIVACY-POLICY.md`, `docs/18-SECURITY-POLICY.md`, and `docs/19-TERMS-AND-CONDITIONS-AUP.md`.

---

## 2. Security-Relevant Diffs

### 2.1 `middleware.ts` — 4-Way Role Confinement (`guest` confined to `/guest/*`, fail-closed on unknown roles)

```diff
-export type UserRole = "admin" | "manager" | "employee";
+export type UserRole = "admin" | "manager" | "employee" | "guest";

 export function evaluateRoleAccess(
   role: UserRole | string,
   pathname: string
 ): string | null {
   const isAdminRoute = pathname.startsWith("/admin");
   const isManagerRoute = pathname.startsWith("/manager");
   const isEmployeeRoute = pathname.startsWith("/employee");
+  const isGuestRoute = pathname.startsWith("/guest");

-  if (!isAdminRoute && !isManagerRoute && !isEmployeeRoute) {
+  if (!isAdminRoute && !isManagerRoute && !isEmployeeRoute && !isGuestRoute) {
     return null;
   }

   if (role === "admin") {
-    if (isManagerRoute || isEmployeeRoute) {
+    if (isManagerRoute || isEmployeeRoute || isGuestRoute) {
       return "/admin/dashboard";
     }
     return null;
   }

   if (role === "manager") {
-    if (isAdminRoute || isEmployeeRoute) {
+    if (isAdminRoute || isEmployeeRoute || isGuestRoute) {
       return "/manager/dashboard";
     }
     return null;
   }

+  if (role === "guest") {
+    if (isAdminRoute || isManagerRoute || isEmployeeRoute) {
+      return "/guest/dashboard";
+    }
+    return null;
+  }

   if (role === "employee" || !role) {
-    if (isAdminRoute || isManagerRoute) {
+    if (isAdminRoute || isManagerRoute || isGuestRoute) {
       return "/employee/dashboard";
     }
     return null;
   }

-  return null;
+  // Fail closed on unrecognized role values
+  return "/login";
 }
```

### 2.2 `shared/middleware/rbacGuard.ts` — Prevent `guest` Org Auto-Heal

```diff
-  if (!orgId) {
-    // If role is verified but org_id is unassigned, link to primary organization
+  if (!orgId && role !== "guest") {
+    // If role is verified (non-guest) but org_id is unassigned, link to primary organization
```

### 2.3 `supabase/database.sql` — `org_feature_flags` RLS & `guest` Confinement Policies

```sql
create table if not exists public.org_feature_flags (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  flag_key text not null,
  enabled boolean not null default false,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint org_feature_flags_org_key_unique unique (org_id, flag_key)
);

alter table public.org_feature_flags enable row level security;

create policy "org_feature_flags_select_policy"
on public.org_feature_flags for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');

create policy "org_feature_flags_insert_policy"
on public.org_feature_flags for insert to authenticated
with check (org_id = public.current_org_id() and public.current_role() = 'admin');

create policy "org_feature_flags_update_policy"
on public.org_feature_flags for update to authenticated
using (org_id = public.current_org_id() and public.current_role() = 'admin')
with check (org_id = public.current_org_id() and public.current_role() = 'admin');

create policy "org_feature_flags_delete_policy"
on public.org_feature_flags for delete to authenticated
using (org_id = public.current_org_id() and public.current_role() = 'admin');
```

Plus `guest` exclusions added to `organizations_select_policy`, `profiles_select_policy` (own row only), `teams_select_policy`, `tasks_select_policy`, `tasks_insert_policy`, `tasks_update_policy`, `activity_logs_policy`, `activity_logs_insert_policy`, and `profiles_update_policy` `WITH CHECK` preventing self-modification of `role` or `org_id`.

### 2.4 `domains/featureFlags/api/featureFlagController.ts` & `app/api/v1/org/features/route.ts`

- `GET /api/v1/org/features`: `requireRole(["admin", "manager", "employee"])` (denies `guest`), Upstash rate limit (`120/min`), explicit `targetOrgId !== auth.orgId` check, `Cache-Control: private, no-cache, no-store, must-revalidate`.
- `PATCH /api/v1/org/features`: `requireRole(["admin"])`, Upstash rate limit (`60/min`), Zod `.strict()` schema (`flagKey`, `enabled`, optional `orgId`), `Idempotency-Key` support via `acquireIdempotencyKey`, usecase-level no-op idempotency (no DB write / no activity log on unchanged value), `recordActivityLogUseCase` on mutation.

---

## 3. Raw Command Outputs (Post-Final Edit)

### 3.1 TypeScript Check (`npx tsc --noEmit`)

```text
$ npx tsc --noEmit && echo "TSC_EXIT_0"
TSC_EXIT_0
```

### 3.2 ESLint (`npm run lint`)

```text
> tasq-one@0.1.0 lint
> eslint . --ext .ts,.tsx

(exited with code 0, 0 errors, 0 warnings)
```

### 3.3 Vitest Test Suite (`npm test`)

```text
> tasq-one@0.1.0 test
> vitest run

 RUN  v4.1.11 /home/kali/Music/Saas-T1-main

 ↓ tests/rls/feature_flags_rls.test.ts (4 tests | 4 skipped)
 ✓ tests/integration/r2_cleanup_cron.test.ts (3 tests) 23ms
 ✓ tests/rls/cross_role_routing.test.ts (23 tests) 29ms
 ✓ tests/domains/task_business_rules.test.ts (4 tests) 14ms
 ✓ tests/integration/auth_rate_limiting.test.ts (12 tests) 31ms
 ✓ tests/integration/services.test.ts (11 tests) 62ms
 ✓ tests/integration/quota_alert_cron.test.ts (2 tests) 125ms
 ✓ tests/domains/hierarchy_visibility.test.ts (7 tests) 55ms
 ✓ tests/integration/manager_idor_api.test.ts (2 tests) 15ms
 ✓ tests/rls/multi_tenant_isolation.test.ts (12 tests | 2 skipped) 49ms
 ✓ tests/integration/logout_redirect.test.ts (3 tests) 6ms
 ✓ tests/domains/feature_flags.test.ts (9 tests)
 ✓ tests/domains/task_reallocation_and_deletion.test.ts (14 tests)

 Test Files  12 passed | 1 skipped (13)
      Tests  100 passed | 6 skipped (106)
   Start at  16:24:53
   Duration  1.41s (transform 4.44s, setup 0ms, import 7.34s, tests 476ms, environment 2ms)
```

### 3.4 Next.js Production Build (`npm run build`)

```text
> tasq-one@0.1.0 build
> next build

   ▲ Next.js 15.5.25
 ✓ Compiled successfully in 16.5s
 ✓ Linting and checking validity of types
 ✓ Generating static pages (45/45)
 ✓ Collecting build traces
 ✓ Finalizing page optimization

Route (app)                                 Size  First Load JS
├ ○ /admin/dashboard                     10.7 kB         401 kB
├ ○ /manager/dashboard                    7.5 kB         397 kB
├ ○ /employee/dashboard                  10.2 kB         374 kB
├ ƒ /api/v1/org/features                   424 B         182 kB
├ ƒ /api/v1/cron/quota-alert               425 B         182 kB
+ First Load JS shared by all             182 kB
ƒ Middleware                              162 kB
```
*(Dashboard First-Load JS sizes are unchanged from baseline: Admin 401 kB, Manager 397 kB, Employee 374 kB.)*

### 3.5 Playwright E2E
Not executed in Phase 0 (see Section 4 below).

---

## 4. Honest List of What Is NOT Done

1. **Real PostgreSQL RLS Execution Locally:** The 6 real-Postgres RLS tests (`2` in `tests/rls/multi_tenant_isolation.test.ts` and `4` in `tests/rls/feature_flags_rls.test.ts`) were **skipped** in this environment because `DATABASE_URL` is unset and no local PostgreSQL or Docker daemon is installed in this sandbox. They require execution in CI (`.github/workflows/pr-check.yml` with `postgres:15-alpine`) or against a local Postgres instance.
2. **Playwright E2E Suite:** `@playwright/test` is not installed in `package.json` and no browser E2E suite was created or run in Phase 0 (Phase 0 adds no feature UI; Playwright setup and E2E journey tests will be added when Phase 1 feature UI ships).
3. **`/guest/dashboard` UI Route:** Route confinement for `guest` in `middleware.ts` is in place, but the `/guest/dashboard` page and guest invite flow are intentionally deferred to Phase 5 (`guest_access` feature flag).
4. **Existing Technical Debt Left Untouched (Out of Phase 0 Feature Scope):**
   - `infrastructure/ai/groqClient.ts` still references deprecated `llama-3.3-70b-versatile` and `getDemoCompletion()` fallbacks (targeted for Phase 9 / explicit pre-AI hardening).
   - `shared/middleware/rbacGuard.ts` still retains legacy org auto-heal for non-guest roles without `org_id`.
   - `dashboardRepository.ts`, `taskRepository.ts`, and `activityRepository.ts` still retain legacy `createAdminClient()` fallback reads.
   - Local Node runtime is `v20.20.2` while `package.json` specifies `>=22.0.0`.
   - `supabase/database.sql` line 1031 has a pre-existing `AS $$$` delimiter on `get_db_size()` which should be verified against `psql` in CI (`AS $$`).

---

## 5. Capacity Gate Stop Notice

Per Phase 0 instructions, work stops here for review of `GAP-ANALYSIS.md`, `CAPACITY-GATE.md`, `THREAT-MODEL.md`, `DATA-MODEL-ERD.md`, and the Phase 0 feature-flag & test-fixture foundation before beginning Phase 1.
