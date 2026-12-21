# Phase 3 Plan — Reporting, KPIs & Analytics

**Feature Flag:** `analytics_reports` (per-organization, default `false` / OFF)  
**Target:** Fix `teamVelocityDays` to use real `completed_at`; add `task_status_history` for flow metrics; build Agile Reports (Burndown, Burnup, Velocity, CFD, Sprint/Release/Epic), Flow Metrics (Cycle Time, Lead Time, Throughput, WIP, Aging, Reopen Rate), People & Workload Utilization, Custom Report Builder + CSV Export, and Scheduled Report Email Digests.

---

## 1. Reuse Inventory (G1)
- **RBAC & Feature Gate:** `requireRole`, `handleAuthError`, `assertOrgFeatureEnabledUseCase(context, "analytics_reports")`.
- **HTTP & Audit:** `jsonNoCache`, `checkIdempotencyHeader`, `recordActivityLogUseCase`, `checkRateLimit`, `sendEmail`.
- **Existing Dashboards:** `getAdminDashboard.ts` & `getManagerDashboard.ts` (`teamVelocityDays` KPI fixed to prefer `completed_at` over `updated_at`, plus shared helper to eliminate duplication).

---

## 2. Database Schema & Types (G3)
1. `task_status_history` (`id`, `org_id NOT NULL`, `task_id`, `from_status`, `to_status`, `changed_by`, `changed_at`) + Postgres trigger `trg_tasks_record_status_history` on `tasks` INSERT/UPDATE OF `status` so all status transitions (from Kanban, API, bulk edit, or SQL) are automatically logged!
2. `analytics_reports` (`id`, `org_id NOT NULL`, `user_id`, `name`, `report_type`, `config jsonb`, `is_shared`, `created_at`, `updated_at`, `deleted_at`)
3. `report_schedules` (`id`, `org_id NOT NULL`, `report_id`, `user_id`, `frequency` (`daily` | `weekly` | `monthly`), `is_active`, `last_sent_at`, `next_run_at`, `created_at`, `deleted_at`)
- RLS enabled on all 3 tables with strict `org_id` + `current_role() <> 'guest'` isolation.

---

## 3. DDS Domain (`domains/reports/`) (G2, G4)
- **Entities (`domains/reports/entities/AnalyticsMetrics.ts`):** Pure calculation functions:
  - `computeBurndownSeries`, `computeBurnupSeries`, `computeVelocitySeries`, `computeCfdSeries`
  - `computeFlowMetrics` (cycle time, lead time, throughput, WIP, aging tasks, reopen rate from `task_status_history`)
  - `computeWorkloadUtilization` (active tasks & story points per assignee)
  - `runCustomReportAggregation` & `formatReportCsv` (safe groupBy/metric aggregation + CSV formula-injection escaping)
- **Repository (`domains/reports/repository/reportRepository.ts`):** Tenant-scoped queries for tasks, sprints, status history, assignees, saved custom reports, and report schedules.
- **Usecases (`domains/reports/usecases/reportUsecases.ts`):** Enforces `analytics_reports` flag, `guest` denial, manager team-scope isolation where `teamId` is passed, and scheduled email digest delivery (`runDueReportSchedulesUseCase`).
- **Controller (`domains/reports/api/reportController.ts`):** Zod `.strict()` validation + Upstash rate limiting.

---

## 4. API Routes & Dynamic UI (G7)
- **API Routes:**
  - `GET /api/v1/reports/agile`
  - `GET /api/v1/reports/flow`
  - `GET / POST / DELETE /api/v1/reports/custom`
  - `GET / POST / DELETE /api/v1/reports/schedules`
  - `GET /api/v1/cron/report-schedules` (`CRON_SECRET` verified with `crypto.timingSafeEqual`)
- **UI:**
  - `components/reports/ReportsWorkspace.tsx` (dynamically loaded SVG charts for Burndown, Burnup, Velocity, CFD, Cycle/Lead Time, Workload, Custom Report Builder, CSV Export, Scheduled Reports) + `/admin/reports`, `/manager/reports`, `/employee/reports`.
