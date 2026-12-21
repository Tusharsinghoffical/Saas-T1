-- ==============================================================================
-- TASQ-ONE Phase 6 Docs & Wiki + Whiteboard Migration (Idempotent)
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

create unique index if not exists idx_doc_spaces_org_key on public.doc_spaces(org_id, key) where deleted_at is null;
create index if not exists idx_doc_pages_space on public.doc_pages(org_id, space_id, position) where deleted_at is null;
create index if not exists idx_doc_pages_search_vector on public.doc_pages using gin(search_vector);
create index if not exists idx_doc_versions_page on public.doc_page_versions(org_id, page_id, version_number desc);

alter table public.doc_spaces enable row level security;
alter table public.doc_pages enable row level security;
alter table public.doc_page_versions enable row level security;
alter table public.doc_comments enable row level security;
alter table public.doc_page_permissions enable row level security;
alter table public.whiteboards enable row level security;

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

notify pgrst, 'reload schema';
