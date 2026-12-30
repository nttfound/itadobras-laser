-- Integridade: autoria, conflitos de edição, nomes únicos e reserva segura de imagens.
-- Não remove nem mescla dados. Se houver duplicatas normalizadas, falha antes de criar qualquer índice;
-- resolva-as manualmente e só então aplique novamente.

-- Verifica todos os conflitos em conjunto para não deixar a causa escondida atrás do primeiro índice.
do $migration$
declare duplicates text;
begin
  select string_agg(format('%s; nome normalizado=%L; ids=%s', entity, normalized_name, ids), E'\n')
    into duplicates
  from (
    select 'cities'::text as entity,
           lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))) as normalized_name,
           string_agg(id, ', ' order by id) as ids
      from public.cities
     group by lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))
    having count(*) > 1
    union all
    select format('clients na cidade %s', city_id),
           lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))),
           string_agg(id, ', ' order by id)
      from public.clients
     group by city_id, lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))
    having count(*) > 1
    union all
    select 'tags',
           lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))),
           string_agg(id, ', ' order by id)
      from public.tags
     group by lower(btrim(regexp_replace(name, '\s+', ' ', 'g')))
    having count(*) > 1
  ) as conflicts;

  if duplicates is not null then
    raise exception using
      errcode = 'P0001',
      message = 'Migration 20261222000005 interrompida: existem nomes duplicados após normalização.',
      detail = duplicates,
      hint = 'Revise e resolva manualmente os grupos listados. Nenhum registro foi alterado.';
  end if;
end
$migration$;

-- Índices únicos (mesma regra do app: ignora maiúsculas e espaços extras).
create unique index cities_name_norm_key  on public.cities  (lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))));
create unique index clients_city_name_key on public.clients (city_id, lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))));
create unique index tags_name_norm_key    on public.tags    (lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))));

-- ===================== autoria x exclusão de usuário; versão quando só os "filhos" mudam =====================
create or replace function public.row_meta() returns trigger language plpgsql as $$
declare uid uuid := auth.uid();
        ign text[] := array['pos_x', 'pos_y', 'version', 'updated_at', 'updated_by'];
        o jsonb; n jsonb; col text; gone text[] := '{}';
begin
  if tg_op = 'INSERT' then
    if uid is not null then new.created_by := uid; new.created_at := now(); new.version := 1; new.updated_at := now(); end if;
    return new;
  end if;
  o := to_jsonb(old); n := to_jsonb(new);
  -- ON DELETE SET NULL: a autoria só pode ser esvaziada quando o usuário não existe mais
  foreach col in array array['created_by', 'updated_by', 'finished_by'] loop
    if o ->> col is not null and n ->> col is null
       and not exists (select 1 from public.profiles p where p.id = (o ->> col)::uuid) then
      gone := gone || col;
    end if;
  end loop;
  new.created_at := old.created_at;
  if cardinality(gone) > 0 and (n - gone - ign) = (o - gone - ign) then   -- só a limpeza da autoria: não é edição
    new.version := old.version; new.updated_at := old.updated_at;
    return new;
  end if;
  if not ('created_by' = any (gone)) then new.created_by := old.created_by; end if;
  if coalesce(current_setting('vcm.touch', true), '') <> 'on'
     and (to_jsonb(new) - ign) = (o - ign) then  -- só mudou a posição (arrastar card): não conta como edição
    new.version := old.version; new.updated_at := old.updated_at;
    if n ? 'updated_by' then new.updated_by := old.updated_by; end if;
    return new;
  end if;
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;

-- ===================== RPCs: criar não sobrescreve; editar exige a versão; excluído não volta =====================
create or replace function public.save_item(p_id text, p_client_id text, p_notes text, p_tag_ids text[], p_image_id uuid default null, p_expected_version integer default null)
returns public.items language plpgsql as $$
declare it public.items; i integer := 0; t text;
        wanted text[] := array(select u.t from unnest(coalesce(p_tag_ids, '{}')) with ordinality as u(t, n) group by u.t order by min(u.n));
begin
  if p_expected_version is null then
    insert into public.items (id, client_id, notes, image_id) values (p_id, p_client_id, nullif(btrim(p_notes), ''), p_image_id) returning * into it;
  else
    if wanted is distinct from array(select tag_id from public.item_tags where item_id = p_id order by position) then
      perform set_config('vcm.touch', 'on', true);   -- mudar só as tags também gera nova versão
    end if;
    update public.items set client_id = p_client_id, notes = nullif(btrim(p_notes), ''), image_id = p_image_id
     where id = p_id and version = p_expected_version returning * into it;
    if not found then
      perform set_config('vcm.touch', '', true);
      if exists (select 1 from public.items where id = p_id) then
        raise exception 'conflict' using errcode = '40001', hint = 'O registro foi alterado por outro usuário.';
      end if;
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    perform set_config('vcm.touch', '', true);
  end if;
  delete from public.item_tags where item_id = p_id;
  foreach t in array wanted loop
    i := i + 1;
    insert into public.item_tags (item_id, tag_id, position) values (p_id, t, i);
  end loop;
  return it;
end $$;

