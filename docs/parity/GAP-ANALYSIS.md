# TASQ-ONE — Slack & Atlassian Parity Gap Analysis

**Generated:** 2026-12-03  
**Baseline Codebase Version:** `tasq-one@0.1.0` (documented as v2.8.0 in `README.md` / `app/api/v1/health/route.ts`)  
**Method:** Direct source inspection across `app/`, `domains/`, `infrastructure/`, `shared/`, `components/`, `lib/`, `supabase/`, and `tests/`.

---

## 1. Executive Summary

TASQ-ONE today is a **multi-tenant task & team execution MVP** built on Next.js 15.5.25 (App Router), TypeScript 5.6, Supabase (Postgres + Auth + Realtime + RLS), Upstash Redis, Cloudflare R2, Resend, and Groq. It has strong foundational multi-tenant isolation (`org_id` + PostgreSQL RLS + `requireRole` + `rbacGuard.ts`), DDS separation (`domains/*`), and core Kanban task CRUD.

However, relative to the full **Slack + Atlassian (Jira, Confluence, Trello, Jira Service Management)** parity target (Phases 1–10), **~85–90% of the parity surface is not yet built**, and several existing modules have technical debt that must be resolved before or during expansion (most notably `groqClient.ts` referencing a deprecated Groq model `llama-3.3-70b-versatile` with demo fallbacks, `dashboardRepository.ts` / `activityRepository.ts` containing `createAdminClient()` fallback paths and backfill logic, and `quota-alert/route.ts` checking an outdated Upstash daily threshold without R2 monitoring).

---

## 2. Current Inventory vs. Parity Target Matrix

Legend: **✅ Built & Verified** | **⚠️ Partial / Needs Hardening** | **❌ Missing** | **🚫 Excluded by Design**

### Phase 0: Platform Foundations & Governance
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Multi-tenant DB + RLS | **✅** | `supabase/database.sql` (`current_org_id()`, `current_role()`, RLS on 12 core tables). Tested in `tests/rls/multi_tenant_isolation.test.ts` (real-Postgres tests skip if `DATABASE_URL` unset). |
| 3-Role RBAC (`admin`, `manager`, `employee`) | **✅** | `shared/middleware/rbacGuard.ts`, `middleware.ts` (`evaluateRoleAccess`), `tests/rls/cross_role_routing.test.ts`. |
| Restricted 4th Role (`guest`) | **❌ → Phase 0** | Not in `profiles.role` constraint or `middleware.ts`. Groundwork added in Phase 0; full guest invites/channels in Phase 5. |
| Per-Org Feature Flags (DB-backed) | **❌ → Phase 0** | Only env-var `NEXT_PUBLIC_ENABLE_BILLING` exists (`lib/billing/config.ts`). No per-org DB flag table or API exists yet (added in Phase 0). |
| Shared Multi-Tenant / 4-Role Test Fixtures | **❌ → Phase 0** | Each test file defines ad-hoc inline mocks/UUIDs (added in Phase 0). |
| Boot Env Validation (Fail-Loud) | **⚠️** | `lib/env.ts` validates via Zod, but `SKIP_ENV_VALIDATION` bypasses it, and `groqClient.ts` / `resendClient.ts` / `slackClient.ts` still have silent mock/demo fallbacks when keys are absent (violates G9 if left unguarded). |
| Quota Alert Cron (70% thresholds) | **⚠️** | `app/api/v1/cron/quota-alert/route.ts` checks Upstash (hardcoded `10,000/day` instead of `500k/mo`), Resend (`70/day`), and Supabase DB (`350MB`), but **omits Cloudflare R2** and Realtime alerts. |

