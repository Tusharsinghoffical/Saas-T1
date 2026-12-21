# TASQ-ONE — Product Requirements Document (PRD)

**Product Name:** TASQ-ONE
**Category:** Multi-Tenant SaaS Task Management Platform for SMBs
**Version:** 1.0 (MVP)
**Owner:** Tushar
**Stack Constraint:** Zero-AWS, Zero-cost / free-tier only
**Build Tools:** Google Antigravity IDE, Google Stitch (UI design), Supabase, Groq API

---

## 1. Vision

TASQ-ONE is a lightweight, multi-tenant "Work OS" for small and medium businesses that gives Admins and Employees a single place to assign, track, and complete work — with AI (via Groq) helping balance workload, summarize progress, and reduce manual overhead. The MVP must run entirely on free-tier infrastructure and be architected so that scaling later doesn't require a rewrite.

## 2. Problem Statement

SMBs currently manage tasks through WhatsApp groups, Excel sheets, or expensive enterprise tools (Asana, Monday.com, ClickUp) that are overkill and costly for teams of 5–50 people. There is no affordable, India/SMB-friendly, AI-assisted task platform that:

- Separates Admin and Employee experiences clearly
- Gives real-time visibility without heavy setup
- Costs nothing to start and scales with the business

## 3. Target Users

| Persona           | Description                       | Core Need                                        |
| ----------------- | --------------------------------- | ------------------------------------------------ |
| Owner/Admin       | SMB owner or manager, 1–5 per org | Assign work, see status, measure productivity    |
| Team Lead/Manager | Middle layer, manages a sub-team  | Delegate, review, report upward                  |
| Employee          | Executes tasks                    | Clear task list, easy status updates, no clutter |

## 4. Goals & Success Metrics

| Goal                | Metric                                  | MVP Target                    |
| ------------------- | --------------------------------------- | ----------------------------- |
| Fast onboarding     | Time from signup to first task assigned | < 5 minutes                   |
| Adoption            | Daily Active Users / Org                | > 60% of seated users         |
| Task velocity       | Avg. time task stays "Pending"          | Trend downward week-over-week |
| Zero-cost operation | Monthly infra cost at < 100 orgs        | $0                            |
| AI usefulness       | % tasks using AI suggestion/summary     | > 20%                         |

## 5. Scope (MVP — Phase 1)

### In Scope

- Multi-tenant org signup (each company = isolated tenant)
- Admin Panel (task CRUD, assignment, KPIs, RBAC)
- Employee Panel (task view, status update, comments)
- Kanban board (drag & drop)
- Real-time updates
- Notifications (in-app + email)
- File attachments on tasks
- AI-powered task suggestions & workload balancing (Groq)
- PWA support

### Out of Scope (Phase 1)

- Native mobile apps (React Native/Flutter) — Phase 3
- Stripe billing — Phase 3 (post free-tier validation)
- Gantt charts, voice-based updates — Optional/Phase 3
- Slack/Calendar deep integrations — Phase 2+

## 6. Core Feature Set

### 6.1 Admin / Owner / Manager Panel

- Create, assign, edit, delete tasks
- Assign to individual or team
- Priorities, deadlines, dependencies
- Real-time status board (Pending / In Progress / Completed / Overdue)
- Employee performance metrics
- Comment & feedback thread per task
- Notification center
- RBAC (Admin, Manager, Employee)
- KPI dashboard: active tasks, overdue tasks, team productivity, completion rate
- Activity logs & audit trail

### 6.2 Employee Panel

- View assigned tasks with full detail
- Update status/progress
- Submit completion (with proof/attachment)
- Comment & attach files
- Notifications
- Personal dashboard: due today, upcoming, completed
- Optional time tracking per task

### 6.3 AI Layer (Groq-powered)

- Task description auto-enhancement (Groq LLM rewrites vague task text into clear instructions)
- Workload balancing suggestions (which employee has capacity)
- Daily/weekly AI summary of team progress for Admin
- Smart reminders (AI drafts reminder copy based on task urgency)
- AI-based task priority suggestion

## 7. Non-Functional Requirements

- Zero-cost hosting at MVP scale
- Edge-first, low latency (<300ms API response for core reads)
- Multi-tenant data isolation via Postgres Row-Level Security (RLS)
- Mobile-responsive, installable as PWA
- 99% uptime on free-tier (best-effort, documented limitation)

## 8. Assumptions & Constraints

- **No AWS** — explicitly excluded due to budget. All infra must run on Supabase, Vercel/Cloudflare, Upstash, Resend free tiers.
- Groq is the sole LLM provider (no OpenAI/Anthropic API cost).
- UI is designed first in Google Stitch, then implemented in Antigravity IDE.
- Solo/small-team development — code must be modular enough for one person to maintain.

## 9. Release Phases

| Phase            | Focus                                                        | Infra                           |
| ---------------- | ------------------------------------------------------------ | ------------------------------- |
| Phase 1 — MVP    | Core task management, RBAC, AI suggestions                   | Fully free-tier                 |
| Phase 2 — Growth | Background jobs, integrations (Slack/Calendar), billing prep | Add paid tiers where needed     |
| Phase 3 — Scale  | Microservices, mobile apps, advanced analytics               | Paid infra as revenue justifies |

