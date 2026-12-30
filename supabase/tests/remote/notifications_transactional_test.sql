-- Integration checks against a database where Migration 07 is already present.
-- Run as a Supabase SQL Editor administrator. Every database write is rolled back.
-- This does not validate Realtime delivery: uncommitted rows do not produce events.

begin;
set transaction isolation level repeatable read;

create temporary table _itb_notification_test_context (
  run_id uuid not null,
  user_a uuid not null,
  user_b uuid not null,
  baseline_a jsonb,
  baseline_b jsonb
) on commit drop;

do $$
declare
  temp_schema text;
begin
  select nspname into temp_schema from pg_namespace where oid = pg_my_temp_schema();
  execute format('grant usage on schema %I to authenticated', temp_schema);
end;
$$;

with chosen as (
  select id from public.profiles where status = 'active' order by id limit 2
)
insert into _itb_notification_test_context (run_id, user_a, user_b)
select gen_random_uuid(), (array_agg(id order by id))[1], (array_agg(id order by id))[2]
  from chosen
having count(*) = 2;

do $$
begin
  if not exists (select 1 from _itb_notification_test_context) then
    raise exception 'Testes exigem dois perfis ativos existentes; nenhum usuário será criado.';
  end if;
  if to_regclass('public.message_reads') is null
     or to_regclass('public.attachment_reads') is null
     or to_regclass('public.notification_config') is null then
    raise exception 'Migration 07 não está aplicada neste banco de teste.';
  end if;
end;
$$;

-- Salva contagens de referência em snapshot repeatable-read para tolerar atividade concorrente.
do $$
declare
  c record;
  v_counts jsonb;
begin
  select * into c from _itb_notification_test_context;
  perform set_config('request.jwt.claim.sub', c.user_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.user_a, 'role', 'authenticated')::text, true);
  select public.unread_notification_counts() into v_counts;
  update _itb_notification_test_context set baseline_a = v_counts;

  perform set_config('request.jwt.claim.sub', c.user_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.user_b, 'role', 'authenticated')::text, true);
  select public.unread_notification_counts() into v_counts;
  update _itb_notification_test_context set baseline_b = v_counts;
end;
$$;

-- Injeta somente linhas temporárias anteriores ao marco, sem executar triggers.
-- A transação final as desfaz; nenhum registro existente é alterado.
set local session_replication_role = replica;
with c as (select * from _itb_notification_test_context), marker as (
  select notification_started_at from public.notification_config where singleton
), inserted as (
  insert into public.messages (user_id, user_name, content, created_at)
  select c.user_b, 'Temporary test', '__itb_old_' || c.run_id::text,
         marker.notification_started_at - interval '1 second'
    from c cross join marker
  returning id
)
select id from inserted;

with c as (select * from _itb_notification_test_context), marker as (
  select notification_started_at from public.notification_config where singleton
)
insert into public.attachments (name, ext, size, storage_path, uploaded_by, uploaded_at, expires_at)
select '__itb_old_' || c.run_id::text || '.pdf', '.pdf', 1,
       c.user_b::text || '/__itb_old_' || c.run_id::text || '.pdf', c.user_b,
       marker.notification_started_at - interval '1 second',
       marker.notification_started_at + interval '59 minutes 59 seconds'
  from c cross join marker;

do $$
declare
  c record;
  v_path text;
begin
  select * into c from _itb_notification_test_context;
  v_path := c.user_b::text || '/__itb_old_' || c.run_id::text || '.pdf';
  if exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass and attname = 'owner_id' and not attisdropped) then
    execute 'insert into storage.objects (bucket_id, name, owner_id) values (''attachments'', $1, $2)'
      using v_path, c.user_b::text;
  elsif exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass and attname = 'owner' and not attisdropped) then
    execute 'insert into storage.objects (bucket_id, name, owner) values (''attachments'', $1, $2)'
      using v_path, c.user_b;
  else
    execute 'insert into storage.objects (bucket_id, name) values (''attachments'', $1)' using v_path;
  end if;
end;
$$;
set local session_replication_role = origin;

-- Privileged-path metadata test: UPDATE cannot replace the original uploader or storage metadata.
do $$
declare
  c record;
  v_path text;
  v_id uuid;
  v_original public.attachments%rowtype;
  v_after public.attachments%rowtype;