### Phase 1: Work Management Parity (Jira / Trello)
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Projects / Spaces & Issue Keys (`TQ-123`) | **❌** | Tasks sit directly under `org_id` + optional `team_id` (`supabase/database.sql:166-178`). No `projects` table, project key, or per-project sequence counter. |
| Issue Types & Hierarchy (`Epic → Story/Task/Bug → Subtask`) | **⚠️** | Only checklist items exist (`task_subtasks`: `id, task_id, title, completed`). No issue types, `parent_task_id`, or progress rollup. |
| Project Views (Board, List, Calendar, Timeline/Gantt, Saved Views) | **⚠️** | Kanban board (`components/kanban/KanbanBoard.tsx`) and basic table exist on dashboards. No Calendar view, Timeline/Gantt with drag-reschedule, or saved user/project view configs. |
| Backlog & Sprints | **❌** | No `sprints` table, backlog rank/ordering, sprint lifecycle (create/start/complete), carry-over, goal, or capacity. |
| Estimation & Time Tracking | **❌** | No story points, original/remaining estimates, work logs, or time rollups. |
| Custom Fields & Safe Arithmetic Formulas | **❌** | Fixed schema columns only (`tasks`). No custom field definitions/values or safe arithmetic evaluator. |
| Custom Workflows (Statuses, Transitions, Role/Field Guards) | **❌** | Hardcoded 4-status check constraint (`pending`, `in_progress`, `in_review`, `completed`) in `supabase/database.sql:172` and `lib/validators/task.ts:4-9`. |
| Task Linking & Cycle Detection | **⚠️** | `task_dependencies` (`task_id`, `depends_on_task_id`) enforces prerequisite completion in `domains/tasks/entities/Task.ts:137-160`, but lacks typed links (`blocks`, `relates_to`, `duplicates`) and **no DFS/BFS cycle detection** on creation/update. |
| Labels, Components, Releases, Watchers, Templates, Recurring Tasks, Bulk Edit, CSV/Jira/Trello Import | **❌** | `Task.ts` has `tags?: string[]` in interface, but `tasks` table has no `tags`/labels column or tables. No components, releases, watchers, templates, recurring cron, bulk API, or importers. |
| Existing Preservation (Reassign IDOR guard, Soft Delete, Realtime, Cache Invalidation) | **✅** | `reassignTask.ts`, `deleteTask.ts`, `useRealtimeTasks.ts`, `invalidateOrgDashboardCache`. Note: `dashboardRepository.ts` & `taskRepository.ts` have `createAdminClient()` fallback reads on error/empty that need cleanup to avoid bypassing RLS. |

### Phase 2: Search & Advanced Filters
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Global FTS (`tsvector` + GIN) across Tasks, Comments, Docs, Messages, Files | **❌** | `taskRepository.ts:124` uses single-column `ilike("title", ...)`. No `tsvector` columns, GIN indexes, or cross-entity search. |
| TQL (JQL-like Query Language) Parser → AST → Parameterized SQL | **❌** | Only flat Zod params (`status`, `priority`, `assigneeId`, `teamId`, `search`) in `lib/validators/task.ts:37-51`. |
| Filter Builder UI, Saved/Shared Filters, Filter Subscriptions | **❌** | None. |
| Quick Filters, Recent Searches, `Cmd/Ctrl+K` Palette | **❌** | Basic local search in dashboards only; no global command palette. |

### Phase 3: Reporting, KPIs & Analytics
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Real Computed KPIs (incl. `teamVelocityDays`) | **⚠️** | `getAdminDashboard.ts:103-120` & `getManagerDashboard.ts:133-150` compute `teamVelocityDays` as mean `(updated_at - created_at)` of completed tasks — misleading because any edit updates `updated_at` (no `completed_at` column). |
| Agile Reports (Burndown, Burnup, Velocity, CFD, Sprint, Release, Epic) | **❌** | Only a 30-day `created` vs `completed` line/area chart exists (`ProductivityChart.tsx`). |
| Flow Metrics (Cycle/Lead Time, Throughput, WIP, Aging, SLA, Reopen Rate) | **❌** | None (`tasks` has no status-transition history timestamps). |
| People & Workload / Utilization Reports | **⚠️** | `getActiveTaskCountByUser` exists for AI workload suggestion; no capacity/utilization reports. |
| Custom Report Builder, Configurable Dashboards, CSV/PDF Export, Scheduled Delivery | **❌** | Only activity log CSV export exists (`exportActivityLogsCsv.ts`). |

