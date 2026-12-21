# Phase 1 — Work Management Parity (Jira / Trello) Plan

**Status:** Planned (Phase 1 — Work Management Parity)  
**Date:** 2026-12-03  
**Feature Flag:** `work_management_v2` (per-org DB flag, default `false` / OFF)  
**Architecture Standard:** DDS (`entities` / `usecases` / `repository` / `api`) + PostgreSQL RLS + Upstash Redis + `next/dynamic`

---

## 1. What Already Exists & Can Be Reused

Based on direct inspection of the codebase:
- **Feature Flag Gate (`domains/featureFlags/`):** `assertOrgFeatureEnabledUseCase(auth, "work_management_v2")` and `isOrgFeatureEnabledUseCase` (default `false`, fail-closed).
- **RBAC & Tenant Context (`shared/middleware/rbacGuard.ts`):** `requireAuth()`, `requireRole()`, `handleAuthError()`.
- **Task Domain (`domains/tasks/`):**
  - `entities/Task.ts`: `Task`, `canUserReassignTask`, `canUserDeleteTask`, `canEmployeeUpdateTask`, `validateDependencyPrerequisites`.
  - `usecases/createTask.ts`, `updateTask.ts`, `deleteTask.ts` (manager team-scope IDOR check), `reassignTask.ts` (manager team-scope IDOR check), `getTaskById.ts`, `listTasks.ts`.
  - `repository/taskRepository.ts`: `tasks`, `task_assignees`, `task_dependencies`, `task_subtasks` (checklists), `task_reassignments`, `task_comments`, `task_attachments`.
- **Activity & Cache (`domains/activity/`, `infrastructure/redis/redisClient.ts`):** `recordActivityLogUseCase`, `invalidateOrgDashboardCache`, `checkRateLimit`, `acquireIdempotencyKey`.
- **Realtime (`lib/supabase/useRealtimeTasks.ts`):** `postgres_changes` listener scoped by `org_id` on `tasks`.
- **UI Components (`components/kanban/KanbanBoard.tsx`, `components/tasks/TaskFormModal.tsx`, `components/tasks/TaskDetail.tsx`):** Reusable board, task modal, and detail modal.
- **Shared Test Fixtures (`tests/fixtures/multiTenantFixtures.ts`):** 2 orgs (`alpha`, `beta`), 4 roles (`admin`, `manager`, `employee`, `guest`), `runAsJwtContext`.

---

## 2. What Is New in Phase 1

### 2.1 Database Tables & Columns (`supabase/database.sql` + `infrastructure/supabase/database.types.ts`)
All new tables include `org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE`, RLS enabled with tenant-isolation policies (and `guest` confinement), composite `(org_id, ...)` indexes, and `deleted_at timestamptz` where user-deletable:
1. `public.projects` — Container with `key` (2–10 uppercase alphanumeric), `name`, `description`, `team_id`, `lead_user_id`, `default_workflow_id`, `next_issue_number`, `deleted_at`.
2. `public.project_members` — `(project_id, user_id, org_id, project_role)`.
3. `public.workflows`, `public.workflow_statuses` (`category: 'todo' | 'in_progress' | 'done'`), `public.workflow_transitions` (`required_fields`, `allowed_roles`).
4. `public.sprints` — `(project_id, name, goal, state: 'planned' | 'active' | 'completed', capacity_points, start_date, end_date, completed_at, deleted_at)`.
5. `public.tasks` additive columns — `project_id`, `sprint_id`, `parent_task_id`, `issue_key`, `issue_type` (`epic | story | task | bug | subtask`), `workflow_status_id`, `story_points`, `original_estimate_minutes`, `remaining_estimate_minutes`, `time_spent_minutes`, `backlog_rank`, `start_date`, `completed_at`, `component_id`, `release_id`, `template_id`.
6. `public.task_links` — Typed links (`blocks`, `relates_to`, `duplicates`) with `is_blocked_by` inverse view and DFS cycle detection across `task_links` + `task_dependencies`.
7. `public.task_work_logs` — Time tracking logs per task (`minutes_spent`, `note`, `logged_at`, `deleted_at`) updating task `time_spent_minutes`.
8. `public.custom_field_definitions` & `public.custom_field_values` — Supports `text`, `long_text`, `number`, `currency`, `date`, `dropdown`, `multi_select`, `checkbox`, `user`, `url`, and `formula` (safe arithmetic AST evaluator, zero code execution).
9. `public.project_views` — Saved view configurations (`board`, `list`, `calendar`, `timeline`) per user/project (personal or shared).
10. `public.labels`, `public.task_labels`, `public.project_components`, `public.project_releases`, `public.task_watchers`, `public.task_templates`, `public.recurring_task_rules`.

