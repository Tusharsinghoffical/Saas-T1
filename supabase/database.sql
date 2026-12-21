-- ==============================================================================
-- TASQ-ONE: MASTER ALL-IN-ONE DATABASE SCHEMA & SEED SCRIPT
-- FILE: supabase/database.sql
--
-- HOW TO RUN:
-- 1. Open Supabase Dashboard: https://supabase.com/dashboard/project/aifmumudpbnovfyslwuj
-- 2. Go to SQL Editor -> New Query.
-- 3. Paste this ENTIRE file and click "RUN".
--
-- WHAT THIS SCRIPT DOES:
-- - Safe for existing databases: Keeps existing users/data intact (uses IF NOT EXISTS).
-- - Creates all tables, columns, foreign keys, and performance indexes.
-- - Sets up bulletproof auth triggers (handle_new_user) and signup RPC functions.
-- - Configures clean, non-recursive PostgreSQL Row-Level Security (RLS) policies.
-- - Enables Realtime live Kanban drag-and-drop sync.
-- - Seeds realistic starter tasks, teams, assignees, comments, and activity logs
--   linked to your existing Admin, Manager, and Employee profiles!
-- ==============================================================================

-- 1. EXTENSIONS
create extension if not exists "pgcrypto";
create extension if not exists "uuid-ossp";

-- Ensure Supabase Roles exist (required for fresh/CI Postgres, harmless no-op on Supabase Cloud)
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin;
  end if;
end $$;

-- CI / Local Postgres Auth Schema compatibility (harmless on Supabase Cloud)
do $$
begin
  if not exists (select 1 from information_schema.schemata where schema_name = 'auth') then
    create schema auth;
  end if;

  if not exists (select 1 from information_schema.tables where table_schema = 'auth' and table_name = 'users') then
    create table auth.users (
      id uuid primary key default gen_random_uuid(),
      email text unique,
      raw_user_meta_data jsonb default '{}'::jsonb,
      raw_app_meta_data jsonb default '{}'::jsonb,
      created_at timestamptz default now()
    );
  end if;

  if not exists (select 1 from pg_proc join pg_namespace on pg_proc.pronamespace = pg_namespace.oid where pg_namespace.nspname = 'auth' and proname = 'uid') then
    create function auth.uid() returns uuid as $f$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $f$ language sql stable;
  end if;

  if not exists (select 1 from pg_proc join pg_namespace on pg_proc.pronamespace = pg_namespace.oid where pg_namespace.nspname = 'auth' and proname = 'role') then
    create function auth.role() returns text as $f$
      select nullif(current_setting('request.jwt.claim.role', true), '')::text;
    $f$ language sql stable;
  end if;

  if not exists (select 1 from pg_proc join pg_namespace on pg_proc.pronamespace = pg_namespace.oid where pg_namespace.nspname = 'auth' and proname = 'jwt') then
    create function auth.jwt() returns jsonb as $f$
      select coalesce(
        nullif(current_setting('request.jwt.claims', true), '')::jsonb,
        jsonb_build_object(
          'sub', current_setting('request.jwt.claim.sub', true),
          'role', current_setting('request.jwt.claim.role', true),
          'org_id', current_setting('request.jwt.claim.org_id', true)
        )
      );
    $f$ language sql stable;
  end if;
exception
  when insufficient_privilege then
    -- On Supabase Cloud, auth schema & functions are pre-created and managed by Supabase
    null;
end $$;

-- ==============================================================================
-- 2. CORE DATABASE TABLES
-- ==============================================================================

-- 2.1 Organizations
create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid,
  timezone text default 'Asia/Kolkata',
  slack_webhook_url text,
  slack_notifications_enabled boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2.2 Profiles (Linked to auth.users and organizations)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  full_name text not null,
  role text check (role in ('admin', 'manager', 'employee', 'guest')) default 'employee',
  avatar_url text,
  position text,
  phone_number text,
  bio text,
  department text,
  notification_preferences jsonb default '{"email": true, "in_app": true}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);

-- Ensure all personal details columns exist if table was created previously
alter table public.profiles add column if not exists deleted_at timestamptz;
alter table public.profiles add column if not exists position text;
alter table public.profiles add column if not exists phone_number text;
alter table public.profiles add column if not exists bio text;
alter table public.profiles add column if not exists department text;
alter table public.profiles add column if not exists notification_preferences jsonb default '{"email": true, "in_app": true}'::jsonb;
alter table public.organizations add column if not exists slack_webhook_url text;
alter table public.organizations add column if not exists slack_notifications_enabled boolean default true;
alter table public.organizations add column if not exists size text;
alter table public.organizations add column if not exists services text;

-- Safe foreign key from organizations.created_by to profiles.id
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'organizations_created_by_fkey'
  ) then
    alter table public.organizations
    add constraint organizations_created_by_fkey
    foreign key (created_by) references public.profiles(id) on delete set null;
  end if;
exception
  when others then null;
end;
$$;
  
-- 2.3 Teams
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  name text not null,
  manager_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Ensure all columns exist on pre-existing teams table
alter table public.teams add column if not exists manager_id uuid references public.profiles(id) on delete set null;

-- 2.4 Team Members
create table if not exists public.team_members (
  team_id uuid references public.teams(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (team_id, user_id)
);

-- 2.5 Tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  title text not null,
  description text,
  status text check (status in ('pending', 'in_progress', 'in_review', 'completed')) default 'pending',
  priority text check (priority in ('low', 'medium', 'high', 'urgent')) default 'medium',
  due_date timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Ensure all columns exist on pre-existing tasks table
alter table public.tasks add column if not exists team_id uuid references public.teams(id) on delete set null;
alter table public.tasks add column if not exists priority text default 'medium';
alter table public.tasks add column if not exists due_date timestamptz;
alter table public.tasks add column if not exists created_by uuid references public.profiles(id) on delete set null;
alter table public.tasks add column if not exists updated_at timestamptz default now();
alter table public.tasks add column if not exists deleted_at timestamptz;
alter table public.tasks add column if not exists deleted_by uuid references public.profiles(id) on delete set null;

-- 2.5.1 Task Reassignments (Audit Trail of reallocation across employees and departments)
create table if not exists public.task_reassignments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks(id) on delete cascade,
  org_id uuid references public.organizations(id) on delete cascade,
  reassigned_by uuid references public.profiles(id) on delete set null,
  from_user_id uuid references public.profiles(id) on delete set null,
  to_user_id uuid references public.profiles(id) on delete set null,
  from_team_id uuid references public.teams(id) on delete set null,
  to_team_id uuid references public.teams(id) on delete set null,
  reason text,
  created_at timestamptz default now()
);

create index if not exists idx_tasks_deleted_at on public.tasks(deleted_at) where deleted_at is null;
create index if not exists idx_task_reassignments_task_id on public.task_reassignments(task_id);
create index if not exists idx_task_reassignments_org_id on public.task_reassignments(org_id);

-- 2.6 Task Assignees (Many-to-Many)
create table if not exists public.task_assignees (
  task_id uuid references public.tasks(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  primary key (task_id, user_id)
);

-- 2.7 Task Dependencies
create table if not exists public.task_dependencies (
  task_id uuid references public.tasks(id) on delete cascade,
  depends_on_task_id uuid references public.tasks(id) on delete cascade,
  primary key (task_id, depends_on_task_id)
);

-- 2.8 Task Subtasks
create table if not exists public.task_subtasks (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks(id) on delete cascade,
  title text not null,
  completed boolean default false,
  created_at timestamptz default now()
);

-- 2.9 Task Comments
create table if not exists public.task_comments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  body text not null,
  created_at timestamptz default now()
);

-- 2.10 Task Attachments (Repo URLs, Docs, Figma links)
create table if not exists public.task_attachments (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references public.tasks(id) on delete cascade,
  file_url text not null,
  file_name text,
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz default now()
);

-- 2.11 Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  type text not null,
  payload jsonb,
  read_at timestamptz,
  created_at timestamptz default now()
);

-- Ensure read_at exists on pre-existing notifications table
alter table public.notifications add column if not exists read_at timestamptz;

-- 2.12 Activity / Audit Logs
create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity text not null default 'general',
  entity_type text default 'general',
  entity_id uuid,
  diff jsonb,
  created_at timestamptz default now()
);

-- Ensure columns exist and handle legacy entity_type constraints on pre-existing activity_logs table
alter table public.activity_logs add column if not exists action text;
alter table public.activity_logs add column if not exists entity text default 'tasks';
alter table public.activity_logs add column if not exists entity_type text default 'tasks';
alter table public.activity_logs alter column entity drop not null;
alter table public.activity_logs alter column entity_type drop not null;
alter table public.activity_logs add column if not exists entity_id uuid;
alter table public.activity_logs add column if not exists diff jsonb;

-- 2.13 Slack Integrations (Optional)
create table if not exists public.slack_integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  webhook_url text not null,
  channel text,
  is_active boolean default true,
  created_at timestamptz default now()
);

-- 2.14 Subscriptions (Optional Billing)
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations(id) on delete cascade,
  plan text default 'free',
  status text default 'active',
  current_period_end timestamptz,
  created_at timestamptz default now()
);

-- Ensure profiles role check includes restricted 4th role ('guest')
do $$
declare
  v_constraint_name text;
begin
  for v_constraint_name in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%role%'
  loop
    execute format('alter table public.profiles drop constraint if exists %I', v_constraint_name);
  end loop;
  alter table public.profiles
    add constraint profiles_role_check check (role in ('admin', 'manager', 'employee', 'guest'));
exception
  when others then null;
end $$;

-- 2.15 Per-Organization Feature Flags (Default OFF)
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

-- ==============================================================================
-- 2.16 PHASE 1 WORK MANAGEMENT PARITY TABLES (JIRA / TRELLO)
-- ==============================================================================

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  key text not null check (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name text not null,
  description text,
  team_id uuid references public.teams(id) on delete set null,
  lead_user_id uuid references public.profiles(id) on delete set null,
  default_workflow_id uuid,
  next_issue_number integer not null default 1 check (next_issue_number >= 1),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_role text not null check (project_role in ('lead', 'member', 'viewer')) default 'member',
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);

create table if not exists public.workflows (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'projects_default_workflow_fkey'
  ) then
    alter table public.projects
      add constraint projects_default_workflow_fkey
      foreign key (default_workflow_id) references public.workflows(id) on delete set null;
  end if;