### Phase 4: Automation, Public API & Integrations
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Automation Rule Engine (Triggers → Conditions → Actions + Safeguards) | **❌** | None. |
| Public REST API v1 + Scoped Hashed API Keys + OpenAPI `/api/v1/openapi.json` | **❌** | Internal cookie-auth routes under `/api/v1/*` only; no API keys or OpenAPI spec. |
| Outgoing Webhooks (HMAC-SHA256, Backoff, DLQ, Replay, Full SSRF Guard) & Incoming Webhooks | **⚠️** | Only single Slack webhook URL per org (`organizations.slack_webhook_url`) validated by string prefix `https://hooks.slack.com/services/`. No generic outgoing webhook engine, IP/DNS SSRF validator, retries, or incoming webhooks. |
| First-Party Integrations (Slack 2-way, Google Calendar OAuth, GitHub/GitLab, Figma/Drive unfurl, Email-to-Task) + Encrypted OAuth Tokens | **⚠️** | One-way Slack push only (`infrastructure/slack/slackClient.ts`). No OAuth token vault, Slack slash commands, Calendar, GitHub/GitLab, or inbound email. |

### Phase 5: Communication (Slack Parity)
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Channels (Public, Private, Project, Team), DMs, Group DMs, Threads, Mentions, Reactions, Pins, Bookmarks | **❌** | None (`task_comments` exists only for flat comments on tasks). |
| Realtime Broadcast Delivery, Unread/Read Markers, Ephemeral Typing/Presence, DND | **❌** | `useRealtimeTasks.ts` uses `postgres_changes` for `tasks` only; no Broadcast presence/typing or chat unread state. |
| Rich Messages, SSRF-Safe Link Previews, R2 File Sharing | **⚠️** | `getPresignedUploadUrlUseCase` supports task attachments (25 MB, MIME allowlist). Not wired to chat messages; no link unfurler. |
| Task ↔ Chat Integration, Reminders/Scheduled Messages, Retention, Admin Export | **❌** | None. |
| Guest Role (Channel/Project-Scoped, Time-Limited, No Directory) | **❌** | Groundwork in Phase 0; full implementation in Phase 5. Cross-org tenant bridging explicitly excluded. |
| Moderation (Report, Admin Delete, Archive, Message Rate/Size Limits) | **❌** | None. |

### Phase 6: Docs & Wiki (Confluence / Notion Style)
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Spaces, Nested Page Tree, Dynamic TipTap/Lexical Block Editor | **❌** | None. |
| Collaborative Editing (Yjs over Realtime Broadcast + Postgres Persistence) | **❌** | None. |
| Version History/Diff/Restore, Inline Comments, Templates, Page Permissions, MD/PDF Export | **❌** | None. |
| Strict HTML Sanitization & Search Integration | **⚠️** | `sanitize-html@2.17.7` is installed and used for emails (`resendClient.ts:125`), ready to extend for docs; no doc sanitizer/storage yet. |
| Whiteboard / Canvas (Flagged Optional) | **❌** | None. |

### Phase 7: Huddles & Clips (Strictly Ephemeral Audio/Video)
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Live WebRTC Huddles (Realtime Broadcast Signaling, STUN/TURN, Consent, Host Controls, Metadata-Only Audit) | **❌** | Also note `next.config.mjs:95` currently sets `Permissions-Policy: camera=(), microphone=(), geolocation=()` — must be scoped carefully to `(self)` behind feature flag in Phase 7. |
| Ephemeral Clips & Voice Notes (MediaRecorder, Magic-Byte MIME Check, `${org_id}/ephemeral/${clip_id}` R2, 60s Signed GET, Multi-Layer Auto-Delete + Sweeper + R2 Lifecycle) | **❌** | `r2Storage.ts` has PUT/DELETE/LIST; lacks signed GET URL generator (`getR2PresignedGetUrl`), magic-byte sniffing, and `ephemeral_media` auto-delete pipeline. |

### Phase 8: Security, Admin & Enterprise Controls
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| MFA (TOTP + Recovery Codes + Admin Enforcement) | **❌** | Supabase Auth password & magic link only (`domains/auth/`). |
| OAuth Sign-In (Google, Microsoft) + Flagged SAML/SCIM Docs | **❌** | Email/password & magic link only. |
| Custom Roles & Permission Matrix | **❌** | Fixed 3 roles (`admin`, `manager`, `employee`). |
| Org Policies (Session Length, IP Allow-list, Password/Retention/Guest Policies) | **⚠️** | Org `timezone` and `slack_notifications_enabled` only (`organizations` table). |
| Security Audit Log Filters/Export, Session Management, DPDP Export & Org Deletion | **⚠️** | `activity_logs` + CSV export, `exportOrgData.ts`, `requestOrgDeletion.ts` exist. Missing active session listing/revocation and automated purge execution. |
| SOC 2 / ISO 27001 Controls Mapping Document | **❌** | Internal security signoff docs exist, but no formal controls mapping matrix. |

