-- Segurança de linha (RLS) em TODAS as tabelas + RPCs

-- Nada para quem não está autenticado; autenticados só passam pelas políticas abaixo.
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
revoke execute on all functions in schema public from public, anon;

alter table public.profiles         enable row level security;
alter table public.permissions      enable row level security;
alter table public.user_permissions enable row level security;
alter table public.cities           enable row level security;
alter table public.city_weekdays    enable row level security;
alter table public.clients          enable row level security;
alter table public.tags             enable row level security;
alter table public.items            enable row level security;
alter table public.item_tags        enable row level security;
alter table public.item_images      enable row level security;
alter table public.attachments      enable row level security;
alter table public.messages         enable row level security;
alter table public.audit_log        enable row level security;

grant execute on function public.is_active_user(), public.is_admin(), public.has_permission(text), public.sp_day_start(timestamptz), public.can_use_image(uuid) to authenticated;

-- ---------- perfis: ver todos (nomes) se ativo; o próprio sempre; só a "presença" é editável pelo próprio usuário ----------
grant select (id, legacy_id, username, name, role, is_primary, status, created_at, last_seen_at) on public.profiles to authenticated;  -- e-mail NÃO é exposto
grant update (last_seen_at) on public.profiles to authenticated;
create policy profiles_select on public.profiles for select to authenticated using (id = (select auth.uid()) or (select public.is_active_user()));
create policy profiles_presence on public.profiles for update to authenticated using (id = (select auth.uid()) and (select public.is_active_user())) with check (id = (select auth.uid()));
-- criar/alterar/excluir usuários, papéis e status: somente pela Edge Function administrativa (chave de serviço)

-- ---------- permissões ----------
grant select on public.permissions to authenticated;
create policy permissions_select on public.permissions for select to authenticated using ((select public.is_active_user()));
grant select, insert, delete on public.user_permissions to authenticated;
create policy up_select on public.user_permissions for select to authenticated using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy up_insert on public.user_permissions for insert to authenticated with check ((select public.is_admin()));
create policy up_delete on public.user_permissions for delete to authenticated using ((select public.is_admin()));

-- ---------- cadastros (qualquer usuário ativo, como no app hoje) ----------
grant select, insert, update, delete on public.cities, public.city_weekdays, public.clients to authenticated;
create policy cities_all  on public.cities        for all to authenticated using ((select public.is_active_user())) with check ((select public.is_active_user()));
create policy cwd_all     on public.city_weekdays for all to authenticated using ((select public.is_active_user())) with check ((select public.is_active_user()));
create policy clients_all on public.clients       for all to authenticated using ((select public.is_active_user())) with check ((select public.is_active_user()));

-- ---------- tags: leitura para todos; escrita só com "Gerenciar Tags" ----------
grant select, insert, update, delete on public.tags to authenticated;
create policy tags_select on public.tags for select to authenticated using ((select public.is_active_user()));
create policy tags_insert on public.tags for insert to authenticated with check ((select public.has_permission('manageTags')));
create policy tags_update on public.tags for update to authenticated using ((select public.has_permission('manageTags'))) with check ((select public.has_permission('manageTags')));
create policy tags_delete on public.tags for delete to authenticated using ((select public.has_permission('manageTags')));

-- ---------- itens: criar exige "Adicionar Pessoa"; status exige "Alterar Status" (gatilho items_guard) ----------
grant select, insert, update, delete on public.items, public.item_tags to authenticated;
create policy items_select on public.items for select to authenticated using ((select public.is_active_user()));
create policy items_insert on public.items for insert to authenticated with check ((select public.has_permission('addPerson')));
create policy items_update on public.items for update to authenticated using ((select public.is_active_user())) with check ((select public.is_active_user()));
create policy items_delete on public.items for delete to authenticated using ((select public.is_active_user()));
create policy it_select on public.item_tags for select to authenticated using ((select public.is_active_user()));
create policy it_write  on public.item_tags for all    to authenticated using ((select public.is_active_user())) with check ((select public.is_active_user()));

-- ---------- imagens: leitura; registros só pela Edge Function (serviço) ----------
grant select on public.item_images to authenticated;
create policy img_select on public.item_images for select to authenticated using ((select public.is_active_user()));

-- ---------- anexos: só os não expirados; prazo definido pelo servidor ----------
grant select, insert, delete on public.attachments to authenticated;
create policy att_select on public.attachments for select to authenticated using ((select public.is_active_user()) and expires_at > now());
create policy att_insert on public.attachments for insert to authenticated with check ((select public.is_active_user()) and uploaded_by = (select auth.uid()));
create policy att_delete on public.attachments for delete to authenticated using ((select public.is_active_user()));

