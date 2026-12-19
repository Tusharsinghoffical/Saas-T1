-- ==============================================================================
-- TASQ-ONE Phase 4 Automation, Public API & Integrations Migration (Idempotent)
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

create index if not exists idx_automation_rules_org_trigger on public.automation_rules(org_id, trigger_type) where is_active = true and deleted_at is null;
create index if not exists idx_automation_runs_org_rule on public.automation_runs(org_id, rule_id, executed_at desc);
create index if not exists idx_api_keys_org_active on public.api_keys(org_id) where revoked_at is null;
create index if not exists idx_webhook_endpoints_org on public.webhook_endpoints(org_id) where is_active = true and deleted_at is null;
create index if not exists idx_webhook_deliveries_retry on public.webhook_deliveries(status, next_retry_at) where status = 'pending';
create index if not exists idx_integration_connections_org on public.integration_connections(org_id, provider) where deleted_at is null;

alter table public.automation_rules enable row level security;
alter table public.automation_runs enable row level security;
alter table public.api_keys enable row level security;
alter table public.webhook_endpoints enable row level security;
alter table public.webhook_deliveries enable row level security;
alter table public.incoming_webhook_tokens enable row level security;
alter table public.integration_connections enable row level security;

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

notify pgrst, 'reload schema';
