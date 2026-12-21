# TASQ-ONE — Full-Parity Data Model & Role Architecture (Phases 0–10)

**Date:** 2026-12-03  
**Purpose:** Propose the unified PostgreSQL schema (Mermaid ERD) across Phases 0–10 and formally confirm preservation of the 3-role `admin` / `manager` / `employee` hierarchy alongside the restricted 4th `guest` role.

---

## 1. Role Architecture Confirmation (`admin` / `manager` / `employee` + restricted `guest`)

1. **Existing 3 Roles Preserved Intact:**
   - **`admin`**: Organization owner/administrator. Full visibility and control within `org_id`. Confined to `/admin/*`.
   - **`manager`**: Team lead. Scoped by `teams.manager_id` / `team_members` to their managed team(s). Confined to `/manager/*`. May only invite `employee` (never `admin`, `manager`, or `guest` unless explicitly permitted in Phase 5).
   - **`employee`**: Standard organization member. Views assigned/created tasks and authorized projects/channels/docs. Confined to `/employee/*`.
2. **Restricted 4th Role (`guest`):**
   - **Purpose:** External collaborators (clients, contractors, vendors) invited to specific channels or projects within **one** host organization (no cross-org tenant bridging).
   - **Database Enforcement:**
     - `profiles.role` constraint: `CHECK (role in ('admin', 'manager', 'employee', 'guest'))` with `guest_expires_at timestamptz` (Phase 5).
     - `handle_new_user()` trigger **never** grants `guest` or `admin` from untrusted metadata; unrecognized roles fall back to `employee`.
     - **Explicit RLS Denial on Core Org Tables:** `profiles`, `teams`, `tasks`, `activity_logs`, `org_feature_flags` policies block `public.current_role() = 'guest'` from broad org-wide reads. Guests can read only:
       1. Their own profile (`id = auth.uid()`).
       2. Channels/messages where they have an active `channel_members` row (`Phase 5`).
       3. Projects/tasks where they have an active `project_members` row (`Phase 1/5`).
     - **Route Confinement (`middleware.ts`):** `evaluateRoleAccess("guest", pathname)` blocks `/admin/*`, `/manager/*`, and `/employee/*` and redirects strictly to `/guest/dashboard`.
     - **API Guard (`requireRole`):** Existing endpoints pass `requireRole(["admin", "manager"])` or `requireRole(["admin", "manager", "employee"])`, so `guest` is denied by default (fail-closed) on every endpoint unless explicitly opted in.

---

## 2. Global Schema Invariants (Rule G3)

Every new table introduced across Phases 0–10 satisfies:
1. `org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE`
2. `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` with explicit `org_id = public.current_org_id()` tenant-isolation policies (and `guest` / `manager` scoping where applicable).
3. Composite indexes leading with `(org_id, ...)` for fast tenant-scoped queries.
4. `deleted_at timestamptz` soft-delete column (plus partial `WHERE deleted_at IS NULL` index) on all user-deletable content tables (`projects`, `tasks`, `task_comments`, `channels`, `channel_messages`, `doc_spaces`, `doc_pages`, `ephemeral_media`, `service_requests`).

---

## 3. Master Entity-Relationship Diagram (Phases 0–10)