exception when others then null;
end $$;

create table if not exists public.workflow_statuses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  slug text not null,
  name text not null,
  category text not null check (category in ('todo', 'in_progress', 'done')),
  color text not null default '#64748b',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint workflow_statuses_wf_slug_unique unique (workflow_id, slug)
);

create table if not exists public.workflow_transitions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  workflow_id uuid not null references public.workflows(id) on delete cascade,
  from_status_id uuid not null references public.workflow_statuses(id) on delete cascade,
  to_status_id uuid not null references public.workflow_statuses(id) on delete cascade,
  name text not null,
  required_fields jsonb not null default '[]'::jsonb,
  allowed_roles text[] not null default array['admin','manager','employee']::text[],
  created_at timestamptz not null default now(),
  constraint workflow_transitions_unique unique (workflow_id, from_status_id, to_status_id)
);

create table if not exists public.sprints (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  goal text,
  state text not null check (state in ('planned', 'active', 'completed')) default 'planned',
  capacity_points integer check (capacity_points is null or capacity_points >= 0),
  start_date timestamptz,
  end_date timestamptz,
  completed_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.project_components (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  description text,
  lead_user_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.project_releases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  description text,
  status text not null check (status in ('unreleased', 'released', 'archived')) default 'unreleased',
  release_date timestamptz,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.labels (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  name text not null,
  color text not null default '#6366f1',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.task_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  name text not null,
  issue_type text not null check (issue_type in ('epic', 'story', 'task', 'bug', 'subtask')) default 'task',
  title_template text not null,
  description_template text,
  priority text not null check (priority in ('low', 'medium', 'high', 'urgent')) default 'medium',
  story_points numeric(6,2),
  default_labels text[] not null default array[]::text[],
  default_subtasks text[] not null default array[]::text[],
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.recurring_task_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  template_id uuid references public.task_templates(id) on delete set null,
  title text not null,
  description text,
  issue_type text not null check (issue_type in ('epic', 'story', 'task', 'bug', 'subtask')) default 'task',
  priority text not null check (priority in ('low', 'medium', 'high', 'urgent')) default 'medium',
  team_id uuid references public.teams(id) on delete set null,
  assignee_ids uuid[] not null default array[]::uuid[],
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly', 'cron')),
  cron_expr text,
  next_run_at timestamptz not null,
  last_run_at timestamptz,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Extend public.tasks with Phase 1 Work Management Parity columns (non-breaking)
alter table public.tasks add column if not exists project_id uuid references public.projects(id) on delete set null;
alter table public.tasks add column if not exists sprint_id uuid references public.sprints(id) on delete set null;
alter table public.tasks add column if not exists parent_task_id uuid references public.tasks(id) on delete set null;
alter table public.tasks add column if not exists issue_key text;
alter table public.tasks add column if not exists issue_type text default 'task';
alter table public.tasks add column if not exists workflow_status_id uuid references public.workflow_statuses(id) on delete set null;
alter table public.tasks add column if not exists story_points numeric(6,2);
alter table public.tasks add column if not exists original_estimate_minutes integer;
alter table public.tasks add column if not exists remaining_estimate_minutes integer;
alter table public.tasks add column if not exists time_spent_minutes integer not null default 0;
alter table public.tasks add column if not exists backlog_rank numeric(18,6) not null default 1000;
alter table public.tasks add column if not exists start_date timestamptz;
alter table public.tasks add column if not exists completed_at timestamptz;
alter table public.tasks add column if not exists component_id uuid references public.project_components(id) on delete set null;
alter table public.tasks add column if not exists release_id uuid references public.project_releases(id) on delete set null;
alter table public.tasks add column if not exists template_id uuid references public.task_templates(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'tasks_issue_type_check'
  ) then
    alter table public.tasks
      add constraint tasks_issue_type_check
      check (issue_type in ('epic', 'story', 'task', 'bug', 'subtask'));
  end if;
exception when others then null;
end $$;

create table if not exists public.task_labels (
  org_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  label_id uuid not null references public.labels(id) on delete cascade,
  primary key (task_id, label_id)
);

create table if not exists public.task_links (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  source_task_id uuid not null references public.tasks(id) on delete cascade,
  target_task_id uuid not null references public.tasks(id) on delete cascade,
  link_type text not null check (link_type in ('blocks', 'relates_to', 'duplicates')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint task_links_no_self check (source_task_id <> target_task_id),
  constraint task_links_unique unique (source_task_id, target_task_id, link_type)
);

create table if not exists public.task_work_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  minutes_spent integer not null check (minutes_spent > 0 and minutes_spent <= 144000),
  note text,
  logged_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.custom_field_definitions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  field_key text not null check (field_key ~ '^[a-z][a-z0-9_]{0,49}$'),
  field_type text not null check (field_type in (
    'text', 'long_text', 'number', 'currency', 'date',
    'dropdown', 'multi_select', 'checkbox', 'user', 'url', 'formula'
  )),
  options_json jsonb not null default '[]'::jsonb,
  formula_expr text,
  is_required boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.custom_field_values (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  field_id uuid not null references public.custom_field_definitions(id) on delete cascade,
  value_json jsonb,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint custom_field_values_unique unique (task_id, field_id)
);

create table if not exists public.project_views (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  name text not null,
  view_type text not null check (view_type in ('board', 'list', 'calendar', 'timeline')),
  is_shared boolean not null default false,
  config_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.task_watchers (
  org_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id)
);

-- Atomic issue key allocator RPC (prevents duplicate TQ-123 keys under concurrency)
create or replace function public.allocate_project_issue_key(
  p_project_id uuid,
  p_org_id uuid
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text;
  v_num integer;
begin
  update public.projects
  set next_issue_number = next_issue_number + 1,
      updated_at = now()
  where id = p_project_id
    and org_id = p_org_id
    and deleted_at is null
  returning key, next_issue_number - 1 into v_key, v_num;

  if v_key is null then
    return null;
  end if;

  return v_key || '-' || v_num::text;
end;
$$;

-- ==============================================================================
-- 2.17 PHASE 2 SEARCH & TQL PARITY TABLES + FULL-TEXT SEARCH VECTORS
-- ==============================================================================
alter table public.tasks add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(issue_key, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B')
  ) stored;

alter table public.task_comments add column if not exists search_vector tsvector
  generated always as (
    to_tsvector('english', coalesce(body, ''))
  ) stored;

alter table public.task_attachments add column if not exists search_vector tsvector
  generated always as (
    to_tsvector('english', coalesce(file_name, ''))
  ) stored;

alter table public.projects add column if not exists search_vector tsvector
  generated always as (
    setweight(to_tsvector('english', coalesce(key, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'B')
  ) stored;

create table if not exists public.saved_filters (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  tql_query text not null default '',
  filter_json jsonb not null default '{}'::jsonb,
  is_shared boolean not null default false,
  is_quick_filter boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.filter_subscriptions (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  filter_id uuid not null references public.saved_filters(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  frequency text not null check (frequency in ('daily', 'weekly')) default 'daily',
  is_active boolean not null default true,
  last_sent_at timestamptz,
  next_run_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.recent_searches (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  query_text text not null,
  scope text not null default 'all',
  created_at timestamptz not null default now()
);

-- ==============================================================================
-- 2.18 PHASE 3 REPORTING, KPIS & ANALYTICS TABLES + STATUS HISTORY TRIGGER
-- ==============================================================================
create table if not exists public.task_status_history (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  from_status text,
  to_status text not null,
  changed_by uuid references public.profiles(id) on delete set null,
  changed_at timestamptz not null default now()
);

create or replace function public.record_task_status_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.task_status_history (org_id, task_id, from_status, to_status, changed_by, changed_at)
    values (new.org_id, new.id, null, new.status, new.created_by, coalesce(new.created_at, now()));
  elsif tg_op = 'UPDATE' and old.status is distinct from new.status then
    insert into public.task_status_history (org_id, task_id, from_status, to_status, changed_by, changed_at)
    values (new.org_id, new.id, old.status, new.status, auth.uid(), now());
  end if;
  return new;
end;
$$;

drop trigger if exists trg_tasks_record_status_history on public.tasks;
create trigger trg_tasks_record_status_history
after insert or update of status on public.tasks
for each row execute function public.record_task_status_history();

create table if not exists public.analytics_reports (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  report_type text not null check (report_type in ('burndown', 'burnup', 'velocity', 'cfd', 'cycle_time', 'workload', 'custom')) default 'custom',
  config jsonb not null default '{}'::jsonb,
  is_shared boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.report_schedules (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  report_id uuid not null references public.analytics_reports(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  frequency text not null check (frequency in ('daily', 'weekly', 'monthly')) default 'weekly',
  is_active boolean not null default true,
  last_sent_at timestamptz,
  next_run_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ==============================================================================
-- 2.19 PHASE 4 AUTOMATION, PUBLIC API & INTEGRATIONS TABLES
-- ==============================================================================
create table if not exists public.automation_rules (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  name text not null,
  trigger_type text not null check (trigger_type in ('task.created', 'task.updated', 'task.status_changed', 'task.comment_added')),
  condition_json jsonb not null default '{}'::jsonb,
  action_json jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  run_count integer not null default 0,
  last_run_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.automation_runs (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  rule_id uuid not null references public.automation_rules(id) on delete cascade,
  task_id uuid references public.tasks(id) on delete set null,
  status text not null check (status in ('success', 'skipped', 'failed')),
  error_message text,
  executed_at timestamptz not null default now()
);

create table if not exists public.api_keys (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{}',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.webhook_endpoints (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  url text not null,
  secret_encrypted text not null,
  events text[] not null default '{}',
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.webhook_deliveries (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  endpoint_id uuid not null references public.webhook_endpoints(id) on delete cascade,
  event_type text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null check (status in ('pending', 'delivered', 'dead_letter')) default 'pending',
  attempts integer not null default 0,
  next_retry_at timestamptz not null default now(),
  last_status_code integer,
  last_error text,
  created_at timestamptz not null default now()
);

create table if not exists public.incoming_webhook_tokens (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  name text not null,
  token_hash text not null unique,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.integration_connections (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  provider text not null check (provider in ('slack', 'google_calendar', 'github', 'gitlab', 'figma', 'google_drive', 'email_to_task')),
  config_json jsonb not null default '{}'::jsonb,
  encrypted_tokens text,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ==============================================================================
-- 2.20 PHASE 5 MESSAGING (SLACK PARITY) & GUEST COLLABORATION TABLES
-- ==============================================================================
create table if not exists public.channels (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  topic text,
  channel_type text not null check (channel_type in ('public', 'private', 'project', 'team', 'dm', 'group_dm')) default 'public',
  project_id uuid references public.projects(id) on delete set null,
  team_id uuid references public.teams(id) on delete set null,
  is_archived boolean not null default false,
  retention_days integer,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.channel_members (
  org_id uuid not null references public.organizations(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  member_role text not null check (member_role in ('owner', 'member', 'guest')) default 'member',
  last_read_at timestamptz not null default now(),
  joined_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  parent_message_id uuid references public.messages(id) on delete cascade,
  sender_id uuid references public.profiles(id) on delete set null,
  body text not null,
  attachments_json jsonb not null default '[]'::jsonb,
  linked_task_id uuid references public.tasks(id) on delete set null,
  is_pinned boolean not null default false,
  edited_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  search_vector tsvector generated always as (to_tsvector('english', coalesce(body, ''))) stored
);

create table if not exists public.message_reactions (
  org_id uuid not null references public.organizations(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

create table if not exists public.message_bookmarks (
  org_id uuid not null references public.organizations(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.scheduled_messages (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  send_at timestamptz not null,
  sent_at timestamptz,
  status text not null check (status in ('pending', 'sent', 'cancelled')) default 'pending',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.message_reports (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null,
  status text not null check (status in ('open', 'resolved', 'dismissed')) default 'open',
  resolved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.guest_invitations (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  channel_ids uuid[] not null default '{}',
  project_ids uuid[] not null default '{}',
  expires_at timestamptz not null,
  invited_by uuid references public.profiles(id) on delete set null,
  accepted_by uuid references public.profiles(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.user_presence_settings (
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  dnd_until timestamptz,
  status_text text,
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- ==============================================================================
-- 2.21 PHASE 6 DOCS & WIKI + WHITEBOARD TABLES
-- ==============================================================================
create table if not exists public.doc_spaces (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  key text not null,
  name text not null,
  description text,
  is_private boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.doc_pages (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  space_id uuid not null references public.doc_spaces(id) on delete cascade,
  parent_page_id uuid references public.doc_pages(id) on delete set null,
  title text not null,
  slug text not null,
  content_html text not null default '',
  content_markdown text not null default '',
  position integer not null default 0,
  is_template boolean not null default false,
  linked_task_ids uuid[] not null default '{}',
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  search_vector tsvector generated always as (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(content_markdown, '')), 'B')
  ) stored
);

create table if not exists public.doc_page_versions (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  page_id uuid not null references public.doc_pages(id) on delete cascade,
  version_number integer not null,
  title text not null,
  content_html text not null default '',
  content_markdown text not null default '',
  edited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.doc_comments (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  page_id uuid not null references public.doc_pages(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  anchor_text text,
  body text not null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.doc_page_permissions (
  org_id uuid not null references public.organizations(id) on delete cascade,
  page_id uuid not null references public.doc_pages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  permission text not null check (permission in ('view', 'edit')) default 'view',
  primary key (page_id, user_id)
);

create table if not exists public.whiteboards (
  id uuid primary key default uuid_generate_v4(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  space_id uuid references public.doc_spaces(id) on delete cascade,
  title text not null,
  canvas_json jsonb not null default '{"nodes":[]}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ==============================================================================
-- 3. PERFORMANCE INDEXES
-- ==============================================================================
create index if not exists idx_org_feature_flags_org_id on public.org_feature_flags(org_id);
create unique index if not exists idx_projects_org_key_active on public.projects(org_id, key) where deleted_at is null;
create index if not exists idx_projects_org_id on public.projects(org_id);
create index if not exists idx_project_members_org_user on public.project_members(org_id, user_id);
create index if not exists idx_workflows_org_project on public.workflows(org_id, project_id);
create index if not exists idx_workflow_statuses_wf on public.workflow_statuses(workflow_id, position);
create index if not exists idx_sprints_org_project on public.sprints(org_id, project_id, state) where deleted_at is null;
create unique index if not exists idx_tasks_org_issue_key on public.tasks(org_id, issue_key) where issue_key is not null;
create index if not exists idx_tasks_org_project_rank on public.tasks(org_id, project_id, backlog_rank) where deleted_at is null;
create index if not exists idx_tasks_parent on public.tasks(parent_task_id) where deleted_at is null;
create index if not exists idx_tasks_sprint on public.tasks(sprint_id) where deleted_at is null;
create index if not exists idx_task_links_org_source on public.task_links(org_id, source_task_id);
create index if not exists idx_task_links_org_target on public.task_links(org_id, target_task_id);
create index if not exists idx_task_work_logs_org_task on public.task_work_logs(org_id, task_id) where deleted_at is null;
create unique index if not exists idx_custom_fields_project_key on public.custom_field_definitions(project_id, field_key) where deleted_at is null;
create index if not exists idx_custom_field_values_task on public.custom_field_values(org_id, task_id);
create index if not exists idx_project_views_org_project on public.project_views(org_id, project_id) where deleted_at is null;
create index if not exists idx_labels_org_project on public.labels(org_id, project_id) where deleted_at is null;
create index if not exists idx_recurring_rules_due on public.recurring_task_rules(next_run_at) where is_active = true and deleted_at is null;
create index if not exists idx_tasks_search_vector on public.tasks using gin(search_vector);
create index if not exists idx_task_comments_search_vector on public.task_comments using gin(search_vector);
create index if not exists idx_task_attachments_search_vector on public.task_attachments using gin(search_vector);
create index if not exists idx_projects_search_vector on public.projects using gin(search_vector);
create index if not exists idx_saved_filters_org_user on public.saved_filters(org_id, user_id) where deleted_at is null;
create index if not exists idx_filter_subscriptions_due on public.filter_subscriptions(next_run_at) where is_active = true and deleted_at is null;
create index if not exists idx_recent_searches_org_user on public.recent_searches(org_id, user_id, created_at desc);
create index if not exists idx_task_status_history_org_task on public.task_status_history(org_id, task_id, changed_at);
create index if not exists idx_analytics_reports_org_user on public.analytics_reports(org_id, user_id) where deleted_at is null;
create index if not exists idx_report_schedules_due on public.report_schedules(next_run_at) where is_active = true and deleted_at is null;
create index if not exists idx_automation_rules_org_trigger on public.automation_rules(org_id, trigger_type) where is_active = true and deleted_at is null;
create index if not exists idx_automation_runs_org_rule on public.automation_runs(org_id, rule_id, executed_at desc);
create index if not exists idx_api_keys_org_active on public.api_keys(org_id) where revoked_at is null;
create index if not exists idx_webhook_endpoints_org on public.webhook_endpoints(org_id) where is_active = true and deleted_at is null;
create index if not exists idx_webhook_deliveries_retry on public.webhook_deliveries(status, next_retry_at) where status = 'pending';
create index if not exists idx_integration_connections_org on public.integration_connections(org_id, provider) where deleted_at is null;
create index if not exists idx_channels_org_type on public.channels(org_id, channel_type) where deleted_at is null;
create index if not exists idx_channel_members_org_user on public.channel_members(org_id, user_id);
create index if not exists idx_messages_channel_created on public.messages(org_id, channel_id, created_at desc) where deleted_at is null;
create index if not exists idx_messages_parent on public.messages(parent_message_id) where deleted_at is null;
create index if not exists idx_messages_search_vector on public.messages using gin(search_vector);
create index if not exists idx_scheduled_messages_due on public.scheduled_messages(send_at) where status = 'pending' and deleted_at is null;
create index if not exists idx_guest_invitations_org_email on public.guest_invitations(org_id, email) where revoked_at is null;
create unique index if not exists idx_doc_spaces_org_key on public.doc_spaces(org_id, key) where deleted_at is null;
create index if not exists idx_doc_pages_space on public.doc_pages(org_id, space_id, position) where deleted_at is null;
create index if not exists idx_doc_pages_search_vector on public.doc_pages using gin(search_vector);
create index if not exists idx_doc_versions_page on public.doc_page_versions(org_id, page_id, version_number desc);
create index if not exists idx_profiles_org on public.profiles(org_id);
create index if not exists idx_profiles_active on public.profiles(org_id) where deleted_at is null;
create index if not exists idx_teams_org on public.teams(org_id);
create index if not exists idx_team_members_user on public.team_members(user_id);
create index if not exists idx_tasks_org_status on public.tasks(org_id, status);
create index if not exists idx_tasks_org_due_date on public.tasks(org_id, due_date);
create index if not exists idx_task_assignees_user on public.task_assignees(user_id);
create index if not exists idx_task_comments_task on public.task_comments(task_id);
create index if not exists idx_task_attachments_task on public.task_attachments(task_id);
create index if not exists idx_notifications_user_read on public.notifications(user_id, read_at);
create index if not exists idx_activity_logs_org_created on public.activity_logs(org_id, created_at desc);

-- Realtime delete emission for live Kanban sync
alter table if exists public.tasks replica identity full;

-- ==============================================================================
-- 4. BULLETPROOF AUTH TRIGGERS & RPC
-- ==============================================================================

-- 4.1 Auto create Profile and Org on new user signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
  v_org_name text;
  v_full_name text;
  v_role text;
  v_raw_org text;
begin
  v_org_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'org_name'), ''),
    nullif(trim(new.raw_app_meta_data->>'org_name'), ''),
    split_part(new.email, '@', 1) || ' Workspace'
  );
  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_app_meta_data->>'full_name'), ''),
    split_part(new.email, '@', 1)
  );
  v_role := coalesce(
    new.raw_app_meta_data->>'role',
    new.raw_user_meta_data->>'role',
    'admin'
  );
  if v_role not in ('admin', 'manager', 'employee', 'guest') then
    v_role := 'employee';
  end if;

  v_raw_org := coalesce(new.raw_app_meta_data->>'org_id', new.raw_user_meta_data->>'org_id');
  if v_raw_org is not null and v_raw_org ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if exists (select 1 from public.organizations where id = v_raw_org::uuid) then
      v_org_id := v_raw_org::uuid;
    end if;
  end if;

  -- STRICT MULTI-TENANT ISOLATION: Never attach a new user to another tenant via LIMIT 1.
  -- If no valid org_id was explicitly supplied, always create a dedicated organization for this user.
  if v_org_id is null then
    select id into v_org_id from public.organizations where created_by = new.id limit 1;
    if v_org_id is null then
      insert into public.organizations (name, timezone, created_by)
      values (v_org_name, 'Asia/Kolkata', new.id)
      returning id into v_org_id;
    end if;
  end if;

  insert into public.profiles (id, org_id, full_name, role, created_at)
  values (new.id, v_org_id, v_full_name, v_role, now())
  on conflict (id) do update set
    org_id = coalesce(public.profiles.org_id, excluded.org_id),
    full_name = coalesce(public.profiles.full_name, excluded.full_name),
    role = coalesce(public.profiles.role, excluded.role);

  return new;
exception
  when others then
    return new;
end;
$$;

do $$
begin
  drop trigger if exists on_auth_user_created on auth.users;
  create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();
exception
  when others then null;
end $$;

-- 4.1.1 Auto-cleanup Auth User when Profile/Org is hard-deleted from Table Editor
create or replace function public.delete_auth_user_on_profile_delete()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  delete from auth.users where id = old.id;
  return old;
exception
  when others then
    return old;
end;
$$;

do $$
begin
  drop trigger if exists on_profile_deleted_auth_cleanup on public.profiles;
  create trigger on_profile_deleted_auth_cleanup
  after delete on public.profiles
  for each row
  execute function public.delete_auth_user_on_profile_delete();
exception
  when others then null;
end $$;

-- 4.2 Dedicated Atomic Signup RPC
create or replace function public.signup_organization_admin(
  p_org_name text,
  p_user_id uuid,
  p_full_name text,
  p_timezone text default 'Asia/Kolkata'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org_id uuid;
begin
  insert into public.organizations (name, timezone, created_by)
  values (p_org_name, coalesce(p_timezone, 'Asia/Kolkata'), p_user_id)
  returning id into v_org_id;

  insert into public.profiles (id, org_id, full_name, role)
  values (p_user_id, v_org_id, p_full_name, 'admin')
  on conflict (id) do update set
    org_id = excluded.org_id,
    full_name = excluded.full_name,
    role = 'admin';

  insert into public.teams (org_id, name)
  values (v_org_id, 'Engineering & Product');

  return jsonb_build_object('org_id', v_org_id, 'user_id', p_user_id);
end;
$$;

-- 4.3 Custom Access Token Hook
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  claims jsonb;
  user_role text;
  user_org_id uuid;
begin
  select role, org_id into user_role, user_org_id
  from public.profiles
  where id = (event->>'user_id')::uuid and deleted_at is null;

  claims := event->'claims';

  -- Preserve standard PostgreSQL 'role' ('authenticated') so PostgREST does not fail.
  -- Store application user role into 'user_role' and 'app_metadata'
  if user_role is not null then
    claims := jsonb_set(claims, '{user_role}', to_jsonb(user_role));
    if (claims ? 'app_metadata') then
      claims := jsonb_set(claims, '{app_metadata,role}', to_jsonb(user_role));
    end if;
  end if;

  if user_org_id is not null then
    claims := jsonb_set(claims, '{org_id}', to_jsonb(user_org_id));
    if (claims ? 'app_metadata') then
      claims := jsonb_set(claims, '{app_metadata,org_id}', to_jsonb(user_org_id));
    end if;
  end if;

  event := jsonb_set(event, '{claims}', claims);
  return event;
end;
$$;

-- 4.4 PostgreSQL Role Aliases for Backward Compatibility
-- Prevents "role admin/employee/manager does not exist" for any existing JWTs
do $$
begin
  if not exists (select from pg_roles where rolname = 'admin') then
    create role admin inherit in role authenticated;
  end if;
  if not exists (select from pg_roles where rolname = 'manager') then
    create role manager inherit in role authenticated;
  end if;
  if not exists (select from pg_roles where rolname = 'employee') then
    create role employee inherit in role authenticated;
  end if;
  if not exists (select from pg_roles where rolname = 'guest') then
    create role guest inherit in role authenticated;
  end if;
exception
  when others then null;
end $$;

grant anon, authenticated, service_role to admin, manager, employee, guest;
do $$
begin
  if exists (select from pg_roles where rolname = 'authenticator') then
    grant admin, manager, employee, guest to authenticator;
  end if;
end $$;
grant all on all tables in schema public to admin, manager, employee, guest;
grant all on all sequences in schema public to admin, manager, employee, guest;
grant all on all routines in schema public to admin, manager, employee, guest;

-- ==============================================================================
-- 5. ROW-LEVEL SECURITY (RLS) POLICIES & HELPER FUNCTIONS
-- ==============================================================================

-- 5.1 Helper functions (SECURITY DEFINER to prevent infinite recursion)
create or replace function public.current_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.org_id', true), '')::uuid,
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'org_id')::uuid,
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'app_metadata' ->> 'org_id')::uuid,
    (select p.org_id from public.profiles p where p.id = auth.uid() and p.deleted_at is null limit 1)
  );
$$;

create or replace function public.current_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.user_role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'user_role'),
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb -> 'app_metadata' ->> 'role'),
    (select p.role from public.profiles p where p.id = auth.uid() and p.deleted_at is null limit 1),
    'employee'
  );
$$;

create or replace function public.current_user_role()
returns text
language sql
stable
as $$
  select public.current_role();
$$;

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignees enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.task_subtasks enable row level security;
alter table public.task_comments enable row level security;
alter table public.task_attachments enable row level security;
alter table public.notifications enable row level security;
alter table public.activity_logs enable row level security;
alter table public.org_feature_flags enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.workflows enable row level security;
alter table public.workflow_statuses enable row level security;
alter table public.workflow_transitions enable row level security;
alter table public.sprints enable row level security;
alter table public.project_components enable row level security;
alter table public.project_releases enable row level security;
alter table public.labels enable row level security;
alter table public.task_labels enable row level security;
alter table public.task_links enable row level security;
alter table public.task_work_logs enable row level security;
alter table public.custom_field_definitions enable row level security;
alter table public.custom_field_values enable row level security;
alter table public.project_views enable row level security;
alter table public.task_watchers enable row level security;
alter table public.task_templates enable row level security;
alter table public.recurring_task_rules enable row level security;
alter table public.saved_filters enable row level security;
alter table public.filter_subscriptions enable row level security;
alter table public.recent_searches enable row level security;
alter table public.task_status_history enable row level security;
alter table public.analytics_reports enable row level security;
alter table public.report_schedules enable row level security;
alter table public.automation_rules enable row level security;
alter table public.automation_runs enable row level security;
alter table public.api_keys enable row level security;
alter table public.webhook_endpoints enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.incoming_webhook_tokens enable row level security;
alter table public.integration_connections enable row level security;
alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_bookmarks enable row level security;
alter table public.scheduled_messages enable row level security;
alter table public.message_reports enable row level security;
alter table public.guest_invitations enable row level security;
alter table public.user_presence_settings enable row level security;
alter table public.doc_spaces enable row level security;
alter table public.doc_pages enable row level security;
alter table public.doc_page_versions enable row level security;
alter table public.doc_comments enable row level security;
alter table public.doc_page_permissions enable row level security;
alter table public.whiteboards enable row level security;

-- Organizations RLS
drop policy if exists "organizations_select_policy" on public.organizations;
drop policy if exists "Users can view their organization" on public.organizations;
create policy "organizations_select_policy"
on public.organizations for select to authenticated
using (
  (id = public.current_org_id() and public.current_role() <> 'guest')
  or created_by = auth.uid()
);

drop policy if exists "organizations_update_policy" on public.organizations;
drop policy if exists "Admins can update their organization" on public.organizations;
create policy "organizations_update_policy"
on public.organizations for update to authenticated
using (
  (id = public.current_org_id() or created_by = auth.uid())
  and public.current_role() = 'admin'
);

-- Profiles RLS (Completely non-recursive; guests can only see own profile)
drop policy if exists "profiles_select_policy" on public.profiles;
drop policy if exists "Users can read profiles in their workspace" on public.profiles;
create policy "profiles_select_policy"
on public.profiles for select to authenticated
using (
  id = auth.uid()
  or (org_id = public.current_org_id() and public.current_role() <> 'guest')
);

drop policy if exists "profiles_insert_policy" on public.profiles;
drop policy if exists "Admins can insert profiles in their workspace" on public.profiles;
create policy "profiles_insert_policy"
on public.profiles for insert to authenticated
with check (
  id = auth.uid()
  or (
    org_id = public.current_org_id()
    and public.current_role() = 'admin'
  )
);

drop policy if exists "profiles_update_policy" on public.profiles;
drop policy if exists "profiles_self_update_policy" on public.profiles;
drop policy if exists "profiles_admin_update_policy" on public.profiles;
drop policy if exists "Users can update own profile or admins can update org profiles" on public.profiles;
create policy "profiles_update_policy"
on public.profiles for update to authenticated
using (
  id = auth.uid()
  or (
    org_id = public.current_org_id()
    and public.current_role() = 'admin'
  )
)
with check (
  (
    id = auth.uid()
    and role = public.current_role()
    and org_id = public.current_org_id()
  )
  or (
    org_id = public.current_org_id()
    and public.current_role() = 'admin'
  )
);

drop policy if exists "profiles_delete_policy" on public.profiles;
create policy "profiles_delete_policy"
on public.profiles for delete to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() = 'admin'
);

-- Teams RLS
drop policy if exists "teams_select_policy" on public.teams;
drop policy if exists "Users can view teams in their org" on public.teams;
create policy "teams_select_policy"
on public.teams for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "teams_insert_policy" on public.teams;
create policy "teams_insert_policy"
on public.teams for insert to authenticated
with check (
  org_id = public.current_org_id()
  and public.current_role() in ('admin', 'manager', 'authenticated')
);

drop policy if exists "teams_update_policy" on public.teams;
drop policy if exists "Admins and managers can manage teams" on public.teams;
create policy "teams_update_policy"
on public.teams for update to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() in ('admin', 'manager', 'authenticated')
);

drop policy if exists "teams_delete_policy" on public.teams;
create policy "teams_delete_policy"
on public.teams for delete to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() in ('admin', 'authenticated')
);

-- Team Members RLS
drop policy if exists "team_members_select_policy" on public.team_members;
drop policy if exists "Users can view team members in their org" on public.team_members;
create policy "team_members_select_policy"
on public.team_members for select to authenticated
using (
  exists (
    select 1 from public.teams t
    where t.id = team_members.team_id
    and t.org_id = public.current_org_id()
  )
);

drop policy if exists "team_members_insert_policy" on public.team_members;
create policy "team_members_insert_policy"
on public.team_members for insert to authenticated
with check (
  exists (
    select 1 from public.teams t
    where t.id = team_members.team_id
    and t.org_id = public.current_org_id()
  )
);

drop policy if exists "team_members_delete_policy" on public.team_members;
create policy "team_members_delete_policy"
on public.team_members for delete to authenticated
using (
  exists (
    select 1 from public.teams t
    where t.id = team_members.team_id
    and t.org_id = public.current_org_id()
  )
);

-- Tasks RLS (Guests denied broad task access; scoped via project/channel membership in Phase 1/5)
drop policy if exists "tasks_select_policy" on public.tasks;
drop policy if exists "Users can view tasks in their org" on public.tasks;
create policy "tasks_select_policy"
on public.tasks for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "tasks_insert_policy" on public.tasks;
drop policy if exists "Users can insert tasks in their org" on public.tasks;
create policy "tasks_insert_policy"
on public.tasks for insert to authenticated
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
);

drop policy if exists "tasks_update_policy" on public.tasks;
drop policy if exists "Users can update tasks in their org" on public.tasks;
create policy "tasks_update_policy"
on public.tasks for update to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
);

drop policy if exists "tasks_delete_policy" on public.tasks;
drop policy if exists "Users can delete tasks in their org" on public.tasks;
create policy "tasks_delete_policy"
on public.tasks for delete to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() in ('admin', 'manager', 'authenticated')
);

-- Task Assignees RLS
drop policy if exists "task_assignees_select_policy" on public.task_assignees;
drop policy if exists "Users can view task assignees in their org" on public.task_assignees;
create policy "task_assignees_select_policy"
on public.task_assignees for select to authenticated
using (
  exists (
    select 1 from public.tasks t
    where t.id = task_assignees.task_id
    and t.org_id = public.current_org_id()
  )
);

drop policy if exists "task_assignees_all_policy" on public.task_assignees;
drop policy if exists "Users can manage task assignees in their org" on public.task_assignees;
create policy "task_assignees_all_policy"
on public.task_assignees for all to authenticated
using (
  exists (
    select 1 from public.tasks t
    where t.id = task_assignees.task_id
    and t.org_id = public.current_org_id()
  )
);

-- Task Subtasks, Comments & Attachments RLS
drop policy if exists "task_subtasks_policy" on public.task_subtasks;
drop policy if exists "Users can view subtasks in their org" on public.task_subtasks;
create policy "task_subtasks_policy"
on public.task_subtasks for all to authenticated
using (
  exists (
    select 1 from public.tasks t
    where t.id = task_subtasks.task_id
    and t.org_id = public.current_org_id()
  )
);

drop policy if exists "task_comments_policy" on public.task_comments;
drop policy if exists "Users can view comments in their org" on public.task_comments;
create policy "task_comments_policy"
on public.task_comments for all to authenticated
using (
  exists (
    select 1 from public.tasks t
    where t.id = task_comments.task_id
    and t.org_id = public.current_org_id()
  )
);

drop policy if exists "task_attachments_policy" on public.task_attachments;
drop policy if exists "Users can view attachments in their org" on public.task_attachments;
create policy "task_attachments_policy"
on public.task_attachments for all to authenticated
using (
  exists (
    select 1 from public.tasks t
    where t.id = task_attachments.task_id
    and t.org_id = public.current_org_id()
  )
);

-- Activity Logs & Notifications RLS
drop policy if exists "activity_logs_policy" on public.activity_logs;
drop policy if exists "Users can view activity logs in their org" on public.activity_logs;
create policy "activity_logs_policy"
on public.activity_logs for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
);

drop policy if exists "activity_logs_insert_policy" on public.activity_logs;
create policy "activity_logs_insert_policy"
on public.activity_logs for insert to authenticated
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
);

-- Feature Flags RLS (Org-scoped read for non-guests; mutations strictly admin-only)
drop policy if exists "org_feature_flags_select_policy" on public.org_feature_flags;
create policy "org_feature_flags_select_policy"
on public.org_feature_flags for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
);

drop policy if exists "org_feature_flags_insert_policy" on public.org_feature_flags;
create policy "org_feature_flags_insert_policy"
on public.org_feature_flags for insert to authenticated
with check (
  org_id = public.current_org_id()
  and public.current_role() = 'admin'
);

drop policy if exists "org_feature_flags_update_policy" on public.org_feature_flags;
create policy "org_feature_flags_update_policy"
on public.org_feature_flags for update to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() = 'admin'
)
with check (
  org_id = public.current_org_id()
  and public.current_role() = 'admin'
);

drop policy if exists "org_feature_flags_delete_policy" on public.org_feature_flags;
create policy "org_feature_flags_delete_policy"
on public.org_feature_flags for delete to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() = 'admin'
);

-- Phase 1 Work Management RLS Policies (Tenant Isolated & Guest Confined)
drop policy if exists "projects_select_policy" on public.projects;
create policy "projects_select_policy" on public.projects for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "projects_write_policy" on public.projects;
create policy "projects_write_policy" on public.projects for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "project_members_select_policy" on public.project_members;
create policy "project_members_select_policy" on public.project_members for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "project_members_write_policy" on public.project_members;
create policy "project_members_write_policy" on public.project_members for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "workflows_select_policy" on public.workflows;
create policy "workflows_select_policy" on public.workflows for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "workflows_write_policy" on public.workflows;
create policy "workflows_write_policy" on public.workflows for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "workflow_statuses_select_policy" on public.workflow_statuses;
create policy "workflow_statuses_select_policy" on public.workflow_statuses for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "workflow_statuses_write_policy" on public.workflow_statuses;
create policy "workflow_statuses_write_policy" on public.workflow_statuses for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "workflow_transitions_select_policy" on public.workflow_transitions;
create policy "workflow_transitions_select_policy" on public.workflow_transitions for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "workflow_transitions_write_policy" on public.workflow_transitions;
create policy "workflow_transitions_write_policy" on public.workflow_transitions for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "sprints_select_policy" on public.sprints;
create policy "sprints_select_policy" on public.sprints for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "sprints_write_policy" on public.sprints;
create policy "sprints_write_policy" on public.sprints for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "project_components_select_policy" on public.project_components;
create policy "project_components_select_policy" on public.project_components for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "project_components_write_policy" on public.project_components;
create policy "project_components_write_policy" on public.project_components for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "project_releases_select_policy" on public.project_releases;
create policy "project_releases_select_policy" on public.project_releases for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "project_releases_write_policy" on public.project_releases;
create policy "project_releases_write_policy" on public.project_releases for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "labels_select_policy" on public.labels;
create policy "labels_select_policy" on public.labels for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "labels_write_policy" on public.labels;
create policy "labels_write_policy" on public.labels for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "task_labels_policy" on public.task_labels;
create policy "task_labels_policy" on public.task_labels for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "task_links_policy" on public.task_links;
create policy "task_links_policy" on public.task_links for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "task_work_logs_select_policy" on public.task_work_logs;
create policy "task_work_logs_select_policy" on public.task_work_logs for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "task_work_logs_insert_policy" on public.task_work_logs;
create policy "task_work_logs_insert_policy" on public.task_work_logs for insert to authenticated
with check (org_id = public.current_org_id() and public.current_role() <> 'guest' and user_id = auth.uid());
drop policy if exists "task_work_logs_update_policy" on public.task_work_logs;
create policy "task_work_logs_update_policy" on public.task_work_logs for update to authenticated
using (org_id = public.current_org_id() and (user_id = auth.uid() or public.current_role() in ('admin', 'manager')))
with check (org_id = public.current_org_id() and (user_id = auth.uid() or public.current_role() in ('admin', 'manager')));

drop policy if exists "custom_field_definitions_select_policy" on public.custom_field_definitions;
create policy "custom_field_definitions_select_policy" on public.custom_field_definitions for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "custom_field_definitions_write_policy" on public.custom_field_definitions;
create policy "custom_field_definitions_write_policy" on public.custom_field_definitions for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "custom_field_values_policy" on public.custom_field_values;
create policy "custom_field_values_policy" on public.custom_field_values for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "project_views_select_policy" on public.project_views;
create policy "project_views_select_policy" on public.project_views for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest' and (is_shared = true or user_id = auth.uid()));
drop policy if exists "project_views_write_policy" on public.project_views;
create policy "project_views_write_policy" on public.project_views for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest' and ((is_shared = false and user_id = auth.uid()) or (is_shared = true and public.current_role() in ('admin', 'manager'))))
with check (org_id = public.current_org_id() and public.current_role() <> 'guest' and ((is_shared = false and user_id = auth.uid()) or (is_shared = true and public.current_role() in ('admin', 'manager'))));

drop policy if exists "task_watchers_policy" on public.task_watchers;
create policy "task_watchers_policy" on public.task_watchers for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest' and (user_id = auth.uid() or public.current_role() in ('admin', 'manager')))
with check (org_id = public.current_org_id() and public.current_role() <> 'guest' and (user_id = auth.uid() or public.current_role() in ('admin', 'manager')));

drop policy if exists "task_templates_select_policy" on public.task_templates;
create policy "task_templates_select_policy" on public.task_templates for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "task_templates_write_policy" on public.task_templates;
create policy "task_templates_write_policy" on public.task_templates for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "recurring_task_rules_select_policy" on public.recurring_task_rules;
create policy "recurring_task_rules_select_policy" on public.recurring_task_rules for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');
drop policy if exists "recurring_task_rules_write_policy" on public.recurring_task_rules;
create policy "recurring_task_rules_write_policy" on public.recurring_task_rules for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

-- Phase 2 Search RLS Policies (Tenant Isolated & Guest Confined)
drop policy if exists "saved_filters_select_policy" on public.saved_filters;
create policy "saved_filters_select_policy" on public.saved_filters for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and deleted_at is null
  and (is_shared = true or user_id = auth.uid())
);
drop policy if exists "saved_filters_insert_policy" on public.saved_filters;
create policy "saved_filters_insert_policy" on public.saved_filters for insert to authenticated
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
  and (is_shared = false or public.current_role() in ('admin', 'manager'))
);
drop policy if exists "saved_filters_update_policy" on public.saved_filters;
create policy "saved_filters_update_policy" on public.saved_filters for update to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and (user_id = auth.uid() or public.current_role() = 'admin')
)
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
);
drop policy if exists "saved_filters_delete_policy" on public.saved_filters;
create policy "saved_filters_delete_policy" on public.saved_filters for delete to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and (user_id = auth.uid() or public.current_role() = 'admin')
);

drop policy if exists "filter_subscriptions_select_policy" on public.filter_subscriptions;
create policy "filter_subscriptions_select_policy" on public.filter_subscriptions for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
);
drop policy if exists "filter_subscriptions_write_policy" on public.filter_subscriptions;
create policy "filter_subscriptions_write_policy" on public.filter_subscriptions for all to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
)
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
);

-- Phase 3 Reporting & Analytics RLS Policies (Tenant Isolated & Guest Confined)
drop policy if exists "task_status_history_select_policy" on public.task_status_history;
create policy "task_status_history_select_policy" on public.task_status_history for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "analytics_reports_select_policy" on public.analytics_reports;
create policy "analytics_reports_select_policy" on public.analytics_reports for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and deleted_at is null
  and (is_shared = true or user_id = auth.uid())
);
drop policy if exists "analytics_reports_insert_policy" on public.analytics_reports;
create policy "analytics_reports_insert_policy" on public.analytics_reports for insert to authenticated
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
  and (is_shared = false or public.current_role() in ('admin', 'manager'))
);
drop policy if exists "analytics_reports_update_policy" on public.analytics_reports;
create policy "analytics_reports_update_policy" on public.analytics_reports for update to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and (user_id = auth.uid() or public.current_role() = 'admin')
)
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
);
drop policy if exists "analytics_reports_delete_policy" on public.analytics_reports;
create policy "analytics_reports_delete_policy" on public.analytics_reports for delete to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and (user_id = auth.uid() or public.current_role() = 'admin')
);