create or replace function public.save_city(p_id text, p_name text, p_color text, p_weekdays smallint[], p_expected_version integer default null)
returns public.cities language plpgsql as $$
declare c public.cities;
begin
  if p_weekdays is null or cardinality(p_weekdays) = 0 then raise exception 'A cidade precisa de ao menos um dia de carga.' using errcode = '22023'; end if;
  if p_expected_version is null then
    insert into public.cities (id, name, color) values (p_id, btrim(p_name), p_color) returning * into c;
  else
    if array(select distinct d from unnest(p_weekdays) d order by d)
       is distinct from array(select weekday from public.city_weekdays where city_id = p_id order by weekday) then
      perform set_config('vcm.touch', 'on', true);
    end if;
    update public.cities set name = btrim(p_name), color = coalesce(p_color, color)
     where id = p_id and version = p_expected_version returning * into c;
    if not found then
      perform set_config('vcm.touch', '', true);
      if exists (select 1 from public.cities where id = p_id) then
        raise exception 'conflict' using errcode = '40001', hint = 'O registro foi alterado por outro usuário.';
      end if;
      raise exception 'not_found' using errcode = 'P0002';
    end if;
    perform set_config('vcm.touch', '', true);
  end if;
  delete from public.city_weekdays where city_id = p_id and not (weekday = any (p_weekdays));
  insert into public.city_weekdays (city_id, weekday) select p_id, d from unnest(p_weekdays) d on conflict do nothing;
  return c;
end $$;

create or replace function public.save_client(p_id text, p_name text, p_city_id text, p_expected_version integer default null)
returns public.clients language plpgsql as $$
declare c public.clients;
begin
  if p_expected_version is null then
    insert into public.clients (id, name, city_id) values (p_id, btrim(p_name), p_city_id) returning * into c;
    return c;
  end if;
  update public.clients set name = btrim(p_name), city_id = p_city_id
   where id = p_id and version = p_expected_version returning * into c;
  if found then return c; end if;
  if exists (select 1 from public.clients where id = p_id) then
    raise exception 'conflict' using errcode = '40001', hint = 'O registro foi alterado por outro usuário.';
  end if;
  raise exception 'not_found' using errcode = 'P0002';
end $$;

-- ===================== imagens: reutilização e limpeza sem corrida =====================
alter table public.item_images add column if not exists deleting_at timestamptz;  -- reserva temporária, sem rotina de exclusão automática

-- Reuso entre usuários com addPerson é intencional para imagens compartilhadas da equipe:
-- o app deduplica uploads pelo proprietário/conteúdo. A permissão continua exigida no items_guard.
create or replace function public.can_use_image(p_image uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_permission('addPerson')
     and exists (select 1 from public.item_images i where i.id = p_image)
$$;
revoke all on function public.can_use_image(uuid) from public, anon;
grant execute on function public.can_use_image(uuid) to authenticated;

-- Ao ligar uma imagem a um item, trava a referência e recusa a que já está sendo removida.
create or replace function public.items_image_lock() returns trigger language plpgsql security definer set search_path = public as $$
declare d timestamptz;
begin
  if new.image_id is null or (tg_op = 'UPDATE' and new.image_id is not distinct from old.image_id) then return new; end if;
  select deleting_at into d from public.item_images where id = new.image_id for key share;
  if d is not null then raise exception 'Imagem em remoção; envie novamente.' using errcode = '55006'; end if;
  return new;
end $$;
drop trigger if exists b_image_lock on public.items;
create trigger b_image_lock before insert or update of image_id on public.items for each row execute function public.items_image_lock();

-- A carência recomeça sempre que a imagem deixa de ser usada.
create or replace function public.items_image_refs() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.image_id is not null and (tg_op = 'DELETE' or new.image_id is distinct from old.image_id) then
    update public.item_images set orphaned_at = now()
     where id = old.image_id and not exists (select 1 from public.items where image_id = old.image_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.image_id is not null then
    update public.item_images set orphaned_at = null where id = new.image_id and orphaned_at is not null;
  end if;
  return null;
end $$;

-- Reserva as órfãs antes de apagar no Cloudinary (FOR UPDATE espera/bloqueia quem tenta usá-las).
create or replace function public.claim_orphan_images(p_grace interval default interval '15 minutes')
returns table (id uuid, public_id text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare r record;
begin
  for r in select i.id, i.public_id, i.deleting_at from public.item_images i
            where i.deleting_at is not null or coalesce(i.orphaned_at, i.uploaded_at) < now() - p_grace
            for update skip locked loop
    if r.deleting_at is null then
      if exists (select 1 from public.items t where t.image_id = r.id) then continue; end if;
      update public.item_images i set deleting_at = now() where i.id = r.id;
    end if;
    return query select r.id, r.public_id;
  end loop;
end $$;

revoke execute on function public.claim_orphan_images(interval), public.items_image_lock() from public, anon, authenticated;
grant execute on function public.claim_orphan_images(interval) to service_role;

-- RPCs usadas pelo Electron: execução somente para sessões autenticadas.
-- CREATE OR REPLACE preserva ACLs existentes, então a revogação é explícita.
revoke all on function public.save_item(text, text, text, text[], uuid, integer) from public, anon, service_role;
revoke all on function public.save_city(text, text, text, smallint[], integer) from public, anon, service_role;
revoke all on function public.save_client(text, text, text, integer) from public, anon, service_role;
revoke all on function public.set_positions(jsonb, jsonb) from public, anon, service_role;
grant execute on function public.save_item(text, text, text, text[], uuid, integer),
  public.save_city(text, text, text, smallint[], integer),
  public.save_client(text, text, text, integer),
  public.set_positions(jsonb, jsonb) to authenticated;
