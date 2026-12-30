BEGIN;

-- Estado de leitura de mensagens e anexos, sincronizado e isolado por usuário.
-- Nenhuma linha histórica existente é alterada; os registros são criados somente quando o usuário lê.

-- Mantém a janela de implantação atômica: transações de escrita já iniciadas terminam
-- antes do marco; novas inserções aguardam o commit desta migration.
lock table public.messages, public.attachments in access exclusive mode;

create table public.notification_config (
  singleton boolean primary key default true check (singleton),
  notification_started_at timestamptz not null
);
insert into public.notification_config (singleton, notification_started_at)
values (true, clock_timestamp());
revoke all on public.notification_config from public, anon, authenticated;
alter table public.notification_config enable row level security;
grant select on public.notification_config to authenticated;
create policy notification_config_select on public.notification_config for select to authenticated
  using ((select public.is_active_user()));

-- now() usa o início da transação. clock_timestamp() registra o momento real
-- do INSERT, inclusive para transações que aguardaram o lock acima.
create or replace function public.messages_meta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := clock_timestamp();
    if auth.uid() is not null then
      new.user_id := auth.uid();
      select name into new.user_name from public.profiles where id = auth.uid();
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.attachments_meta() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.uploaded_by := auth.uid();
    end if;
    new.uploaded_at := clock_timestamp();
    new.expires_at := new.uploaded_at + interval '1 hour';
  else
    new.uploaded_by := old.uploaded_by;
    new.uploaded_at := old.uploaded_at;
    new.expires_at := old.expires_at;
    new.storage_path := old.storage_path;
  end if;
  return new;
end;
$$;

create table public.message_reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, message_id)
);
create index message_reads_message_idx on public.message_reads (message_id);

create table public.attachment_reads (
  user_id uuid not null references public.profiles (id) on delete cascade,
  attachment_id uuid not null references public.attachments (id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (user_id, attachment_id)
);
create index attachment_reads_attachment_idx on public.attachment_reads (attachment_id);

alter table public.message_reads enable row level security;
alter table public.attachment_reads enable row level security;

-- Clientes só consultam os próprios estados. Escrita acontece exclusivamente pelas RPCs abaixo.
revoke all on public.message_reads, public.attachment_reads from anon, authenticated;
grant select on public.message_reads, public.attachment_reads to authenticated;

create policy message_reads_select on public.message_reads for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active_user()) and exists (
    select 1 from public.messages m
     where m.id = message_id
       and m.created_at >= (select notification_started_at from public.notification_config where singleton)
  ));
create policy attachment_reads_select on public.attachment_reads for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active_user()) and exists (
    select 1 from public.attachments a
     where a.id = attachment_id
       and a.uploaded_at >= (select notification_started_at from public.notification_config where singleton)
       and exists (
         select 1 from storage.objects o
          where o.bucket_id = 'attachments' and o.name = a.storage_path
       )
  ));

-- Idempotente e atômica: duas máquinas podem marcar as mesmas mensagens sem duplicar linhas.
-- Só mensagens de hoje, acessíveis e enviadas por outra pessoa são registradas.
create function public.mark_messages_read(p_message_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_inserted integer;
begin
  if v_user is null or not public.is_active_user() then
    raise exception 'Usuário ativo obrigatório' using errcode = '42501';
  end if;
  if p_message_ids is null or cardinality(p_message_ids) = 0 then return 0; end if;
  if cardinality(p_message_ids) > 500 then
    raise exception 'Lote de mensagens excede 500 IDs' using errcode = '22023';
  end if;

  insert into public.message_reads (user_id, message_id)
  select v_user, m.id
    from public.messages m
   where m.id = any (p_message_ids)
     and m.user_id <> v_user
     and m.created_at >= (select notification_started_at from public.notification_config where singleton)
     and m.created_at >= public.sp_day_start(now())
  on conflict (user_id, message_id) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

-- Só um anexo existente, não expirado e enviado por outra pessoa pode ser marcado como visto.
create function public.mark_attachment_viewed(p_attachment_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := auth.uid();
  v_inserted integer;
begin
  if v_user is null or not public.is_active_user() then
    raise exception 'Usuário ativo obrigatório' using errcode = '42501';
  end if;

  insert into public.attachment_reads (user_id, attachment_id)
  select v_user, a.id
    from public.attachments a
   where a.id = p_attachment_id
     and a.uploaded_by is distinct from v_user
     and a.uploaded_at >= (select notification_started_at from public.notification_config where singleton)
     and a.expires_at > now()
     and exists (
       select 1 from storage.objects o
        where o.bucket_id = 'attachments' and o.name = a.storage_path
     )
  on conflict (user_id, attachment_id) do nothing;
  get diagnostics v_inserted = row_count;
  return v_inserted = 1;
end;
$$;

-- Contagem autoritativa para o usuário autenticado; não expõe conteúdo nem estados de terceiros.
create function public.unread_notification_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'messages', case when public.is_active_user() then (
      select count(*)::integer
        from public.messages m
       where m.created_at >= public.sp_day_start(now())
         and m.created_at >= (select notification_started_at from public.notification_config where singleton)
         and m.user_id <> auth.uid()
         and not exists (
           select 1 from public.message_reads r
            where r.user_id = auth.uid() and r.message_id = m.id
         )
    ) else 0 end,
    'attachments', case when public.is_active_user() then (
      select count(*)::integer
        from public.attachments a
       where a.expires_at > now()
         and a.uploaded_at >= (select notification_started_at from public.notification_config where singleton)
         and a.uploaded_by is distinct from auth.uid()
         and exists (
           select 1 from storage.objects o
            where o.bucket_id = 'attachments' and o.name = a.storage_path
         )
         and not exists (
           select 1 from public.attachment_reads r
            where r.user_id = auth.uid() and r.attachment_id = a.id
         )
    ) else 0 end
  );
$$;

revoke all on function public.mark_messages_read(uuid[]), public.mark_attachment_viewed(uuid), public.unread_notification_counts() from public, anon;
grant execute on function public.mark_messages_read(uuid[]), public.mark_attachment_viewed(uuid), public.unread_notification_counts() to authenticated;

-- Os demais computadores recebem somente eventos que passam pela RLS do usuário inscrito.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reads') then
      alter publication supabase_realtime add table public.message_reads;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attachment_reads') then
      alter publication supabase_realtime add table public.attachment_reads;
    end if;
  end if;
end;
$$;

COMMIT;
