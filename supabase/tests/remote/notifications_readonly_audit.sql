-- Somente leitura. Executar no SQL Editor do Supabase depois da Migration 07.

select exists (
  select 1 from supabase_migrations.schema_migrations
   where version = '20261229000007'
) as migration_07_recorded;

select c.relname as table_name, c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced
  from pg_class c
 where c.oid in (
   to_regclass('public.notification_config'),
   to_regclass('public.message_reads'),
   to_regclass('public.attachment_reads')
 )
 order by c.relname;

select role_name,
       has_table_privilege(role_name, 'public.message_reads', 'SELECT') as can_select_message_reads,
       has_table_privilege(role_name, 'public.message_reads', 'INSERT') as can_insert_message_reads,
       has_table_privilege(role_name, 'public.message_reads', 'UPDATE') as can_update_message_reads,
       has_table_privilege(role_name, 'public.message_reads', 'DELETE') as can_delete_message_reads,
       has_table_privilege(role_name, 'public.attachment_reads', 'SELECT') as can_select_attachment_reads,
       has_table_privilege(role_name, 'public.attachment_reads', 'INSERT') as can_insert_attachment_reads,
       has_table_privilege(role_name, 'public.attachment_reads', 'UPDATE') as can_update_attachment_reads,
       has_table_privilege(role_name, 'public.attachment_reads', 'DELETE') as can_delete_attachment_reads
  from (values ('anon'), ('authenticated')) roles(role_name);

select schemaname, tablename, policyname, roles, cmd, qual, with_check
  from pg_policies
 where schemaname in ('public', 'storage')
   and tablename in ('notification_config', 'message_reads', 'attachment_reads', 'messages', 'attachments', 'objects')
 order by schemaname, tablename, policyname;

select c.relname as table_name, pg_get_triggerdef(t.oid) as trigger_definition,
       pg_get_functiondef(t.tgfoid) as trigger_function
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
 where not t.tgisinternal
   and c.oid in (to_regclass('public.messages'), to_regclass('public.attachments'))
   and t.tgname = 'a_meta'
 order by c.relname;

select p.oid::regprocedure as function_name, p.prosecdef as security_definer,
       p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute
  from pg_proc p
 where p.oid in (
   to_regprocedure('public.mark_messages_read(uuid[])'),
   to_regprocedure('public.mark_attachment_viewed(uuid)'),
   to_regprocedure('public.unread_notification_counts()')
 )
 order by p.proname;

select p.oid::regprocedure as function_name,
       pg_get_functiondef(p.oid) as function_definition
  from pg_proc p
 where p.oid in (
   to_regprocedure('public.mark_messages_read(uuid[])'),
   to_regprocedure('public.mark_attachment_viewed(uuid)'),
   to_regprocedure('public.unread_notification_counts()')
 )
 order by p.proname;

select pubname, tablename
  from pg_publication_tables
 where pubname = 'supabase_realtime'
   and schemaname = 'public'
   and tablename in ('messages', 'attachments', 'message_reads', 'attachment_reads')
 order by tablename;

select notification_started_at
  from public.notification_config
 where singleton;
