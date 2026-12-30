-- Novas permissões individuais. Permissões antigas e atribuições existentes permanecem intactas.
insert into public.permissions (id, name, description) values
  ('manageClients', 'Gerenciar Clientes', 'Abrir, criar, editar e excluir clientes.'),
  ('manageCities', 'Gerenciar Cidades', 'Abrir, criar, editar e excluir cidades.'),
  ('editOrders', 'Editar pedidos', 'Editar os dados dos pedidos existentes.'),
  ('deleteOrders', 'Excluir pedidos', 'Excluir pedidos existentes.')
on conflict (id) do nothing;

-- Clientes e cidades: leitura continua disponível ao fluxo de pedidos; escrita requer a permissão própria.
create or replace function public.clients_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.has_permission('manageClients') then
    raise exception 'Sem permissão: manageClients' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' and auth.uid() is not null and exists (select 1 from public.items i where i.client_id = old.id)
    and not public.has_permission('deleteOrders') then
    raise exception 'Excluir este cliente também excluiria pedidos; Sem permissão: deleteOrders' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger b_clients_guard before insert or update or delete on public.clients
  for each row execute function public.clients_guard();

create or replace function public.cities_guard() returns trigger language plpgsql as $$
declare ign text[] := array['pos_x', 'pos_y', 'version', 'updated_at', 'updated_by'];
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  if tg_op = 'DELETE' or tg_op = 'INSERT' then
    if not public.has_permission('manageCities') then raise exception 'Sem permissão: manageCities' using errcode = '42501'; end if;
  elsif (to_jsonb(new) - ign) is distinct from (to_jsonb(old) - ign)
    and not public.has_permission('manageCities') then
    raise exception 'Sem permissão: manageCities' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger b_cities_guard before insert or update or delete on public.cities
  for each row execute function public.cities_guard();

create or replace function public.city_weekdays_guard() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not public.has_permission('manageCities') then
    raise exception 'Sem permissão: manageCities' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
create trigger b_city_weekdays_guard before insert or update or delete on public.city_weekdays
  for each row execute function public.city_weekdays_guard();

-- Edição de conteúdo e alteração de status de pedido usam permissões independentes.
create or replace function public.items_guard() returns trigger language plpgsql as $$
declare uid uuid := auth.uid();
        old_content jsonb;
        new_content jsonb;
begin
  if uid is null then return new; end if;
  if tg_op = 'INSERT' then
    if not public.has_permission('addPerson') then raise exception 'Sem permissão: addPerson' using errcode = '42501'; end if;
    if new.status <> 'pendente' and not public.has_permission('changeStatus') then raise exception 'Sem permissão: changeStatus' using errcode = '42501'; end if;
    if new.image_id is not null and not public.can_use_image(new.image_id) then raise exception 'Imagem não permitida' using errcode = '42501'; end if;
    new.updated_by := uid;
    if new.status = 'pronto' then new.finished_at := now(); new.finished_by := uid; else new.finished_at := null; new.finished_by := null; end if;
    return new;
  end if;
  old_content := to_jsonb(old) - array['status','image_id','finished_at','finished_by','pos_x','pos_y','version','updated_at','updated_by'];
  new_content := to_jsonb(new) - array['status','image_id','finished_at','finished_by','pos_x','pos_y','version','updated_at','updated_by'];
  if new_content is distinct from old_content and not public.has_permission('editOrders') then
    raise exception 'Sem permissão: editOrders' using errcode = '42501';
  end if;
  if new.image_id is distinct from old.image_id then
    if not public.has_permission('addPerson') then
      raise exception 'Sem permissão: addPerson' using errcode = '42501';
    end if;
    if new.image_id is not null and not public.can_use_image(new.image_id) then raise exception 'Imagem não permitida' using errcode = '42501'; end if;
  end if;
  if new.status is distinct from old.status then
    if not public.has_permission('changeStatus') then raise exception 'Sem permissão: changeStatus' using errcode = '42501'; end if;
    if new.status = 'pronto' then new.finished_at := now(); new.finished_by := uid;
    else new.finished_at := null; new.finished_by := null; end if;
  else
    new.finished_at := old.finished_at; new.finished_by := old.finished_by;
  end if;
  if new.version <> old.version then new.updated_by := uid; end if;
  return new;
end $$;

-- Exclusão e junções de pedido são protegidas mesmo em chamadas diretas à API.
drop policy if exists items_delete on public.items;
create policy items_delete on public.items for delete to authenticated using ((select public.has_permission('deleteOrders')));
drop policy if exists it_write on public.item_tags;
create policy it_insert on public.item_tags for insert to authenticated
  with check ((select public.is_active_user()) and (
    (select public.has_permission('editOrders')) or
    ((select public.has_permission('addPerson')) and exists (
      select 1 from public.items i where i.id = item_id and i.created_by = (select auth.uid()) and i.created_at >= transaction_timestamp()
    ))
  ));
create policy it_update on public.item_tags for update to authenticated
  using ((select public.is_active_user()) and (select public.has_permission('editOrders')))
  with check ((select public.is_active_user()) and (select public.has_permission('editOrders')));
create policy it_delete on public.item_tags for delete to authenticated
  using ((select public.is_active_user()) and (select public.has_permission('editOrders')));
