-- ==============================================================================
-- TASQ-ONE Phase 5 Messaging (Slack Parity) & Guest Role Migration (Idempotent)
-- ==============================================================================
create or replace function public.current_user_role()
returns text language sql stable as $$
  select public.current_role();
$$;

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

create index if not exists idx_channels_org_type on public.channels(org_id, channel_type) where deleted_at is null;
create index if not exists idx_channel_members_org_user on public.channel_members(org_id, user_id);
create index if not exists idx_messages_channel_created on public.messages(org_id, channel_id, created_at desc) where deleted_at is null;
create index if not exists idx_messages_parent on public.messages(parent_message_id) where deleted_at is null;
create index if not exists idx_messages_search_vector on public.messages using gin(search_vector);
create index if not exists idx_scheduled_messages_due on public.scheduled_messages(send_at) where status = 'pending' and deleted_at is null;
create index if not exists idx_guest_invitations_org_email on public.guest_invitations(org_id, email) where revoked_at is null;

alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.message_bookmarks enable row level security;
alter table public.scheduled_messages enable row level security;
alter table public.message_reports enable row level security;
alter table public.guest_invitations enable row level security;
alter table public.user_presence_settings enable row level security;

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

notify pgrst, 'reload schema';