```mermaid
erDiagram
    %% ═══════════════════════════════════════════════════
    %% PHASE 0: CORE TENANCY & FEATURE FLAGS
    %% ═══════════════════════════════════════════════════
    organizations {
        uuid id PK
        text name
        text timezone
        jsonb policies_json
        timestamptz created_at
    }
    org_feature_flags {
        uuid id PK
        uuid org_id FK
        text flag_key
        boolean enabled
        uuid updated_by FK
        timestamptz updated_at
    }
    profiles {
        uuid id PK
        uuid org_id FK
        text full_name
        text role "admin|manager|employee|guest"
        timestamptz guest_expires_at
        timestamptz deleted_at
    }
    teams {
        uuid id PK
        uuid org_id FK
        text name
        uuid manager_id FK
    }

    organizations ||--o{ org_feature_flags : "configures"
    organizations ||--o{ profiles : "employs"
    organizations ||--o{ teams : "contains"

    %% ═══════════════════════════════════════════════════
    %% PHASE 1: WORK MANAGEMENT (JIRA / TRELLO PARITY)
    %% ═══════════════════════════════════════════════════
    projects {
        uuid id PK
        uuid org_id FK
        text key "e.g. TQ"
        text name
        int next_issue_number
        uuid default_workflow_id FK
        timestamptz deleted_at
    }
    project_members {
        uuid project_id FK
        uuid user_id FK
        uuid org_id FK
        text project_role
    }
    workflows {
        uuid id PK
        uuid org_id FK
        uuid project_id FK
        text name
    }
    workflow_statuses {
        uuid id PK
        uuid org_id FK
        uuid workflow_id FK
        text name
        text category "todo|in_progress|done"
        int position
    }
    workflow_transitions {
        uuid id PK
        uuid org_id FK
        uuid workflow_id FK
        uuid from_status_id FK
        uuid to_status_id FK
        jsonb required_fields
        text[] allowed_roles
    }
    sprints {
        uuid id PK
        uuid org_id FK
        uuid project_id FK
        text name
        text goal
        text state "planned|active|closed"
        int capacity_points
        timestamptz start_date
        timestamptz end_date
        timestamptz deleted_at
    }
    tasks {
        uuid id PK
        uuid org_id FK
        uuid project_id FK
        uuid team_id FK
        uuid sprint_id FK
        uuid parent_task_id FK
        text issue_key "e.g. TQ-123"
        text issue_type "epic|story|task|bug|subtask"
        text title
        text status
        uuid workflow_status_id FK
        int story_points
        int original_estimate_min
        int remaining_estimate_min
        numeric rank_order
        tsvector search_tsv
        timestamptz completed_at
        timestamptz deleted_at
    }
    task_links {
        uuid id PK
        uuid org_id FK
        uuid source_task_id FK
        uuid target_task_id FK
        text link_type "blocks|relates_to|duplicates"
    }
    task_work_logs {
        uuid id PK
        uuid org_id FK
        uuid task_id FK
        uuid user_id FK
        int minutes_spent
        text note
        timestamptz logged_at
        timestamptz deleted_at
    }
    custom_field_definitions {
        uuid id PK
        uuid org_id FK
        uuid project_id FK
        text name
        text field_type
        jsonb options_json
        text formula_expr
    }
    custom_field_values {
        uuid id PK
        uuid org_id FK
        uuid task_id FK
        uuid field_id FK
        jsonb value_json
    }
    project_views {
        uuid id PK
        uuid org_id FK
        uuid project_id FK
        uuid user_id FK
        text view_type "board|list|calendar|timeline"
        jsonb config_json
    }
    recurring_task_rules {
        uuid id PK
        uuid org_id FK
        uuid project_id FK
        text cron_expr
        jsonb template_json
        timestamptz next_run_at
    }

    organizations ||--o{ projects : "owns"
    projects ||--o{ project_members : "has"
    projects ||--o{ sprints : "plans"
    projects ||--o{ tasks : "tracks"
    projects ||--o{ custom_field_definitions : "defines"
    projects ||--o{ project_views : "saves"
    workflows ||--o{ workflow_statuses : "contains"
    workflows ||--o{ workflow_transitions : "rules"
    sprints ||--o{ tasks : "includes"
    tasks ||--o{ tasks : "parent/subtask"
    tasks ||--o{ task_links : "links"
    tasks ||--o{ task_work_logs : "logs time"
    tasks ||--o{ custom_field_values : "stores"

    %% ═══════════════════════════════════════════════════
    %% PHASE 2 & 3: SEARCH, FILTERS & ANALYTICS
    %% ═══════════════════════════════════════════════════
    saved_filters {
        uuid id PK
        uuid org_id FK
        uuid owner_id FK
        text name
        text tql_query
        text visibility "private|team|org"
        text schedule_cron
        timestamptz deleted_at
    }
    task_status_history {
        uuid id PK
        uuid org_id FK
        uuid task_id FK
        text from_status
        text to_status
        uuid changed_by FK
        timestamptz changed_at
    }
    custom_reports {
        uuid id PK
        uuid org_id FK
        uuid owner_id FK
        text name
        jsonb spec_json
        text schedule_cron
        timestamptz deleted_at
    }
    dashboard_layouts {
        uuid id PK
        uuid org_id FK
        uuid user_id FK
        text scope "personal|org"
        jsonb widgets_json
    }

    tasks ||--o{ task_status_history : "flow metrics"
    organizations ||--o{ saved_filters : "stores"
    organizations ||--o{ custom_reports : "builds"
    organizations ||--o{ dashboard_layouts : "renders"

    %% ═══════════════════════════════════════════════════
    %% PHASE 4: AUTOMATION, API KEYS, WEBHOOKS & INTEGRATIONS
    %% ═══════════════════════════════════════════════════
    automation_rules {
        uuid id PK
        uuid org_id FK
        text name
        text trigger_type
        jsonb condition_ast
        jsonb actions_json
        boolean enabled
        int run_count_hour
        timestamptz deleted_at
    }
    automation_runs {
        uuid id PK
        uuid org_id FK
        uuid rule_id FK
        text status
        jsonb trace_json
        timestamptz executed_at
    }
    api_keys {
        uuid id PK
        uuid org_id FK
        uuid created_by FK
        text name
        text key_prefix
        text key_hash
        text[] scopes
        timestamptz expires_at
        timestamptz revoked_at
    }
    outgoing_webhooks {
        uuid id PK
        uuid org_id FK
        text target_url
        text secret_encrypted
        text[] events
        boolean is_active
        timestamptz deleted_at
    }
    webhook_deliveries {
        uuid id PK
        uuid org_id FK
        uuid webhook_id FK
        int status_code
        int attempt_count
        boolean dead_lettered
        timestamptz next_retry_at
    }
    oauth_connections {
        uuid id PK
        uuid org_id FK
        uuid connected_by FK
        text provider "slack|google_calendar|github|gitlab"
        text access_token_enc
        text refresh_token_enc
        text[] scopes
        timestamptz expires_at
    }

    automation_rules ||--o{ automation_runs : "logs"
    outgoing_webhooks ||--o{ webhook_deliveries : "dispatches"
    organizations ||--o{ api_keys : "issues"
    organizations ||--o{ oauth_connections : "connects"

    %% ═══════════════════════════════════════════════════
    %% PHASE 5: COMMUNICATION (SLACK PARITY)
    %% ═══════════════════════════════════════════════════
    channels {
        uuid id PK
        uuid org_id FK
        uuid project_id FK
        uuid team_id FK
        text name
        text kind "public|private|dm|group_dm"
        int retention_days
        timestamptz archived_at
        timestamptz deleted_at
    }
    channel_members {
        uuid channel_id FK
        uuid user_id FK
        uuid org_id FK
        timestamptz last_read_at
        text notification_pref
    }
    channel_messages {
        uuid id PK
        uuid org_id FK
        uuid channel_id FK
        uuid sender_id FK
        uuid thread_parent_id FK
        text body_md
        jsonb rich_blocks
        tsvector search_tsv
        timestamptz edited_at
        timestamptz deleted_at
    }
    message_reactions {
        uuid message_id FK
        uuid user_id FK
        uuid org_id FK
        text emoji
    }
    scheduled_messages {
        uuid id PK
        uuid org_id FK
        uuid channel_id FK
        uuid sender_id FK
        text body_md
        timestamptz send_at
        text status
    }

    channels ||--o{ channel_members : "admits"
    channels ||--o{ channel_messages : "contains"
    channel_messages ||--o{ channel_messages : "threads"
    channel_messages ||--o{ message_reactions : "reacts"

    %% ═══════════════════════════════════════════════════
    %% PHASE 6: DOCS & WIKI (CONFLUENCE / NOTION)
    %% ═══════════════════════════════════════════════════
    doc_spaces {
        uuid id PK
        uuid org_id FK
        text key
        text name
        timestamptz deleted_at
    }
    doc_pages {
        uuid id PK
        uuid org_id FK
        uuid space_id FK
        uuid parent_page_id FK
        text title
        jsonb content_json
        text sanitized_html
        int version_number
        tsvector search_tsv
        timestamptz deleted_at
    }
    doc_page_versions {
        uuid id PK
        uuid org_id FK
        uuid page_id FK
        int version_number
        jsonb content_json
        uuid edited_by FK
        timestamptz created_at
    }
    doc_comments {
        uuid id PK
        uuid org_id FK
        uuid page_id FK
        uuid user_id FK
        text body
        timestamptz resolved_at
        timestamptz deleted_at
    }

    doc_spaces ||--o{ doc_pages : "organizes"
    doc_pages ||--o{ doc_page_versions : "histories"
    doc_pages ||--o{ doc_comments : "annotates"

    %% ═══════════════════════════════════════════════════
    %% PHASE 7: EPHEMERAL HUDDLES & CLIPS (NO RECORDING/AI)
    %% ═══════════════════════════════════════════════════
    huddles {
        uuid id PK
        uuid org_id FK
        uuid channel_id FK
        uuid started_by FK
        boolean is_locked
        timestamptz started_at
        timestamptz ended_at
    }
    huddle_participants {
        uuid huddle_id FK
        uuid user_id FK
        uuid org_id FK
        timestamptz joined_at
        timestamptz left_at
    }
    ephemeral_media {
        uuid id PK
        uuid org_id FK
        uuid sender_id FK
        uuid channel_id FK
        uuid dm_recipient_id FK
        text object_key "nullable after delete"
        text mime_type
        int size_bytes
        int duration_sec
        text delete_policy "all_played_or_ttl"
        timestamptz expires_at
        timestamptz deleted_at
    }
    ephemeral_media_views {
        uuid media_id FK
        uuid user_id FK
        uuid org_id FK
        text playback_token_hash
        timestamptz played_at
    }

    huddles ||--o{ huddle_participants : "audits"
    ephemeral_media ||--o{ ephemeral_media_views : "tracks completion"

    %% ═══════════════════════════════════════════════════
    %% PHASE 8, 9 & 10: ENTERPRISE, AI EMBEDDINGS, SERVICE DESK
    %% ═══════════════════════════════════════════════════
    custom_roles {
        uuid id PK
        uuid org_id FK
        text name
        text base_role "manager|employee"
        text[] permissions
        timestamptz deleted_at
    }
    content_embeddings {
        uuid id PK
        uuid org_id FK
        text source_type "task|doc|message"
        uuid source_id
        vector embedding "pgvector - excludes ephemeral_media"
        timestamptz updated_at
    }
    service_queues {
        uuid id PK
        uuid org_id FK
        uuid project_id FK
        text name
        jsonb sla_policy_json
        timestamptz deleted_at
    }
    service_requests {
        uuid id PK
        uuid org_id FK
        uuid queue_id FK
        uuid task_id FK
        uuid requester_id FK
        timestamptz sla_due_at
        timestamptz breached_at
        timestamptz deleted_at
    }

    organizations ||--o{ custom_roles : "defines"
    organizations ||--o{ content_embeddings : "indexes"
    service_queues ||--o{ service_requests : "routes"
```

> **Hard Boundary Reminder (Phase 7 & 9):** `ephemeral_media` has **no** foreign keys or pipelines to `content_embeddings`, no transcript/thumbnail/waveform columns, and its `object_key` is nulled and deleted from R2 as soon as all recipients finish playback or `expires_at` (≤ 72h, default 24h) passes.
