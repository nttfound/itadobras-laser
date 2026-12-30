-- Visual Connection Manager — esquema relacional (Etapa 2)
-- IDs de negócio são TEXT para preservar exatamente os ids já existentes (person-…, client-…, cityrec-…, tag-…).
-- Usuários usam o uuid do Supabase Auth; o id antigo fica em profiles.legacy_id.

-- ===================== usuários =====================
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  legacy_id   text unique,
  username    text not null check (username = lower(username) and username ~ '^[a-z0-9._-]{2,32}$'),
  name        text not null check (length(btrim(name)) between 1 and 80),
  email       text not null,                       -- e-mail interno gerado (usuario@vcm.internal) ou real
  role        text not null default 'user' check (role in ('admin', 'user')),
  is_primary  boolean not null default false,      -- administrador principal: não editável nem excluível
  status      text not null default 'active' check (status in ('active', 'blocked')),
  created_at  timestamptz not null default now(),
  last_seen_at timestamptz
);
create unique index profiles_username_key on public.profiles (username);
create unique index profiles_single_primary on public.profiles (is_primary) where is_primary;

-- ===================== permissões (catálogo extensível) =====================
create table public.permissions (
  id          text primary key check (id ~ '^[A-Za-z][A-Za-z0-9_]{1,40}$'),
  name        text not null,
  description text not null default ''
);
create table public.user_permissions (
  user_id       uuid not null references public.profiles (id) on delete cascade,
  permission_id text not null references public.permissions (id) on delete cascade,
  granted_at    timestamptz not null default now(),
  granted_by    uuid references public.profiles (id) on delete set null,
  primary key (user_id, permission_id)
);
create index user_permissions_permission_idx on public.user_permissions (permission_id);

-- ===================== cidades / clientes / tags =====================
create table public.cities (
  id          text primary key check (id <> ''),
  name        text not null check (length(btrim(name)) between 1 and 80),
  color       text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  pos_x       double precision,
  pos_y       double precision,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);
create unique index cities_name_key on public.cities (lower(btrim(name)));

-- Uma cidade pode ter vários dias de carga (1 = segunda … 5 = sexta).
create table public.city_weekdays (
  city_id text not null references public.cities (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 5),
  primary key (city_id, weekday)
);

create table public.clients (
  id          text primary key check (id <> ''),
  name        text not null check (length(btrim(name)) between 1 and 120),
  city_id     text not null references public.cities (id) on delete restrict,
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);
create index clients_city_idx on public.clients (city_id);

create table public.tags (
  id          text primary key check (id <> ''),
  name        text not null check (length(btrim(name)) between 1 and 40),
  color       text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  version     integer not null default 1,
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now()
);

-- ===================== itens / pedidos =====================
-- Nome e cidade do item vêm do cliente (client_id): fonte única, sem cópia que possa divergir.
create table public.items (
  id          text primary key check (id <> ''),
  client_id   text not null references public.clients (id) on delete cascade,
  notes       text check (notes is null or length(notes) <= 2000),
  status      text not null default 'pendente' check (status in ('pendente', 'produzindo', 'pronto')),
  pos_x       double precision,                    -- posição no canvas, compartilhada por todos
  pos_y       double precision,
  version     integer not null default 1,          -- controle de conflito (edição simultânea)
  created_at  timestamptz not null default now(),
  created_by  uuid references public.profiles (id) on delete set null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id) on delete set null,
  finished_at timestamptz,
  finished_by uuid references public.profiles (id) on delete set null,
  constraint items_finished_only_when_ready check (status = 'pronto' or finished_at is null)
);
create index items_client_idx on public.items (client_id);
create index items_open_idx on public.items (client_id) where status <> 'pronto';
create index items_status_finished_idx on public.items (status, finished_at desc);

create table public.item_tags (
  item_id  text not null references public.items (id) on delete cascade,
  tag_id   text not null references public.tags (id) on delete cascade,
  position smallint not null default 0,            -- a ordem das tags no card é preservada
  primary key (item_id, tag_id)
);
create index item_tags_tag_idx on public.item_tags (tag_id);

-- ===================== imagens (Cloudinary) =====================
-- O arquivo fica no Cloudinary; aqui só as referências. Vários itens podem usar a mesma imagem (items.image_id).
-- Sem nenhum item referenciando, a imagem fica "órfã" e é apagada do Cloudinary após uma carência (desfazer seguro).
create table public.item_images (
  id          uuid primary key default gen_random_uuid(),
  public_id   text not null unique check (public_id ~ '^visual-connection-manager/(clientes|pessoas|outros)/[A-Za-z0-9_-]{1,64}_[a-f0-9]{16}$'),
  secure_url  text not null check (secure_url like 'https://%'),
  format      text not null,
  bytes       bigint,
  width       integer,
  height      integer,
  owner_type  text not null default 'pessoa' check (owner_type in ('cliente', 'pessoa', 'outro')),
  owner_id    text not null,                       -- cliente/item relacionado ao envio
  uploaded_at timestamptz not null default now(),
  uploaded_by uuid references public.profiles (id) on delete set null,
  orphaned_at timestamptz
);
create index item_images_orphan_idx on public.item_images (orphaned_at) where orphaned_at is not null;

alter table public.items add column image_id uuid references public.item_images (id) on delete set null;
create index items_image_idx on public.items (image_id) where image_id is not null;

-- ===================== anexos globais =====================
create table public.attachments (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(name) between 1 and 255),
  ext          text not null check (ext in ('.dxf', '.dwg', '.pdf', '.zip')),
  size         bigint not null check (size >= 0 and size <= 104857600),
  storage_path text not null unique,
  uploaded_at  timestamptz not null default now(),
  expires_at   timestamptz not null,
  uploaded_by  uuid references public.profiles (id) on delete set null,
  constraint attachments_one_hour check (expires_at = uploaded_at + interval '1 hour')
);
create index attachments_expires_idx on public.attachments (expires_at);

-- ===================== chat =====================
create table public.messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  user_name  text not null,
  content    text not null check (length(btrim(content)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_created_idx on public.messages (created_at);

-- ===================== histórico =====================
create table public.audit_log (
  id         bigint generated always as identity primary key,
  user_id    uuid,                                 -- sem FK: o histórico sobrevive à exclusão do usuário
  user_name  text,
  action     text not null,
  table_name text not null,
  record_id  text,
  old_value  jsonb,
  new_value  jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);
create index audit_log_record_idx on public.audit_log (table_name, record_id);
create index audit_log_user_idx on public.audit_log (user_id);
