# Phase 2 Report — Search & Advanced Filters (Global FTS + TQL + Saved Filters + `Cmd/Ctrl+K`)

**Date:** 2026-12-03  
**Phase:** Phase 2 — Search & Advanced Filters  
**Feature Flag:** `advanced_search` (per-organization, default `false` / OFF)  
**Plan Reference:** [`docs/parity/PHASE-2-PLAN.md`](./PHASE-2-PLAN.md)

---

## 1. Summary of Implemented Capabilities

1. **Full-Text Search Vectors (`supabase/database.sql`, `supabase/migrations/20261203_phase2_search.sql`):**
   - Added generated `tsvector` columns + GIN indexes on `tasks` (`issue_key`, `title`, `description`), `task_comments` (`body`), `task_attachments` (`file_name`), and `projects` (`key`, `name`, `description`).
   - Added `saved_filters`, `filter_subscriptions`, and `recent_searches` tables with `org_id NOT NULL`, indexes, `deleted_at` soft delete, and strict RLS policies.
   - Regenerated `infrastructure/supabase/database.types.ts`.
2. **TQL (TASQ Query Language) Parser & Safe Evaluator (`domains/search/entities/TqlParser.ts`):**
   - Supports `AND`, `OR`, `NOT`, parentheses `(...)`, quoted strings, `=`, `!=`, `~`, `IN (...)`, `NOT IN (...)`, `<`, `<=`, `>`, `>=`, `me()`, and relative dates (`-7d`, `+7d`, `today`, `now`).
   - Strictly whitelists 12 fields (`status`, `priority`, `type`, `project`, `assignee`, `sprint`, `label`, `points`, `due`, `created`, `text`, `key`) and bounds query length (`1000`), AST depth (`10`), and clauses (`25`) with zero raw SQL interpolation.
3. **Search DDS Domain & APIs (`domains/search/`, `app/api/v1/search/**`, `app/api/v1/cron/filter-subscriptions`):**
   - `GET /api/v1/search`: Unified FTS (`websearch_to_tsquery` + fallback prefix match) or TQL query execution, guest denial, Upstash rate limiting (`60/min`), recent search recording (capped at 15).
   - `GET/POST/DELETE /api/v1/search/filters`: Personal, Quick, and Admin/Manager-shared filters.
   - `GET/POST/DELETE /api/v1/search/subscriptions`: Daily/weekly filter email subscriptions (capped at 5 per user).
   - `GET /api/v1/cron/filter-subscriptions`: `CRON_SECRET` (`crypto.timingSafeEqual`) digest job using `sendEmail`.
4. **Dynamic `Cmd/Ctrl+K` Command Palette & Filter Builder UI (`components/search/`, `/[role]/search`):**
   - Added `Cmd/Ctrl+K` trigger and dynamic modal (`next/dynamic({ ssr: false })`) in `DashboardHeader.tsx`.
   - Added `/admin/search`, `/manager/search`, and `/employee/search` workspaces with TQL bar, Visual Filter Builder, Quick Filter chips, Saved/Shared Filters, Filter Subscriptions, and Recent Searches.

---

## 2. Verification Results (Raw Observed Outputs)

### TypeScript (`npx tsc --noEmit`) & ESLint (`npm run lint`)
- **Result:** Exit code `0` (0 TypeScript errors, 0 ESLint errors/warnings).

### Vitest (`npm test`)
```text
 Test Files  14 passed | 3 skipped (17)
      Tests  120 passed | 12 skipped (132)
   Start at  18:13:31
   Duration  3.03s (transform 9.27s, setup 0ms, import 14.93s, tests 990ms, environment 4ms)
```
- Skipped files/tests (`feature_flags_rls.test.ts`, `phase1_work_management_rls.test.ts`, `phase2_search_rls.test.ts`, and 2 tests in `multi_tenant_isolation.test.ts`) require `DATABASE_URL` pointing to a live PostgreSQL instance (not installed locally in this sandbox).

### Playwright (`npx playwright test`)
- Executed `2` specs (`phase1_projects.spec.ts`, `phase2_search.spec.ts`), both skipped because `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD` were unset.

### Production Build & Bundle Sizes (`npm run build`)
- **Result:** Exit code `0`, 51 routes compiled cleanly.
- **Dashboard First-Load JS:**
  - `/admin/dashboard`: `402 kB` (`+1 kB` vs Phase 1 `401 kB`)
  - `/manager/dashboard`: `398 kB` (`0 kB` delta vs Phase 1 `398 kB`)
  - `/employee/dashboard`: `374 kB` (`0 kB` delta vs Phase 1 `374 kB`)
  - `/[role]/search`: `195 kB`

---

## 3. Honest Gaps / Action Required in Supabase

1. **Remote Supabase Schema Application Required:** Because local `.env.local` has no `DATABASE_URL` / `psql` / Supabase CLI access token, the Phase 0 + Phase 1 + Phase 2 SQL migrations have not yet been applied to remote Supabase project `aifmumudpbnovfyslwuj` (causing `Could not find the table 'public.org_feature_flags' in the schema cache`). Run both idempotent SQL files in the Supabase SQL Editor:
   - `supabase/migrations/20261203_phase0_phase1_parity.sql`
   - `supabase/migrations/20261203_phase2_search.sql`
2. **Live Postgres RLS & E2E:** `tests/rls/phase2_search_rls.test.ts` and `tests/e2e/phase2_search.spec.ts` await CI Postgres / live test credentials.

---

**STOPPING HERE FOR PHASE 2 REVIEW.** Ready for your review before starting Phase 3.
