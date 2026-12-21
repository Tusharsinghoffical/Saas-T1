# Phase 10 Implementation Plan — Service Desk, Notification Preferences, Mobile & i18n

**Feature Flags:** `service_desk`, `i18n_hi` (both default `false` in `domains/featureFlags/entities/FeatureFlag.ts`).

---

## 1. Existing Infrastructure & Reuse (G1)
- **Feature Flags:** `assertOrgFeatureEnabledUseCase(context, "service_desk" | "i18n_hi")`.
- **Notifications & PWA:** Build on existing `domains/notifications/`, `public/manifest.json`, and `public/sw.js`.
- **RBAC & Security:** `requireRole`, `handleAuthError`, `checkIdempotencyHeader`, `jsonNoCache`, `checkRateLimit`, Zod `.strict()`, `recordActivityLogUseCase`.

---

## 2. Database Schema (G3)
Migration: `supabase/migrations/20261203_phase10_service_desk_platform.sql` (plus `supabase/database.sql` & `infrastructure/supabase/database.types.ts`):
1. `service_queues` (`id`, `org_id NOT NULL`, `project_id`, `name`, `sla_policy_json`, `canned_responses_json`, `deleted_at`)
2. `service_requests` (`id`, `org_id NOT NULL`, `queue_id`, `task_id`, `requester_id`, `subject`, `description`, `priority`, `status`, `sla_due_at`, `breached_at`, `deleted_at`)
3. `service_request_comments` (`id`, `org_id NOT NULL`, `request_id`, `author_id`, `body`, `is_internal`) — RLS hides `is_internal = true` from requesters/guests.
4. `notification_preferences` (`user_id PK`, `org_id NOT NULL`, `digest_frequency`, `quiet_hours_start`, `quiet_hours_end`, `web_push_subscription`, `preferred_locale`, `updated_at`).

---

## 3. Domain & APIs (G2, G4)
- `domains/serviceDesk/` (`entities/SlaPolicy.ts`, `repository/serviceDeskRepository.ts`, `usecases/serviceDeskUsecases.ts`, `api/serviceDeskController.ts`).
- `app/api/v1/service-desk/{queues,requests,comments}/route.ts`.
- `app/api/v1/notifications/preferences/route.ts` (digest frequency, quiet hours, Web Push subscription, EN/HI locale).
- `shared/i18n/translations.ts` (`en` + `hi` dictionary) and `capacitor.config.ts`.

---

## 4. UI (G7)
- `components/serviceDesk/ServiceDeskWorkspace.tsx` (`next/dynamic` `ssr: false` on `/admin/service-desk`, `/manager/service-desk`, `/employee/service-desk`) + `"Service Desk"` sidebar link.