drop policy if exists "report_schedules_select_policy" on public.report_schedules;
create policy "report_schedules_select_policy" on public.report_schedules for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
);
drop policy if exists "report_schedules_write_policy" on public.report_schedules;
create policy "report_schedules_write_policy" on public.report_schedules for all to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
)
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
);

drop policy if exists "recent_searches_select_policy" on public.recent_searches;
create policy "recent_searches_select_policy" on public.recent_searches for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
);
drop policy if exists "recent_searches_write_policy" on public.recent_searches;
create policy "recent_searches_write_policy" on public.recent_searches for all to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
)
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
);

-- Phase 3 Reporting & Analytics RLS Policies (Tenant Isolated & Guest Confined)
drop policy if exists "task_status_history_select_policy" on public.task_status_history;
create policy "task_status_history_select_policy" on public.task_status_history for select to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "analytics_reports_select_policy" on public.analytics_reports;
create policy "analytics_reports_select_policy" on public.analytics_reports for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and deleted_at is null
  and (is_shared = true or user_id = auth.uid())
);
drop policy if exists "analytics_reports_insert_policy" on public.analytics_reports;
create policy "analytics_reports_insert_policy" on public.analytics_reports for insert to authenticated
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
  and (is_shared = false or public.current_role() in ('admin', 'manager'))
);
drop policy if exists "analytics_reports_update_policy" on public.analytics_reports;
create policy "analytics_reports_update_policy" on public.analytics_reports for update to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and (user_id = auth.uid() or public.current_role() = 'admin')
)
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
);
drop policy if exists "analytics_reports_delete_policy" on public.analytics_reports;
create policy "analytics_reports_delete_policy" on public.analytics_reports for delete to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and (user_id = auth.uid() or public.current_role() = 'admin')
);

