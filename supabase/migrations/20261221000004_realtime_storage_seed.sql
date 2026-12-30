-- Catálogo de permissões (extensível: nova permissão = nova linha + uso em has_permission('...'))
insert into public.permissions (id, name, description) values
  ('addPerson',    'Adicionar Pessoa',            'Cadastrar novos itens e alterar a imagem dos itens.'),
  ('manageTags',   'Gerenciar Tags',              'Criar, editar e excluir tags.'),
  ('changeStatus', 'Alterar Status dos Pedidos',  'Mudar o status dos itens (Pendente, Produzindo, Pronto).')
on conflict (id) do nothing;

-- Realtime: as mudanças destas tabelas chegam a todos os computadores (respeitando a RLS)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.items, public.item_tags, public.item_images, public.clients, public.cities,
      public.city_weekdays, public.tags, public.attachments, public.messages, public.profiles, public.user_permissions;
  end if;
end $$;

-- Anexos globais: bucket privado; só é possível baixar enquanto existir um registro não expirado
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 104857600) on conflict (id) do nothing;

create policy attachments_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (select public.is_active_user())
    and (storage.foldername(name))[1] = (select auth.uid())::text and name ~* '\.(dxf|dwg|pdf|zip)$');
create policy attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (select public.is_active_user())
    and exists (select 1 from public.attachments a where a.storage_path = objects.name and a.expires_at > now()));
create policy attachments_remove on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (select public.is_active_user()));