### Parity Extension Roadmap (Phases 0–10)
- **Phase 0 (Completed Foundations):** Gap analysis (`docs/parity/GAP-ANALYSIS.md`), free-tier capacity gate (`docs/parity/CAPACITY-GATE.md`), threat model (`docs/parity/THREAT-MODEL.md`), unified Mermaid ERD (`docs/parity/DATA-MODEL-ERD.md`), DB-backed per-org feature flags (`org_feature_flags`, default OFF), restricted 4th `guest` role confinement groundwork, and shared multi-tenant 4-role test fixtures.
- **Phase 1 (Implemented, Flag-Gated behind `work_management_v2`):** Work Management V2 — Projects/Spaces with custom issue keys (`TQ-123`), Epic -> Story/Task/Bug -> Subtask hierarchy with progress/time rollups, Board/List/Calendar/Timeline views & saved view configs, Backlog & Sprints with carry-over, Story points & work logs, Custom fields (including non-executable safe arithmetic `formula` parser), Custom workflows with role/required-field transition rules, Blocking-cycle-checked links, Labels/Components/Releases/Templates/Recurring tasks, Bulk Edit, and CSV/Jira/Trello Dry-Run Importers.
- **Phase 2 (Implemented, Flag-Gated behind `advanced_search`):** Global Search & TQL — Postgres `tsvector` + GIN full-text search across tasks, comments, attachments, and projects; safe AST-based TQL parser (`AND`/`OR`/`NOT`, `me()`, relative dates); Visual Filter Builder; Quick/Saved/Shared Filters; Email Filter Subscriptions (`/api/v1/cron/filter-subscriptions`); Recent Searches; and dynamic `Cmd/Ctrl+K` Command Palette.
- **Phase 3 (Implemented, Flag-Gated behind `analytics_reports`):** Reporting, KPIs & Analytics — accurate `completed_at`-based `teamVelocityDays`, `task_status_history` trigger, Agile reports (Burndown, Burnup, Velocity, CFD), Flow metrics (Lead/Cycle Time, Throughput, WIP, Aging, Reopen Rate), Team Workload Utilization, Custom Report Builder + CSV Export, and Scheduled Email Reports (`/api/v1/cron/report-schedules`).
- **Phase 4 (Implemented, Flag-Gated behind `automation_engine`, `public_api`, `outgoing_webhooks`, `integrations_hub`):** Automation Rule Engine (Trigger-Condition-Action + depth/cooldown loop guard), Scoped Hashed Public REST API Keys + OpenAPI `/api/v1/openapi.json`, Outgoing Webhooks (HMAC-SHA256, exponential backoff, DLQ replay, IP/DNS SSRF guard), Incoming Webhooks, Slack Slash Commands, Email-to-Task, and AES-256-GCM Encrypted Integration Connections.
- **Phase 5 (Implemented, Flag-Gated behind `team_chat` and `guest_access`):** Team Chat & Restricted Guest Role — Public/Private/Project/Team channels, DMs, Threads, `@mentions`, Reactions, Pins, Bookmarks, Scheduled Messages, Moderation/Reports, SSRF-safe Link Previews, Convert-to-Task, and time-limited Channel-scoped Guest collaborators (`/guest/dashboard`).
- **Phase 6 (Implemented, Flag-Gated behind `docs_wiki` and `whiteboard_canvas`):** Docs, Wiki & Whiteboards — Knowledge spaces, nested page hierarchy, `sanitize-html` XSS-safe rich text & Markdown editor, version history with one-click restore, inline comments, task linking, `.md` export, and interactive SVG whiteboards (`domains/docs/`).
- **Phase 7 (Implemented, Flag-Gated behind `ephemeral_huddles` and `ephemeral_clips`):** Live Ephemeral Huddles & Auto-Deleting Clips — P2P WebRTC huddles (metadata-only audit, zero recording/AI), short-lived R2 voice/video clips (`≤25 MB`, `≤5m` audio / `≤3m` video) with 60s signed GET playback URLs, recipient playback token verification, and 3-layer auto-deletion (`/api/v1/cron/ephemeral-sweep`).
- **Phase 8 (Implemented, Flag-Gated behind `enterprise_security`):** Enterprise Security & Governance — RFC 6238 TOTP MFA + hashed recovery codes, organization MFA/session/retention/IPv4-CIDR policies, Google/Microsoft/SAML/SCIM config, Custom Role permission matrix, active session revocation, audit CSV export, and `docs/parity/SOC2-ISO27001-MAPPING.md`.
- **Phase 9 (Implemented, Flag-Gated behind `ai_parity`):** AI Parity & Hybrid Search — `pgvector` `content_embeddings` (`task`, `doc`, `message` only), hybrid vector + keyword Q&A with citations, multi-surface summaries, NL-to-TQL validated by `parseTql`, Message-to-Task drafts, prompt-injection sanitization, explicit Groq failures (no demo fallbacks), and hard exclusion of `ephemeral_media`.
- **Phase 10 (Implemented, Flag-Gated behind `service_desk` and `i18n_hi`):** Service Desk, Notifications & Platform — Service Queues, SLA due-time & breach tracking, Internal Agent Notes vs Public Replies (RLS-enforced), Notification Digest/Quiet Hours/Web Push preferences, `capacitor.config.ts` mobile wrapper, and English/Hindi i18n (`shared/i18n/translations.ts`). See `docs/parity/CAPACITY-GATE.md` for active-user paid upgrade gates (~25–45 DAU).

## 10. Risks

| Risk                                    | Mitigation                                                                |
| --------------------------------------- | ------------------------------------------------------------------------- |
| Free-tier limits hit at scale           | Design with clear Phase 2 migration path (documented in Architecture doc) |
| Groq rate limits                        | Queue AI calls via Upstash; graceful degradation without AI               |
| RLS misconfiguration → tenant data leak | Mandatory RLS test suite before launch                                    |