drop policy if exists "report_schedules_select_policy" on public.report_schedules;
create policy "report_schedules_select_policy" on public.report_schedules for select to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
);
drop policy if exists "report_schedules_write_policy" on public.report_schedules;
create policy "report_schedules_write_policy" on public.report_schedules for all to authenticated
using (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
)
with check (
  org_id = public.current_org_id()
  and public.current_role() <> 'guest'
  and user_id = auth.uid()
);

-- Phase 4 Automation, Public API & Integrations RLS Policies
drop policy if exists "automation_rules_select_policy" on public.automation_rules;
create policy "automation_rules_select_policy" on public.automation_rules for select to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager') and deleted_at is null);
drop policy if exists "automation_rules_write_policy" on public.automation_rules;
create policy "automation_rules_write_policy" on public.automation_rules for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "automation_runs_select_policy" on public.automation_runs;
create policy "automation_runs_select_policy" on public.automation_runs for select to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "api_keys_admin_policy" on public.api_keys;
create policy "api_keys_admin_policy" on public.api_keys for all to authenticated
using (org_id = public.current_org_id() and public.current_role() = 'admin')
with check (org_id = public.current_org_id() and public.current_role() = 'admin');

drop policy if exists "webhook_endpoints_admin_policy" on public.webhook_endpoints;
create policy "webhook_endpoints_admin_policy" on public.webhook_endpoints for all to authenticated
using (org_id = public.current_org_id() and public.current_role() = 'admin')
with check (org_id = public.current_org_id() and public.current_role() = 'admin');