### 2.2 New DDS Domains (`domains/`)
1. **`domains/projects/`**:
   - `entities/Project.ts`, `Workflow.ts`, `CustomField.ts` (including safe recursive-descent arithmetic formula parser/evaluator), `ProjectMetadata.ts` (labels, components, releases, templates, recurring rules, CSV/Jira/Trello import parser).
   - `usecases/`: Project CRUD + atomic issue key assignment, workflow/transition validation, custom field CRUD + formula evaluation, metadata CRUD, recurring task execution, dry-run/commit importers.
   - `repository/projectRepository.ts`
   - `api/projectController.ts`
2. **`domains/sprints/`**:
   - `entities/Sprint.ts`: Lifecycle state transitions, capacity metrics, unfinished work carry-over rules, backlog midpoint ranking.
   - `usecases/`: Create/list/start/complete sprint, carry over incomplete issues, reorder backlog.
   - `repository/sprintRepository.ts`
   - `api/sprintController.ts`
3. **`domains/views/`**:
   - `entities/ProjectView.ts`: Saved view config schema (sort, group-by, visible columns, filters).
   - `usecases/`: List, save, delete views.
   - `repository/viewRepository.ts`
   - `api/viewController.ts`
4. **`domains/tasks/` Extensions**:
   - `entities/Task.ts`: `validateNoBlockingCycle` (pure DFS graph cycle check), `computeHierarchyProgressRollup`, `computeTimeRollup`, `validateIssueHierarchy`.
   - New usecases: `manageTaskLinks.ts` (cycle-safe), `manageWorkLogs.ts`, `manageWatchers.ts`, `bulkEditTasks.ts` (per-task org & manager team-scope check!).

### 2.3 API Route Handlers (`app/api/v1/`)
All thin, behind `assertOrgFeatureEnabledUseCase(auth, "work_management_v2")` (except `recurring-tasks` cron which checks `CRON_SECRET` + org flag), `requireRole`, Zod `.strict()`, Upstash rate limit, `Cache-Control: private, no-cache, no-store, must-revalidate`, idempotency, and `activity_logs`:
- `/api/v1/projects` (`GET`, `POST`)
- `/api/v1/projects/[id]` (`GET`, `PATCH`, `DELETE`)
- `/api/v1/projects/[id]/members` (`GET`, `POST`, `DELETE`)
- `/api/v1/projects/[id]/workflows` (`GET`, `POST`, `PATCH`)
- `/api/v1/projects/[id]/custom-fields` (`GET`, `POST`, `DELETE`)
- `/api/v1/projects/[id]/metadata` (`GET`, `POST`, `DELETE`)
- `/api/v1/projects/[id]/sprints` (`GET`, `POST`, `PATCH`)
- `/api/v1/projects/[id]/backlog/reorder` (`POST`)
- `/api/v1/projects/[id]/views` (`GET`, `POST`, `DELETE`)
- `/api/v1/projects/[id]/import` (`POST`)
- `/api/v1/tasks/bulk` (`POST`)
- `/api/v1/tasks/[id]/links` (`GET`, `POST`, `DELETE`)
- `/api/v1/tasks/[id]/worklogs` (`GET`, `POST`, `DELETE`)
- `/api/v1/tasks/[id]/watchers` (`POST`, `DELETE`)
- `/api/v1/cron/recurring-tasks` (`GET`)

### 2.4 Frontend Routes & Performance Budget (G7)
- Add dedicated role-scoped Project routes (`/admin/projects`, `/admin/projects/[id]`, `/manager/projects`, `/manager/projects/[id]`, `/employee/projects`, `/employee/projects/[id]`) reusing one shared workspace shell (`components/projects/ProjectsHub.tsx` & `ProjectWorkspace.tsx`).
- Load heavy views (**List/Table**, **Calendar**, **Timeline/Gantt** with SVG dependency lines & drag-to-reschedule, **Backlog & Sprints**, **Settings/Workflows/Custom Fields/Import**) via `next/dynamic({ ssr: false })`.
- Keep `/admin/dashboard`, `/manager/dashboard`, and `/employee/dashboard` untouched in bundle size (~374–401 kB). Add `"Projects"` nav item in role layouts (only linking cleanly; workspace page checks `work_management_v2` flag and allows Admin to enable it or shows disabled notice).

