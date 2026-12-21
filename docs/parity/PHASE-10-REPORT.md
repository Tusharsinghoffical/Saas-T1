# Phase 10 Report — Service Desk, Notification Preferences, Mobile & i18n

## 1. Summary of Implemented Capabilities

Phase 10 completes the Slack & Atlassian parity roadmap with **Service Desk & SLA Portal** (`service_desk`, default OFF), **Notification Preferences & Quiet Hours**, **Mobile Capacitor Configuration**, and **English + Hindi Localization** (`i18n_hi`, default OFF):

- **Database & RLS (`supabase/migrations/20261203_phase10_service_desk_platform.sql`, `supabase/database.sql`, `infrastructure/supabase/database.types.ts`):**
  - Added 4 tenant-isolated tables with `org_id NOT NULL`, RLS policies, and indexes:
    - `service_queues` (`name`, `sla_policy_json`, `canned_responses_json`, `deleted_at`)
    - `service_requests` (`queue_id`, `requester_id`, `subject`, `description`, `priority`, `status`, `sla_due_at`, `breached_at`, `deleted_at`)
    - `service_request_comments` (`request_id`, `author_id`, `body`, `is_internal`) — RLS enforces `is_internal = false` for non-agent requesters and guests.
    - `notification_preferences` (`digest_frequency`, `quiet_hours_start`, `quiet_hours_end`, `web_push_subscription`, `preferred_locale`).
- **Domain Layer (`domains/serviceDesk/`):**
  - `entities/SlaPolicy.ts`: `computeSlaDueAt`, `isSlaBreached`, `canSeeInternalComment`, `isWithinQuietHours` (with overnight wrap support).
  - `repository/serviceDeskRepository.ts`: `SupabaseServiceDeskRepository`.
  - `usecases/serviceDeskUsecases.ts`: `createServiceQueueUseCase`, `submitServiceRequestUseCase`, `addServiceRequestCommentUseCase`, `listServiceRequestCommentsUseCase`.
  - `api/serviceDeskController.ts`: `assertOrgFeatureEnabledUseCase(context, "service_desk")`, `requireRole`, Upstash rate limiting, Zod `.strict()`.
- **API Routes:**
  - `app/api/v1/service-desk/{queues,requests,comments}/route.ts`
  - `app/api/v1/notifications/preferences/route.ts` (`GET`, `PUT`, enforcing `i18n_hi` flag when selecting `"hi"`).
- **Platform, i18n & UI:**
  - `shared/i18n/translations.ts`: English (`en`) and Hindi (`hi`) translation dictionary + `t(locale, key)` helper.
  - `capacitor.config.ts`: Capacitor wrapper configuration for Android/iOS distribution of the PWA.
  - `components/serviceDesk/ServiceDeskWorkspace.tsx` (`next/dynamic` `ssr: false` at `/admin/service-desk`, `/manager/service-desk`, `/employee/service-desk`) + `"Service Desk"` sidebar links.
- **Docs & Legal (G10):**
  - Updated `README.md`, `docs/01-PRD.md`, `docs/03-ARCHITECTURE.md`, `docs/16-PRIVACY-POLICY.md`, `docs/18-SECURITY-POLICY.md`, and `docs/19-TERMS-AND-CONDITIONS-AUP.md`.

---

## 2. Verification Results (Raw Outputs)

- **TypeScript (`npx tsc --noEmit`):** Exited `0` (0 errors).
- **ESLint (`npm run lint`):** Exited `0` (0 errors, 0 warnings).
- **Vitest (`npm test`):**
  ```text
  Test Files  22 passed | 11 skipped (33)
       Tests  153 passed | 26 skipped (179)
  ```
  - `tests/domains/service_desk_platform.test.ts`: 4/4 passed (SLA due-time/breach logic, quiet-hours overnight wrap, EN/HI i18n, employee/requester RBAC denials).
  - `tests/rls/phase10_service_desk_rls.test.ts`: 1 skipped (requires `DATABASE_URL` live Postgres).
- **Playwright (`npx playwright test`):**
  ```text
  10 skipped
  ```
  - `tests/e2e/phase10_service_desk.spec.ts`: skipped in sandbox (requires `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`).
- **Production Build (`rm -rf .next && npm run build`):** Exited `0`.
  - `/admin/dashboard`: `10.7 kB` (`402 kB` First Load JS)
  - `/manager/dashboard`: `7.55 kB` (`399 kB` First Load JS)
  - `/employee/dashboard`: `10.2 kB` (`375 kB` First Load JS)
  - `/admin/service-desk`, `/manager/service-desk`, `/employee/service-desk`: `1.46-1.47 kB` (`184 kB` First Load JS)
  - `/api/v1/service-desk/{queues,requests,comments}` & `/api/v1/notifications/preferences`: `573-575 B` (`183 kB` First Load JS)

---

## 3. Honest List of What Is NOT Done

1. **Remote Supabase Migration Execution:** `supabase/migrations/20261203_phase10_service_desk_platform.sql` (and Phases 0–9 migrations if not yet run) must be applied to the remote Supabase project.
2. **Live Postgres RLS & Playwright E2E:** `tests/rls/phase10_service_desk_rls.test.ts` (and the 10 earlier RLS files) and `tests/e2e/phase10_service_desk.spec.ts` skipped in sandbox without `DATABASE_URL` and `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD`.
3. **Native Mobile Builds & Automated `axe` WCAG Runner:** `capacitor.config.ts` provides the Capacitor wrapper config; native Android/iOS builds (`npx cap add android/ios`) and `@axe-core/playwright` CI runs require the mobile/browser CI environment.