drop policy if exists "webhook_deliveries_admin_select" on public.webhook_deliveries;
create policy "webhook_deliveries_admin_select" on public.webhook_deliveries for select to authenticated
using (org_id = public.current_org_id() and public.current_role() = 'admin');

drop policy if exists "incoming_webhook_tokens_admin_policy" on public.incoming_webhook_tokens;
create policy "incoming_webhook_tokens_admin_policy" on public.incoming_webhook_tokens for all to authenticated
using (org_id = public.current_org_id() and public.current_role() = 'admin')
with check (org_id = public.current_org_id() and public.current_role() = 'admin');

drop policy if exists "integration_connections_admin_policy" on public.integration_connections;
create policy "integration_connections_admin_policy" on public.integration_connections for all to authenticated
using (org_id = public.current_org_id() and public.current_role() = 'admin')
with check (org_id = public.current_org_id() and public.current_role() = 'admin');

-- Phase 5 Messaging & Guest Confinement RLS Policies
drop policy if exists "channels_select_policy" on public.channels;
create policy "channels_select_policy" on public.channels for select to authenticated
using (
  org_id = public.current_org_id()
  and deleted_at is null
  and (
    (channel_type = 'public' and public.current_role() <> 'guest')
    or exists (
      select 1 from public.channel_members cm
      where cm.channel_id = channels.id and cm.user_id = auth.uid()
    )
  )
);
drop policy if exists "channels_write_policy" on public.channels;
create policy "channels_write_policy" on public.channels for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "channel_members_select_policy" on public.channel_members;
create policy "channel_members_select_policy" on public.channel_members for select to authenticated
using (
  org_id = public.current_org_id()
  and (user_id = auth.uid() or public.current_role() <> 'guest')
);
drop policy if exists "channel_members_write_policy" on public.channel_members;
create policy "channel_members_write_policy" on public.channel_members for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "messages_select_policy" on public.messages;
create policy "messages_select_policy" on public.messages for select to authenticated
using (
  org_id = public.current_org_id()
  and deleted_at is null
  and (
    exists (
      select 1 from public.channels c
      where c.id = messages.channel_id
        and c.org_id = public.current_org_id()
        and (
          (c.channel_type = 'public' and public.current_role() <> 'guest')
          or exists (
            select 1 from public.channel_members cm
            where cm.channel_id = c.id and cm.user_id = auth.uid()
          )
        )
    )
  )
);
drop policy if exists "messages_insert_policy" on public.messages;
create policy "messages_insert_policy" on public.messages for insert to authenticated
with check (
  org_id = public.current_org_id()
  and sender_id = auth.uid()
  and exists (
    select 1 from public.channels c
    where c.id = messages.channel_id
      and c.org_id = public.current_org_id()
      and (
        (c.channel_type = 'public' and public.current_role() <> 'guest')
        or exists (
          select 1 from public.channel_members cm
          where cm.channel_id = c.id and cm.user_id = auth.uid()
        )
      )
  )
);
drop policy if exists "messages_update_policy" on public.messages;
create policy "messages_update_policy" on public.messages for update to authenticated
using (
  org_id = public.current_org_id()
  and (sender_id = auth.uid() or public.current_role() = 'admin')
);