-- ---------- chat: só as de hoje (São Paulo); não é possível enviar como outra pessoa ----------
grant select, insert on public.messages to authenticated;
create policy msg_select on public.messages for select to authenticated using ((select public.is_active_user()) and created_at >= public.sp_day_start());
create policy msg_insert on public.messages for insert to authenticated with check ((select public.is_active_user()) and user_id = (select auth.uid()));

-- ---------- histórico: somente administradores leem; ninguém escreve (gatilhos) ----------
grant select on public.audit_log to authenticated;
create policy audit_select on public.audit_log for select to authenticated using ((select public.is_admin()));

-- ---------- manutenção: apenas serviço ----------
revoke execute on function public.purge_chat(timestamptz), public.orphan_images(interval) from public, anon, authenticated;
grant execute on function public.purge_chat(timestamptz), public.orphan_images(interval) to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;

-- ===================== RPCs (SECURITY INVOKER: RLS e gatilhos valem para quem chama) =====================
-- Criar (versão nula) ou editar (com a versão que o usuário viu) um item e suas tags numa única transação.
create function public.save_item(p_id text, p_client_id text, p_notes text, p_tag_ids text[], p_image_id uuid default null, p_expected_version integer default null)
returns public.items language plpgsql as $$
declare it public.items; i integer := 0; t text;
begin
  if p_expected_version is null then
    insert into public.items (id, client_id, notes, image_id) values (p_id, p_client_id, nullif(btrim(p_notes), ''), p_image_id) returning * into it;
  else
    update public.items set client_id = p_client_id, notes = nullif(btrim(p_notes), ''), image_id = p_image_id
     where id = p_id and version = p_expected_version returning * into it;
    if not found then
      if exists (select 1 from public.items where id = p_id) then
        raise exception 'conflict' using errcode = '40001', hint = 'O registro foi alterado por outro usuário.';
      end if;
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  end if;
  delete from public.item_tags where item_id = p_id;
  foreach t in array coalesce(p_tag_ids, '{}') loop
    i := i + 1;
    insert into public.item_tags (item_id, tag_id, position) values (p_id, t, i) on conflict do nothing;
  end loop;
  return it;
end $$;

-- Cidade + dias de carga atomicamente (ao menos um dia). Edição com controle de versão.
create function public.save_city(p_id text, p_name text, p_color text, p_weekdays smallint[], p_expected_version integer default null)
returns public.cities language plpgsql as $$
declare c public.cities;
begin
  if p_weekdays is null or cardinality(p_weekdays) = 0 then raise exception 'A cidade precisa de ao menos um dia de carga.' using errcode = '22023'; end if;
  insert into public.cities as ci (id, name, color) values (p_id, btrim(p_name), p_color)
  on conflict (id) do update set name = excluded.name, color = coalesce(excluded.color, ci.color)
    where p_expected_version is null or ci.version = p_expected_version
  returning * into c;
  if c.id is null then raise exception 'conflict' using errcode = '40001', hint = 'O registro foi alterado por outro usuário.'; end if;
  delete from public.city_weekdays where city_id = p_id and not (weekday = any (p_weekdays));
  insert into public.city_weekdays (city_id, weekday) select p_id, d from unnest(p_weekdays) d on conflict do nothing;
  return c;
end $$;

create function public.save_client(p_id text, p_name text, p_city_id text, p_expected_version integer default null)
returns public.clients language plpgsql as $$
declare c public.clients;
begin
  insert into public.clients as cl (id, name, city_id) values (p_id, btrim(p_name), p_city_id)
  on conflict (id) do update set name = excluded.name, city_id = excluded.city_id
    where p_expected_version is null or cl.version = p_expected_version
  returning * into c;
  if c.id is null then raise exception 'conflict' using errcode = '40001', hint = 'O registro foi alterado por outro usuário.'; end if;
  return c;
end $$;

-- Posições do canvas (compartilhadas) em lote: {"id": {"x": 1, "y": 2}, ...}; x/y nulos = recalcular.
create function public.set_positions(p_items jsonb default '{}'::jsonb, p_cities jsonb default '{}'::jsonb) returns void
language sql as $$
  update public.items i set pos_x = (v.value ->> 'x')::double precision, pos_y = (v.value ->> 'y')::double precision from jsonb_each(p_items) v where i.id = v.key;
  update public.cities c set pos_x = (v.value ->> 'x')::double precision, pos_y = (v.value ->> 'y')::double precision from jsonb_each(p_cities) v where c.id = v.key;
$$;

grant execute on function public.save_item(text, text, text, text[], uuid, integer), public.save_city(text, text, text, smallint[], integer),
  public.save_client(text, text, text, integer), public.set_positions(jsonb, jsonb) to authenticated;

-- No Supabase, funções novas em "public" ganham EXECUTE para anon por padrão: fechamos (anônimo não chama nada; já não acessa tabelas).
revoke execute on all functions in schema public from anon;
