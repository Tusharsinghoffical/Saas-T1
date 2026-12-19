-- ==============================================================================
-- TASQ-ONE Phase 0 + Phase 1 Parity Migration (Idempotent)
-- Run in Supabase SQL Editor: https://supabase.com/dashboard/project/aifmumudpbnovfyslwuj/sql/new
-- ==============================================================================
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
alter table public.tasks add column if not exists deleted_at timestamptz;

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

do $$
begin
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

drop policy if exists "notifications_policy" on public.notifications;
drop policy if exists "Users can view their notifications" on public.notifications;
create policy "notifications_policy"
on public.notifications for all to authenticated
using (user_id = auth.uid());


-- Refresh PostgREST schema cache immediately
notify pgrst, 'reload schema';
