-- ==============================================================================
-- TASQ-ONE Phase 2 Search & TQL Parity Migration (Idempotent)
-- Run after Phase 0/1 migration in Supabase SQL Editor.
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

create index if not exists idx_tasks_search_vector on public.tasks using gin(search_vector);
create index if not exists idx_task_comments_search_vector on public.task_comments using gin(search_vector);
create index if not exists idx_task_attachments_search_vector on public.task_attachments using gin(search_vector);
create index if not exists idx_projects_search_vector on public.projects using gin(search_vector);
create index if not exists idx_saved_filters_org_user on public.saved_filters(org_id, user_id) where deleted_at is null;
create index if not exists idx_filter_subscriptions_due on public.filter_subscriptions(next_run_at) where is_active = true and deleted_at is null;
create index if not exists idx_recent_searches_org_user on public.recent_searches(org_id, user_id, created_at desc);

alter table public.saved_filters enable row level security;
alter table public.filter_subscriptions enable row level security;
alter table public.recent_searches enable row level security;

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

notify pgrst, 'reload schema';