begin
  select * into c from _itb_notification_test_context;
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  v_path := c.user_a::text || '/__itb_meta_' || c.run_id::text || '.pdf';
  if exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass and attname = 'owner_id' and not attisdropped) then
    execute 'insert into storage.objects (bucket_id, name, owner_id) values (''attachments'', $1, $2)'
      using v_path, c.user_a::text;
  elsif exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass and attname = 'owner' and not attisdropped) then
    execute 'insert into storage.objects (bucket_id, name, owner) values (''attachments'', $1, $2)'
      using v_path, c.user_a;
  else
    execute 'insert into storage.objects (bucket_id, name) values (''attachments'', $1)' using v_path;
  end if;
  insert into public.attachments (name, ext, size, storage_path, uploaded_by)
    values ('__itb_meta_' || c.run_id::text || '.pdf', '.pdf', 1, v_path, c.user_a)
    returning * into v_original;
  v_id := v_original.id;
  update public.attachments
     set uploaded_by = c.user_b, uploaded_at = '2000-01-01', expires_at = '2000-01-02', storage_path = 'forged/path.pdf'
   where id = v_id;
  select uploaded_by, uploaded_at, expires_at, storage_path into v_after
    from public.attachments where id = v_id;
  if v_after.uploaded_by is distinct from v_original.uploaded_by
     or v_after.uploaded_at is distinct from v_original.uploaded_at
     or v_after.expires_at is distinct from v_original.expires_at
     or v_after.storage_path is distinct from v_original.storage_path then
    raise exception 'attachments_meta não preservou autoria/metadados em UPDATE.';
  end if;
  delete from public.attachments where id = v_id;
  delete from storage.objects where bucket_id = 'attachments' and name = v_path;
end;
$$;

grant select, update on _itb_notification_test_context to authenticated;
set local role authenticated;

do $$
declare
  c record;
  v_message_a uuid;
  v_message_b uuid;
  v_attachment_a uuid;
  v_attachment_b uuid;
  v_missing_object_attachment uuid;
  v_path text;
  v_counts jsonb;
  v_inserted integer;
  v_viewed boolean;
  v_denied boolean;
  v_state_count integer;
