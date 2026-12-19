-- Enable Supabase Realtime (postgres_changes) for notifications and live collaboration tables
alter table if exists public.notifications replica identity full;
alter table if exists public.messages replica identity full;
alter table if exists public.tasks replica identity full;
alter table if exists public.task_comments replica identity full;
alter table if exists public.doc_pages replica identity full;
alter table if exists public.doc_comments replica identity full;
alter table if exists public.service_requests replica identity full;
alter table if exists public.service_request_comments replica identity full;

do $$
declare
  tbl text;
  tables text[] := array[
    'notifications',
    'messages',
    'tasks',
    'task_comments',
    'doc_pages',
    'doc_comments',
    'service_requests',
    'service_request_comments'
  ];
begin
  foreach tbl in array tables loop
    if exists (
      select 1 from information_schema.tables
      where table_schema = 'public' and table_name = tbl
    ) and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;