drop policy if exists "message_reactions_policy" on public.message_reactions;
create policy "message_reactions_policy" on public.message_reactions for all to authenticated
using (org_id = public.current_org_id())
with check (org_id = public.current_org_id() and user_id = auth.uid());

drop policy if exists "message_bookmarks_policy" on public.message_bookmarks;
create policy "message_bookmarks_policy" on public.message_bookmarks for all to authenticated
using (org_id = public.current_org_id() and user_id = auth.uid())
with check (org_id = public.current_org_id() and user_id = auth.uid());

drop policy if exists "scheduled_messages_policy" on public.scheduled_messages;
create policy "scheduled_messages_policy" on public.scheduled_messages for all to authenticated
using (org_id = public.current_org_id() and sender_id = auth.uid() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and sender_id = auth.uid() and public.current_role() <> 'guest');

drop policy if exists "message_reports_select_policy" on public.message_reports;
create policy "message_reports_select_policy" on public.message_reports for select to authenticated
using (org_id = public.current_org_id() and (reporter_id = auth.uid() or public.current_role() = 'admin'));
drop policy if exists "message_reports_insert_policy" on public.message_reports;
create policy "message_reports_insert_policy" on public.message_reports for insert to authenticated
with check (org_id = public.current_org_id() and reporter_id = auth.uid());

drop policy if exists "guest_invitations_policy" on public.guest_invitations;
create policy "guest_invitations_policy" on public.guest_invitations for all to authenticated
using (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'))
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "user_presence_settings_policy" on public.user_presence_settings;
create policy "user_presence_settings_policy" on public.user_presence_settings for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and user_id = auth.uid());

