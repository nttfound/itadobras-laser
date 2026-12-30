-- Funções de segurança, gatilhos de integridade e auditoria

-- ===================== verificações de identidade/permissão (usadas por RLS e gatilhos) =====================
create function public.is_active_user() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'active')
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.status = 'active' and p.role = 'admin')
$$;

-- Administrador tem todas as permissões; os demais, somente as atribuídas (e só se a conta estiver ativa).
create function public.has_permission(p_permission text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.user_permissions up join public.profiles pr on pr.id = up.user_id
    where up.user_id = (select auth.uid()) and up.permission_id = p_permission and pr.status = 'active')
$$;

-- Início do dia (00:00) em São Paulo, como instante absoluto.
create function public.sp_day_start(p_now timestamptz default now()) returns timestamptz
language sql stable as $$ select date_trunc('day', p_now at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo' $$;

-- ===================== metadados de linha: autoria, datas e versão =====================
-- Quem está autenticado não consegue forjar created_by/created_at; contextos privilegiados (migração/serviço, uid nulo) podem informar.
create function public.row_meta() returns trigger language plpgsql as $$
declare uid uuid := auth.uid();
        ign text[] := array['pos_x', 'pos_y', 'version', 'updated_at', 'updated_by'];
begin
  if tg_op = 'INSERT' then
    if uid is not null then new.created_by := uid; new.created_at := now(); new.version := 1; new.updated_at := now(); end if;
    return new;
  end if;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  if (to_jsonb(new) - ign) = (to_jsonb(old) - ign) then  -- só mudou a posição (arrastar card): não conta como edição
    new.version := old.version; new.updated_at := old.updated_at;
    if to_jsonb(new) ? 'updated_by' then new.updated_by := old.updated_by; end if;
    return new;
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;

create trigger a_row_meta before insert or update on public.cities  for each row execute function public.row_meta();
create trigger a_row_meta before insert or update on public.clients for each row execute function public.row_meta();
create trigger a_row_meta before insert or update on public.tags    for each row execute function public.row_meta();
create trigger a_row_meta before insert or update on public.items   for each row execute function public.row_meta();

-- ===================== regras dos itens (permissões no BANCO, não só na tela) =====================
-- Só pode usar uma imagem recém-enviada por si mesmo (ou o administrador).
create function public.can_use_image(p_image uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.item_images i where i.id = p_image and (i.uploaded_by = (select auth.uid()) or public.is_admin()))
$$;

create function public.items_guard() returns trigger language plpgsql as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return new; end if;                         -- migração/serviço: valores informados valem
  if tg_op = 'INSERT' then
    if not public.has_permission('addPerson') then raise exception 'Sem permissão: addPerson' using errcode = '42501'; end if;
    if new.status <> 'pendente' and not public.has_permission('changeStatus') then raise exception 'Sem permissão: changeStatus' using errcode = '42501'; end if;
    if new.image_id is not null and not public.can_use_image(new.image_id) then raise exception 'Imagem não permitida' using errcode = '42501'; end if;
    new.updated_by := uid;
    if new.status = 'pronto' then new.finished_at := now(); new.finished_by := uid; else new.finished_at := null; new.finished_by := null; end if;
    return new;
  end if;
  if new.image_id is distinct from old.image_id then   -- trocar/remover imagem = mesma permissão de cadastrar pessoa
    if not public.has_permission('addPerson') then raise exception 'Sem permissão: addPerson' using errcode = '42501'; end if;
    if new.image_id is not null and not public.can_use_image(new.image_id) then raise exception 'Imagem não permitida' using errcode = '42501'; end if;
  end if;
  if new.status is distinct from old.status then
    if not public.has_permission('changeStatus') then raise exception 'Sem permissão: changeStatus' using errcode = '42501'; end if;
    if new.status = 'pronto' then new.finished_at := now(); new.finished_by := uid;   -- instante do servidor
    else new.finished_at := null; new.finished_by := null; end if;                    -- reabrir limpa o horário
  else
    new.finished_at := old.finished_at; new.finished_by := old.finished_by;           -- não dá para forjar
  end if;
  if new.version <> old.version then new.updated_by := uid; end if;
  return new;
end $$;
create trigger b_items_guard before insert or update on public.items for each row execute function public.items_guard();

-- tags exigem "Gerenciar Tags"
create function public.tags_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.has_permission('manageTags') then raise exception 'Sem permissão: manageTags' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
create trigger b_tags_guard before insert or update or delete on public.tags for each row execute function public.tags_guard();

-- imagem órfã = nenhum item a referencia; marca o instante (limpeza no Cloudinary após carência) e desmarca ao voltar a ser usada
create function public.items_image_refs() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.image_id is not null and (tg_op = 'DELETE' or new.image_id is distinct from old.image_id) then
    update public.item_images set orphaned_at = now()
     where id = old.image_id and orphaned_at is null and not exists (select 1 from public.items where image_id = old.image_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.image_id is not null then
    update public.item_images set orphaned_at = null where id = new.image_id and orphaned_at is not null;
  end if;
  return null;
end $$;
create trigger c_image_refs after insert or update of image_id or delete on public.items for each row execute function public.items_image_refs();

-- ===================== anexos: o prazo é do servidor =====================
create function public.attachments_meta() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.uploaded_by := auth.uid(); new.uploaded_at := now(); end if;
    new.expires_at := new.uploaded_at + interval '1 hour';
  else
    new.uploaded_at := old.uploaded_at; new.expires_at := old.expires_at; new.storage_path := old.storage_path;
  end if;
  return new;
end $$;
create trigger a_meta before insert or update on public.attachments for each row execute function public.attachments_meta();

-- ===================== chat: remetente e horário não podem ser forjados =====================
create function public.messages_meta() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid(); new.created_at := now();
    select name into new.user_name from public.profiles where id = auth.uid();
  end if;
  return new;
end $$;
create trigger a_meta before insert on public.messages for each row execute function public.messages_meta();

-- ===================== permissões atribuídas =====================
create function public.user_permissions_meta() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null then new.granted_by := auth.uid(); new.granted_at := now(); end if;
  return new;
end $$;
create trigger a_meta before insert on public.user_permissions for each row execute function public.user_permissions_meta();

-- ===================== histórico de alterações (não editável) =====================
create function public.audit_row() returns trigger language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); uname text; old_j jsonb; new_j jsonb; act text; rid text;
        ign text[] := array['pos_x', 'pos_y', 'version', 'updated_at', 'updated_by', 'last_seen_at'];
begin
  if tg_table_name = 'profiles' and uid is null then return null; end if;      -- gestão de usuários é registrada pela função administrativa
  old_j := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_j := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  if tg_op = 'UPDATE' and (new_j - ign) = (old_j - ign) then return null; end if;   -- arrastar card / presença não é "alteração"
  select string_agg(coalesce(new_j, old_j) ->> c, ':') into rid from unnest(string_to_array(tg_argv[0], ',')) as c;
  act := case tg_op when 'INSERT' then 'create' when 'DELETE' then 'delete'
         else case when tg_table_name = 'items' and new_j ->> 'status' is distinct from old_j ->> 'status' then 'status_change' else 'update' end end;
  if uid is not null then select name into uname from public.profiles where id = uid; end if;
  insert into public.audit_log (user_id, user_name, action, table_name, record_id, old_value, new_value)
  values (uid, uname, act, tg_table_name, rid, old_j, new_j);
  return null;
end $$;

create trigger z_audit after insert or update or delete on public.items            for each row execute function public.audit_row('id');
create trigger z_audit after insert or update or delete on public.item_tags        for each row execute function public.audit_row('item_id,tag_id');
create trigger z_audit after insert or update or delete on public.clients          for each row execute function public.audit_row('id');
create trigger z_audit after insert or update or delete on public.cities           for each row execute function public.audit_row('id');
create trigger z_audit after insert or update or delete on public.city_weekdays    for each row execute function public.audit_row('city_id,weekday');
create trigger z_audit after insert or update or delete on public.tags             for each row execute function public.audit_row('id');
create trigger z_audit after insert or update or delete on public.user_permissions for each row execute function public.audit_row('user_id,permission_id');
create trigger z_audit after insert or update or delete on public.profiles         for each row execute function public.audit_row('id');
create trigger z_audit after insert or delete on public.attachments                for each row execute function public.audit_row('id');

create function public.audit_immutable() returns trigger language plpgsql as $$
begin raise exception 'O histórico de alterações não pode ser modificado.' using errcode = '42501'; end $$;
create trigger audit_no_update before update or delete on public.audit_log for each row execute function public.audit_immutable();
create trigger audit_no_truncate before truncate on public.audit_log for each statement execute function public.audit_immutable();

-- ===================== manutenção (somente serviço/cron) =====================
-- Apaga as mensagens de dias anteriores (tudo antes das 00:00 de hoje em São Paulo). Idempotente: pode rodar a qualquer hora.
create function public.purge_chat(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.messages where created_at < public.sp_day_start(p_now);
  get diagnostics n = row_count;
  return n;
end $$;

-- Imagens sem uso há mais que a carência (a partir de quando ficaram órfãs ou foram enviadas e nunca usadas).
create function public.orphan_images(p_grace interval default interval '15 minutes')
returns table (id uuid, public_id text)
language sql stable security definer set search_path = public as $$
  select i.id, i.public_id from public.item_images i
  where not exists (select 1 from public.items t where t.image_id = i.id)
    and coalesce(i.orphaned_at, i.uploaded_at) < now() - p_grace
$$;