---

## 3. Free-Tier Load & Per-Org Limits (G6)
- **Per-org limits enforced in usecases:** Max 50 active projects/org, max 50 custom fields/project, max 500 tasks per CSV/Jira/Trello import batch, max 100 tasks per bulk-edit request, max 25 active recurring rules/org.
- **Estimated added load:**
  - Supabase DB: ~0.5–1 MB per 1,000 tasks with work logs/custom fields/links.
  - Upstash Redis: ~1–2 commands per project/sprint/view cache read/invalidation (within 500k/mo free tier at pilot scale).
  - Resend: 0 extra emails in Phase 1 (watcher notifications are in-app `notifications` table).
  - Realtime: Existing `tasks` channel handles task updates with zero new Realtime channels.

---

## 4. Files to Touch / Create

- `supabase/database.sql` & `infrastructure/supabase/database.types.ts`
- `domains/projects/**`, `domains/sprints/**`, `domains/views/**`
- `domains/tasks/entities/Task.ts`, `domains/tasks/usecases/*`, `domains/tasks/api/taskController.ts`, `domains/tasks/repository/taskRepository.ts`
- `app/api/v1/projects/**`, `app/api/v1/tasks/bulk/route.ts`, `app/api/v1/tasks/[id]/links/route.ts`, `app/api/v1/tasks/[id]/worklogs/route.ts`, `app/api/v1/tasks/[id]/watchers/route.ts`, `app/api/v1/cron/recurring-tasks/route.ts`
- `components/projects/**` (with `next/dynamic` views: `ListTableView`, `CalendarView`, `TimelineGanttView`, `BacklogSprintsView`, `ProjectSettingsPanel`, `ImportWizardModal`)
- `app/(admin)/admin/projects/**`, `app/(manager)/manager/projects/**`, `app/(employee)/employee/projects/**`, plus sidebar link in role layouts
- `tests/domains/work_management_v2.test.ts`, `tests/rls/phase1_work_management_rls.test.ts`, `tests/e2e/` (Playwright setup/spec)
- `README.md`, `docs/01-PRD.md`, `docs/03-ARCHITECTURE.md`, `docs/16-PRIVACY-POLICY.md`, `docs/18-SECURITY-POLICY.md`, `docs/19-TERMS-AND-CONDITIONS-AUP.md`, `docs/parity/PHASE-1-REPORT.md`

---

## 5. Risks & Mitigations

1. **Formula Field Code Injection:** Evaluating arbitrary JS strings (`eval`, `new Function`) would create RCE/XSS.
   - *Mitigation:* Implement a pure tokenizing recursive-descent arithmetic parser supporting only numbers, field identifiers, `+ - * / ( )`, with max recursion depth 20 and division-by-zero returning `null`.
2. **Blocking Link Cycles:** Circular dependencies (`A blocks B`, `B blocks A`) deadlock task execution.
   - *Mitigation:* Pure graph DFS cycle check (`validateNoBlockingCycle`) across both `task_links(type='blocks')` and `task_dependencies` before inserting any blocking edge.
3. **Bulk Edit IDOR & Manager Team-Scope Bypass:** A manager sending `taskIds: [teamATask, teamBTask]` could edit/delete another team's task.
   - *Mitigation:* Resolve every task ID within `context.orgId`; if `context.role === "manager"`, verify `team_id` belongs to a team managed by `context.userId` for EVERY task in the batch before mutating any row.
4. **Backward Compatibility When `work_management_v2` Is OFF:** Existing `/api/v1/tasks` and dashboards must remain 100% unchanged and within ~374–401 kB.
   - *Mitigation:* All Phase 1 endpoints gate on `assertOrgFeatureEnabledUseCase(auth, "work_management_v2")`; existing `/tasks` columns are nullable with safe defaults; heavy project UI views load dynamically on `/[role]/projects/[id]`.