-- Phase 6 Docs & Wiki RLS Policies (Tenant Isolated & Guest Confined)
drop policy if exists "doc_spaces_policy" on public.doc_spaces;
create policy "doc_spaces_policy" on public.doc_spaces for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest' and deleted_at is null)
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "doc_pages_policy" on public.doc_pages;
create policy "doc_pages_policy" on public.doc_pages for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest' and deleted_at is null)
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "doc_page_versions_policy" on public.doc_page_versions;
create policy "doc_page_versions_policy" on public.doc_page_versions for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "doc_comments_policy" on public.doc_comments;
create policy "doc_comments_policy" on public.doc_comments for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest' and deleted_at is null)
with check (org_id = public.current_org_id() and public.current_role() <> 'guest' and user_id = auth.uid());

drop policy if exists "doc_page_permissions_policy" on public.doc_page_permissions;
create policy "doc_page_permissions_policy" on public.doc_page_permissions for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest')
with check (org_id = public.current_org_id() and public.current_role() in ('admin', 'manager'));

drop policy if exists "whiteboards_policy" on public.whiteboards;
create policy "whiteboards_policy" on public.whiteboards for all to authenticated
using (org_id = public.current_org_id() and public.current_role() <> 'guest' and deleted_at is null)
with check (org_id = public.current_org_id() and public.current_role() <> 'guest');

drop policy if exists "notifications_policy" on public.notifications;
drop policy if exists "Users can view their notifications" on public.notifications;
create policy "notifications_policy"
on public.notifications for all to authenticated
using (user_id = auth.uid());

-- ==============================================================================
-- 6. SMART WORKSPACE DATA SEED (FOR EXISTING & NEW PROFILES)
-- ==============================================================================
do $$
declare
  r_org record;
  v_admin_id uuid;
  v_manager_id uuid;
  v_employee_id uuid;
  v_team_eng_id uuid;
  v_team_ops_id uuid;
  v_task_id uuid;
  v_now timestamptz := now();
begin
  -- A. Ensure at least one primary organization exists
  if not exists (select 1 from public.organizations) then
    insert into public.organizations (name, timezone)
    values ('Revonza Studio', 'Asia/Kolkata');
  end if;

  -- B. Auto-heal any profiles that have null org_id by attaching them to the primary organization
  update public.profiles
  set org_id = (select id from public.organizations order by created_at asc limit 1)
  where org_id is null;

  -- Loop through all existing organizations
  for r_org in (select id from public.organizations) loop
    -- 1. Identify existing users by role in this organization
    select id into v_admin_id from public.profiles 
    where org_id = r_org.id and role = 'admin' and deleted_at is null
    order by created_at asc limit 1;

    select id into v_manager_id from public.profiles 
    where org_id = r_org.id and role = 'manager' and deleted_at is null
    order by created_at asc limit 1;

    select id into v_employee_id from public.profiles 
    where org_id = r_org.id and role = 'employee' and deleted_at is null
    order by created_at asc limit 1;

    -- Fallback if no specific role found
    if v_admin_id is null then
      select id into v_admin_id from public.profiles where org_id = r_org.id limit 1;
    end if;
    if v_manager_id is null then
      v_manager_id := v_admin_id;
    end if;
    if v_employee_id is null then
      v_employee_id := v_admin_id;
    end if;

    -- 2. Ensure Teams exist and link Manager
    select id into v_team_eng_id from public.teams where org_id = r_org.id and name = 'Engineering & Product' limit 1;
    if v_team_eng_id is null then
      insert into public.teams (org_id, name, manager_id)
      values (r_org.id, 'Engineering & Product', v_manager_id)
      returning id into v_team_eng_id;
    end if;

    select id into v_team_ops_id from public.teams where org_id = r_org.id and name = 'Operations & Growth' limit 1;
    if v_team_ops_id is null then
      insert into public.teams (org_id, name, manager_id)
      values (r_org.id, 'Operations & Growth', v_manager_id)
      returning id into v_team_ops_id;
    end if;

    -- 3. Ensure Team Memberships exist
    if v_manager_id is not null and v_team_eng_id is not null then
      insert into public.team_members (team_id, user_id) values (v_team_eng_id, v_manager_id) on conflict do nothing;
    end if;
    if v_employee_id is not null and v_team_eng_id is not null then
      insert into public.team_members (team_id, user_id) values (v_team_eng_id, v_employee_id) on conflict do nothing;
    end if;

    -- 4. Clean out old empty state & Seed 6 rich tasks across all 4 statuses
    -- Only seed if organization currently has 0 tasks
    if not exists (select 1 from public.tasks where org_id = r_org.id) then
      -- Task 1: [Completed] Initialize TASQ-ONE
      insert into public.tasks (org_id, team_id, title, description, status, priority, due_date, created_by, created_at, updated_at)
      values (
        r_org.id,
        v_team_eng_id,
        'Initialize TASQ-ONE Work OS workspace',
        'Configured organization profiles, database schemas, role permissions, and active teams.',
        'completed',
        'low',
        v_now - interval '1 day',
        v_admin_id,
        v_now - interval '4 days',
        v_now - interval '1 day'
      ) returning id into v_task_id;
      if v_admin_id is not null then
        insert into public.task_assignees (task_id, user_id) values (v_task_id, v_admin_id) on conflict do nothing;
      end if;

      -- Task 2: [In Progress] Connect repository URLs (Assigned to Employee)
      insert into public.tasks (org_id, team_id, title, description, status, priority, due_date, created_by, created_at, updated_at)
      values (
        r_org.id,
        v_team_eng_id,
        'Connect repository URLs & project resources',
        'Attach GitHub repository links, Figma files, and documentation URLs directly to tasks.',
        'in_progress',
        'urgent',
        v_now + interval '1 day',
        v_manager_id,
        v_now - interval '2 days',
        v_now
      ) returning id into v_task_id;
      if v_employee_id is not null then
        insert into public.task_assignees (task_id, user_id) values (v_task_id, v_employee_id) on conflict do nothing;
      end if;
      insert into public.task_subtasks (task_id, title, completed) values 
        (v_task_id, 'Link GitHub repo URL', true),
        (v_task_id, 'Add architecture design docs', false);

      -- Task 3: [In Progress] Review sprint milestones (Assigned to Manager)
      insert into public.tasks (org_id, team_id, title, description, status, priority, due_date, created_by, created_at, updated_at)
      values (
        r_org.id,
        v_team_eng_id,
        'Review sprint milestones & workload delegation',
        'Organize pending backlog items, estimate delivery velocity, and align priorities with team leads.',
        'in_progress',
        'high',
        v_now + interval '2 days',
        v_admin_id,
        v_now - interval '1 day',
        v_now
      ) returning id into v_task_id;
      if v_manager_id is not null then
        insert into public.task_assignees (task_id, user_id) values (v_task_id, v_manager_id) on conflict do nothing;
      end if;

      -- Task 4: [In Review] Verify workspace security & access controls
      insert into public.tasks (org_id, team_id, title, description, status, priority, due_date, created_by, created_at, updated_at)
      values (
        r_org.id,
        v_team_ops_id,
        'Verify workspace security & notification settings',
        'Audit multi-tenant row-level access controls and configure Slack notification channels.',
        'in_review',
        'medium',
        v_now + interval '3 days',
        v_admin_id,
        v_now - interval '3 days',
        v_now
      ) returning id into v_task_id;
      if v_admin_id is not null then
        insert into public.task_assignees (task_id, user_id) values (v_task_id, v_admin_id) on conflict do nothing;
      end if;

      -- Task 5: [Pending] Invite team members
      insert into public.tasks (org_id, team_id, title, description, status, priority, due_date, created_by, created_at, updated_at)
      values (
        r_org.id,
        v_team_ops_id,
        'Invite team members & assign department roles',
        'Send email invites or magic links to team leads and employees for sprint collaboration.',
        'pending',
        'high',
        v_now + interval '5 days',
        v_admin_id,
        v_now,
        v_now
      ) returning id into v_task_id;
      if v_admin_id is not null then
        insert into public.task_assignees (task_id, user_id) values (v_task_id, v_admin_id) on conflict do nothing;
      end if;

      -- Task 6: [Pending] Explore AI workload suggestions (Assigned to Employee)
      insert into public.tasks (org_id, team_id, title, description, status, priority, due_date, created_by, created_at, updated_at)
      values (
        r_org.id,
        v_team_eng_id,
        'Explore AI workload suggestions & task optimizer',
        'Test Groq Llama 3 AI suggestions for subtask generation and workload rebalancing.',
        'pending',
        'medium',
        v_now + interval '7 days',
        v_manager_id,
        v_now,
        v_now
      ) returning id into v_task_id;
      if v_employee_id is not null then
        insert into public.task_assignees (task_id, user_id) values (v_task_id, v_employee_id) on conflict do nothing;
      end if;

      -- Sample comments & initial activity
      insert into public.task_comments (task_id, user_id, body)
      values (v_task_id, v_admin_id, 'Welcome to TASQ-ONE! Feel free to edit or drag this task across Kanban columns.');

      insert into public.activity_logs (org_id, actor_id, action, entity, entity_id, diff)
      values (r_org.id, v_admin_id, 'workspace.seeded', 'tasks', v_task_id, '{"message": "Workspace initialized with 6 sample tasks."}'::jsonb);
    end if;
  end loop;
end;
$$;
CREATE TABLE IF NOT EXISTS public.email_dlq (id uuid primary key default gen_random_uuid(), org_id uuid references public.organizations(id) on delete cascade, recipient_email text not null, subject text not null, html text not null, retry_count integer default 0, last_error text, status text default 'pending', created_at timestamp with time zone default now(), updated_at timestamp with time zone default now());
CREATE OR REPLACE FUNCTION get_db_size() RETURNS bigint AS $$ BEGIN RETURN pg_database_size(current_database()); END; $$ LANGUAGE plpgsql SECURITY DEFINER;


-- ============================================================================
-- PHASE 7: EPHEMERAL HUDDLES & AUTO-DELETING CLIPS
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.huddles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  channel_id uuid REFERENCES public.channels(id) ON DELETE CASCADE,
  started_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_locked boolean NOT NULL DEFAULT false,
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_huddles_org_active
  ON public.huddles (org_id, ended_at, started_at DESC);