### Phase 9: AI Parity
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Hybrid Vector + Keyword Search (`pgvector`, RLS-safe) | **❌** | `pgvector` extension not enabled in `supabase/database.sql`. |
| AI Summaries (Channel/Thread, Doc, Task History, Sprint, Standup, Catch-Up) | **⚠️** | Only `generateWeeklySummary.ts` (tasks) exists. |
| Message-to-Task, NL-to-TQL, Workspace Q&A with Citations | **⚠️** | `enhanceTaskWithAI.ts` and `suggestAssignee.ts` exist, but `groqClient.ts` uses deprecated `llama-3.3-70b-versatile` and silent demo fallbacks (`getDemoCompletion`), and lacks prompt-injection boundary tests. |
| Hard Exclusion of Ephemeral Media from AI | **❌** | Must be enforced architecturally and tested in Phases 7 & 9. |

### Phase 10: Platform, Mobile & Service Desk
| Capability | Current Status | Existing Implementation / Gap Detail |
| :--- | :---: | :--- |
| Notifications Center + Email Digests + Web Push + Quiet Hours | **⚠️** | In-app notifications (`NotificationBell.tsx`, `domains/notifications/`), email dispatch + DLQ exist. Missing digests, Web Push, and quiet hours. |
| Mobile PWA / Capacitor Wrapper (Android/iOS) + Biometric | **⚠️** | `public/manifest.json`, `public/sw.js`, `PwaInstallPrompt.tsx` exist. No Capacitor config/native push/biometrics. |
| i18n (English + Hindi) & WCAG 2.1 AA (`axe`) + Templates | **❌** | English-only UI; no i18n framework or automated `axe` tests. |
| Service Desk Module (Portal, Queues, SLA Timers, Internal vs Public Comments, Canned Responses, KB Links) | **❌** | None. |
| Git Hosting / CI-CD / Developer Portal | **🚫** | Excluded by design; covered via GitHub/GitLab integrations in Phase 4. |

---

## 3. Existing Technical Debt Found During Discovery

1. **Deprecated Groq Model & Demo Fallback (`infrastructure/ai/groqClient.ts:22-140, 117`)**: `llama-3.3-70b-versatile` has been deprecated for self-serve Groq Free/Developer accounts, and `getDemoCompletion()` returns fabricated mock JSON when `GROQ_API_KEY` is missing or returns 401/429. Must be replaced in Phase 9 (and flagged under G9).
2. **`requireAuth()` Legacy Org Auto-Heal (`shared/middleware/rbacGuard.ts:129-149`)**: If a user has a role but no `org_id`, `requireAuth()` attaches them to the first row in `organizations`. This is a multi-tenant risk if an unattached auth user ever exists; Phase 0 documents it in `THREAT-MODEL.md` and forbids it for `guest` or new flows.
3. **`dashboardRepository.ts` & `activityRepository.ts` Admin Client Fallbacks**: Several repository methods catch user-scoped RLS failures or empty results and silently re-query with `createAdminClient()`, or backfill synthetic activity records on read (`activityRepository.ts:167-462`). New domains must **never** fall back to `createAdminClient()` on read queries.
4. **Inaccurate `teamVelocityDays` Metric (`getAdminDashboard.ts:103-120`, `getManagerDashboard.ts:133-150`)**: Computes velocity using `updated_at - created_at`, which drifts whenever a completed task is later edited. Phase 1/3 must track `completed_at`.
5. **Quota Alert Stale Thresholds (`app/api/v1/cron/quota-alert/route.ts`)**: Checks `10,000 cmds/day` (Upstash's old daily model) instead of Upstash's `500,000 cmds/month` limit, and omits Cloudflare R2 storage checks (addressed in Phase 0).
6. **Node Engine Mismatch**: `package.json` requires `node >= 22.0.0`, while the current local environment runs Node `v20.20.2` (triggers `EBADENGINE` warnings from `@supabase/*` and `sanitize-html@2.17.7`).
7. **CSP `Permissions-Policy` (`next.config.mjs:95`)**: Currently locks `camera=(), microphone=(), geolocation=()`, which will need feature-flagged relaxation to `(self)` in Phase 7 for WebRTC huddles and MediaRecorder clips.