begin
  select * into c from _itb_notification_test_context;

  -- Old rows must not change either user's baseline count.
  perform set_config('request.jwt.claim.sub', c.user_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.user_a, 'role', 'authenticated')::text, true);
  select public.unread_notification_counts() into v_counts;
  if v_counts <> c.baseline_a then raise exception 'Histórico antigo gerou notificação para usuário A: %', v_counts; end if;

  -- A's own message and file are excluded. A real object row is temporary and rolled back.
  insert into public.messages (user_id, user_name, content) values (c.user_a, 'A', '__itb_a_' || c.run_id) returning id into v_message_a;
  v_path := c.user_a::text || '/__itb_a_' || c.run_id::text || '.pdf';
  if exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass and attname = 'owner_id' and not attisdropped) then
    execute 'insert into storage.objects (bucket_id, name, owner_id) values (''attachments'', $1, $2)'
      using v_path, c.user_a::text;
  elsif exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass and attname = 'owner' and not attisdropped) then
    execute 'insert into storage.objects (bucket_id, name, owner) values (''attachments'', $1, $2)'
      using v_path, c.user_a;
  else
    execute 'insert into storage.objects (bucket_id, name) values (''attachments'', $1)' using v_path;
  end if;
  insert into public.attachments (name, ext, size, storage_path, uploaded_by)
    values ('__itb_a_' || c.run_id::text || '.pdf', '.pdf', 1, v_path, c.user_a)
    returning id into v_attachment_a;

  -- New rows from B are pending for A; A's own rows are not.
  perform set_config('request.jwt.claim.sub', c.user_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.user_b, 'role', 'authenticated')::text, true);
  insert into public.messages (user_id, user_name, content) values (c.user_b, 'B', '__itb_b_' || c.run_id) returning id into v_message_b;
  v_path := c.user_b::text || '/__itb_b_' || c.run_id::text || '.pdf';
  if exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass and attname = 'owner_id' and not attisdropped) then
    execute 'insert into storage.objects (bucket_id, name, owner_id) values (''attachments'', $1, $2)'
      using v_path, c.user_b::text;
  elsif exists (select 1 from pg_attribute where attrelid = 'storage.objects'::regclass and attname = 'owner' and not attisdropped) then
    execute 'insert into storage.objects (bucket_id, name, owner) values (''attachments'', $1, $2)'
      using v_path, c.user_b;
  else
    execute 'insert into storage.objects (bucket_id, name) values (''attachments'', $1)' using v_path;
  end if;
  insert into public.attachments (name, ext, size, storage_path, uploaded_by)
    values ('__itb_b_' || c.run_id::text || '.pdf', '.pdf', 1, v_path, c.user_b)
    returning id into v_attachment_b;

  -- B sees A's new items only. A's own items are never counted.
  select public.unread_notification_counts() into v_counts;
  if (v_counts->>'messages')::integer <> (c.baseline_b->>'messages')::integer + 1
     or (v_counts->>'attachments')::integer <> (c.baseline_b->>'attachments')::integer + 1 then
    raise exception 'Contagem/isolation de B incorreta: %', v_counts;
  end if;

  -- A can read B's content; the operation is idempotent.
  perform set_config('request.jwt.claim.sub', c.user_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.user_a, 'role', 'authenticated')::text, true);
  select public.mark_messages_read(array[v_message_b]) into v_inserted;
  if v_inserted <> 1 then raise exception 'A primeira leitura de mensagem não foi registrada.'; end if;
  select public.mark_messages_read(array[v_message_b]) into v_inserted;
  if v_inserted <> 0 then raise exception 'A leitura repetida de mensagem não foi idempotente.'; end if;
  select public.mark_attachment_viewed(v_attachment_b) into v_viewed;
  if not v_viewed then raise exception 'A primeira visualização de anexo não foi registrada.'; end if;
  select public.mark_attachment_viewed(v_attachment_b) into v_viewed;
  if v_viewed then raise exception 'A visualização repetida de anexo não foi idempotente.'; end if;
  select count(*) into v_state_count from public.message_reads where user_id = c.user_a and message_id = v_message_b;
  if v_state_count <> 1 then raise exception 'A não consegue consultar seu próprio estado de mensagem.'; end if;
  select count(*) into v_state_count from public.attachment_reads where user_id = c.user_a and attachment_id = v_attachment_b;
  if v_state_count <> 1 then raise exception 'A não consegue consultar seu próprio estado de anexo.'; end if;
  select public.mark_messages_read(array[v_message_a]) into v_inserted;
  if v_inserted <> 0 then raise exception 'A pode marcar sua própria mensagem como recebida.'; end if;
  select public.mark_attachment_viewed(v_attachment_a) into v_viewed;
  if v_viewed then raise exception 'A pode marcar seu próprio anexo como recebido.'; end if;

  -- An attachment metadata row without its Storage object cannot be read or counted.
  perform set_config('request.jwt.claim.sub', c.user_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.user_b, 'role', 'authenticated')::text, true);
  insert into public.attachments (name, ext, size, storage_path, uploaded_by)
    values ('__itb_missing_' || c.run_id::text || '.pdf', '.pdf', 1,
            c.user_b::text || '/__itb_missing_' || c.run_id::text || '.pdf', c.user_b)
    returning id into v_missing_object_attachment;
  perform set_config('request.jwt.claim.sub', c.user_a::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.user_a, 'role', 'authenticated')::text, true);
  select public.mark_attachment_viewed(v_missing_object_attachment) into v_viewed;
  if v_viewed then raise exception 'RPC marcou anexo sem objeto Storage.'; end if;
  select public.unread_notification_counts() into v_counts;
  if v_counts <> c.baseline_a then raise exception 'Anexo sem objeto Storage entrou na contagem de A: %', v_counts; end if;

  -- A's successful read must not affect B; RLS hides A's read-state rows from B.
  perform set_config('request.jwt.claim.sub', c.user_b::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', c.user_b, 'role', 'authenticated')::text, true);
  select public.unread_notification_counts() into v_counts;
  if (v_counts->>'messages')::integer <> (c.baseline_b->>'messages')::integer + 1
     or (v_counts->>'attachments')::integer <> (c.baseline_b->>'attachments')::integer + 1 then
    raise exception 'Leitura de A alterou a contagem de B: %', v_counts;
  end if;
  if exists (select 1 from public.message_reads where user_id = c.user_a and message_id = v_message_b)
     or exists (select 1 from public.attachment_reads where user_id = c.user_a and attachment_id = v_attachment_b) then
    raise exception 'RLS expôs estado de leitura de A para B.';
  end if;

  -- Direct writes to read-state tables must fail (only RPCs can write them).
  v_denied := false;
  begin
    insert into public.message_reads (user_id, message_id) values (c.user_a, v_message_a);
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then raise exception 'Escrita direta em message_reads foi permitida.'; end if;

  v_denied := false;
  begin
    insert into public.attachment_reads (user_id, attachment_id) values (c.user_a, v_attachment_a);
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then raise exception 'Escrita direta em attachment_reads foi permitida.'; end if;
end;
$$;

rollback;