CREATE TABLE IF NOT EXISTS public.huddle_participants (
  huddle_id uuid NOT NULL REFERENCES public.huddles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY (huddle_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_huddle_participants_org
  ON public.huddle_participants (org_id, huddle_id);

CREATE TABLE IF NOT EXISTS public.ephemeral_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel_id uuid REFERENCES public.channels(id) ON DELETE CASCADE,
  dm_recipient_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  object_key text,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 26214400),
  duration_sec integer NOT NULL CHECK (duration_sec > 0 AND duration_sec <= 300),
  delete_policy text NOT NULL DEFAULT 'all_played_or_ttl' CHECK (delete_policy IN ('all_played_or_ttl', 'ttl_only')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_ephemeral_media_sweeper
  ON public.ephemeral_media (expires_at)
  WHERE deleted_at IS NULL AND object_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_ephemeral_media_org_channel
  ON public.ephemeral_media (org_id, channel_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.ephemeral_media_views (
  media_id uuid NOT NULL REFERENCES public.ephemeral_media(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  playback_token_hash text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  played_at timestamptz,
  PRIMARY KEY (media_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_ephemeral_media_views_org
  ON public.ephemeral_media_views (org_id, media_id);

ALTER TABLE public.huddles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.huddle_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ephemeral_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ephemeral_media_views ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS huddles_tenant_select ON public.huddles;
CREATE POLICY huddles_tenant_select ON public.huddles
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND (
      public.current_user_role() <> 'guest'
      OR (
        channel_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM public.channel_members cm
          WHERE cm.channel_id = huddles.channel_id
            AND cm.user_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS huddles_tenant_write ON public.huddles;
CREATE POLICY huddles_tenant_write ON public.huddles
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  );

DROP POLICY IF EXISTS huddle_participants_tenant_all ON public.huddle_participants;
CREATE POLICY huddle_participants_tenant_all ON public.huddle_participants
  FOR ALL USING (org_id = public.current_org_id())
  WITH CHECK (org_id = public.current_org_id() AND user_id = auth.uid());

DROP POLICY IF EXISTS ephemeral_media_tenant_select ON public.ephemeral_media;
CREATE POLICY ephemeral_media_tenant_select ON public.ephemeral_media
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND deleted_at IS NULL
    AND (
      (dm_recipient_id IS NOT NULL AND (sender_id = auth.uid() OR dm_recipient_id = auth.uid()))
      OR (
        dm_recipient_id IS NULL
        AND (
          public.current_user_role() <> 'guest'
          OR (
            channel_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM public.channel_members cm
              WHERE cm.channel_id = ephemeral_media.channel_id
                AND cm.user_id = auth.uid()
            )
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS ephemeral_media_tenant_write ON public.ephemeral_media;
CREATE POLICY ephemeral_media_tenant_write ON public.ephemeral_media
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
    AND sender_id = auth.uid()
  );

DROP POLICY IF EXISTS ephemeral_media_views_tenant_all ON public.ephemeral_media_views;
CREATE POLICY ephemeral_media_views_tenant_all ON public.ephemeral_media_views
  FOR ALL USING (org_id = public.current_org_id() AND user_id = auth.uid())
  WITH CHECK (org_id = public.current_org_id() AND user_id = auth.uid());


-- ============================================================================
-- PHASE 8: ENTERPRISE SECURITY, CUSTOM ROLES, MFA & SESSION GOVERNANCE
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.custom_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  base_role text NOT NULL CHECK (base_role IN ('manager', 'employee')),
  permissions text[] NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_custom_roles_org
  ON public.custom_roles (org_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.org_security_policies (
  org_id uuid PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  require_mfa boolean NOT NULL DEFAULT false,
  session_timeout_minutes integer NOT NULL DEFAULT 480 CHECK (session_timeout_minutes BETWEEN 15 AND 43200),
  ip_allowlist_cidrs text[] NOT NULL DEFAULT '{}',
  data_retention_days integer NOT NULL DEFAULT 365 CHECK (data_retention_days BETWEEN 30 AND 3650),
  guest_max_expiry_days integer NOT NULL DEFAULT 30 CHECK (guest_max_expiry_days BETWEEN 1 AND 90),
  sso_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_mfa_enrollments (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  totp_secret_encrypted text NOT NULL,
  recovery_code_hashes text[] NOT NULL DEFAULT '{}',
  enabled boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_mfa_org
  ON public.user_mfa_enrollments (org_id, enabled);

CREATE TABLE IF NOT EXISTS public.user_security_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  ip_address text,
  user_agent text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_security_sessions_org_user
  ON public.user_security_sessions (org_id, user_id, revoked_at);

ALTER TABLE public.custom_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_security_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_mfa_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_security_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS custom_roles_tenant_select ON public.custom_roles;
CREATE POLICY custom_roles_tenant_select ON public.custom_roles
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND deleted_at IS NULL
    AND public.current_user_role() <> 'guest'
  );

DROP POLICY IF EXISTS custom_roles_admin_write ON public.custom_roles;
CREATE POLICY custom_roles_admin_write ON public.custom_roles
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS org_security_policies_select ON public.org_security_policies;
CREATE POLICY org_security_policies_select ON public.org_security_policies
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  );

DROP POLICY IF EXISTS org_security_policies_admin_write ON public.org_security_policies;
CREATE POLICY org_security_policies_admin_write ON public.org_security_policies
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() = 'admin'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() = 'admin'
  );

DROP POLICY IF EXISTS user_mfa_self_all ON public.user_mfa_enrollments;
CREATE POLICY user_mfa_self_all ON public.user_mfa_enrollments
  FOR ALL USING (
    org_id = public.current_org_id()
    AND (user_id = auth.uid() OR public.current_user_role() = 'admin')
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
  );

DROP POLICY IF EXISTS user_security_sessions_all ON public.user_security_sessions;
CREATE POLICY user_security_sessions_all ON public.user_security_sessions
  FOR ALL USING (
    org_id = public.current_org_id()
    AND (user_id = auth.uid() OR public.current_user_role() = 'admin')
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
  );


-- ============================================================================
-- PHASE 9: AI PARITY, PGVECTOR EMBEDDINGS (EXCLUDES EPHEMERAL MEDIA)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.content_embeddings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source_type text NOT NULL CHECK (source_type IN ('task', 'doc', 'message')),
  source_id uuid NOT NULL,
  chunk_text text NOT NULL,
  embedding vector(384) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, source_type, source_id)
);

CREATE INDEX IF NOT EXISTS idx_content_embeddings_org_source
  ON public.content_embeddings (org_id, source_type, updated_at DESC);

ALTER TABLE public.content_embeddings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS content_embeddings_tenant_select ON public.content_embeddings;
CREATE POLICY content_embeddings_tenant_select ON public.content_embeddings
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  );

DROP POLICY IF EXISTS content_embeddings_tenant_write ON public.content_embeddings;
CREATE POLICY content_embeddings_tenant_write ON public.content_embeddings
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() <> 'guest'
  );


-- ============================================================================
-- PHASE 10: SERVICE DESK, SLA TIMERS, NOTIFICATION PREFERENCES & I18N
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.service_queues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  name text NOT NULL,
  sla_policy_json jsonb NOT NULL DEFAULT '{"urgentMinutes":60,"highMinutes":240,"mediumMinutes":480,"lowMinutes":1440}'::jsonb,
  canned_responses_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_service_queues_org
  ON public.service_queues (org_id)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  queue_id uuid NOT NULL REFERENCES public.service_queues(id) ON DELETE CASCADE,
  task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,
  requester_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject text NOT NULL,
  description text NOT NULL DEFAULT '',
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  sla_due_at timestamptz NOT NULL,
  breached_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_service_requests_org_sla
  ON public.service_requests (org_id, status, sla_due_at)
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.service_request_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_service_request_comments_req
  ON public.service_request_comments (org_id, request_id, created_at ASC);

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  digest_frequency text NOT NULL DEFAULT 'immediate' CHECK (digest_frequency IN ('immediate', 'hourly', 'daily', 'off')),
  quiet_hours_start text,
  quiet_hours_end text,
  web_push_subscription jsonb,
  preferred_locale text NOT NULL DEFAULT 'en' CHECK (preferred_locale IN ('en', 'hi')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.service_queues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_request_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_queues_tenant_select ON public.service_queues;
CREATE POLICY service_queues_tenant_select ON public.service_queues
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS service_queues_admin_write ON public.service_queues;
CREATE POLICY service_queues_admin_write ON public.service_queues
  FOR ALL USING (
    org_id = public.current_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS service_requests_tenant_select ON public.service_requests;
CREATE POLICY service_requests_tenant_select ON public.service_requests
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND deleted_at IS NULL
    AND (
      public.current_user_role() IN ('admin', 'manager')
      OR requester_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS service_requests_tenant_insert ON public.service_requests;
CREATE POLICY service_requests_tenant_insert ON public.service_requests
  FOR INSERT WITH CHECK (
    org_id = public.current_org_id()
    AND requester_id = auth.uid()
  );

DROP POLICY IF EXISTS service_requests_agent_update ON public.service_requests;
CREATE POLICY service_requests_agent_update ON public.service_requests
  FOR UPDATE USING (
    org_id = public.current_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND public.current_user_role() IN ('admin', 'manager')
  );

DROP POLICY IF EXISTS service_request_comments_select ON public.service_request_comments;
CREATE POLICY service_request_comments_select ON public.service_request_comments
  FOR SELECT USING (
    org_id = public.current_org_id()
    AND (
      public.current_user_role() IN ('admin', 'manager')
      OR (
        is_internal = false
        AND EXISTS (
          SELECT 1 FROM public.service_requests sr
          WHERE sr.id = service_request_comments.request_id
            AND sr.requester_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS service_request_comments_insert ON public.service_request_comments;
CREATE POLICY service_request_comments_insert ON public.service_request_comments
  FOR INSERT WITH CHECK (
    org_id = public.current_org_id()
    AND author_id = auth.uid()
    AND (
      is_internal = false
      OR public.current_user_role() IN ('admin', 'manager')
    )
  );

DROP POLICY IF EXISTS notification_preferences_self_all ON public.notification_preferences;
CREATE POLICY notification_preferences_self_all ON public.notification_preferences
  FOR ALL USING (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
  )
  WITH CHECK (
    org_id = public.current_org_id()
    AND user_id = auth.uid()
  );
