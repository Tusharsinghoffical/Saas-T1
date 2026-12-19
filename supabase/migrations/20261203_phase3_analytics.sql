-- ==============================================================================
-- TASQ-ONE Phase 3 Reporting, KPIs & Analytics Migration (Idempotent)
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

create index if not exists idx_task_status_history_org_task on public.task_status_history(org_id, task_id, changed_at);
create index if not exists idx_analytics_reports_org_user on public.analytics_reports(org_id, user_id) where deleted_at is null;
create index if not exists idx_report_schedules_due on public.report_schedules(next_run_at) where is_active = true and deleted_at is null;

alter table public.task_status_history enable row level security;
alter table public.analytics_reports enable row level security;
alter table public.report_schedules enable row level security;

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

notify pgrst, 'reload schema';
