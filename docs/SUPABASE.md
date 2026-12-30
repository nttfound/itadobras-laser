# Supabase — arquitetura, configuração e estado da migração

> **Estado:** backend pronto e testado localmente; falta apenas configurá-lo no seu projeto (guia abaixo) (banco, RLS, auditoria, funções, agendamentos). O aplicativo **ainda usa o armazenamento local**
> até as etapas 3–7 (cliente Supabase no app) serem concluídas. Nada do que existe foi alterado ou apagado.

## Arquitetura
```
Electron (React)  ──supabase-js (chave PUBLISHABLE + sessão do usuário)──►  Supabase
                                                                            ├─ Auth            login por usuário+senha (e-mail interno usuario@vcm.internal)
                                                                            ├─ PostgreSQL      tabelas + RLS + gatilhos (permissões, auditoria, versão)
                                                                            ├─ Realtime        itens, tags, clientes, cidades, anexos, mensagens…
                                                                            ├─ Storage         bucket privado "attachments" (anexos globais)
                                                                            ├─ Edge Functions  admin-users · images (Cloudinary) · maintenance (cron)
                                                                            └─ pg_cron         chat 00:00 (São Paulo) · manutenção a cada minuto
Cloudinary: só a Edge Function "images" conhece a API Secret.
```
Segredos (`VCM_SECRET_KEY`, `CLOUDINARY_URL`, `CRON_SECRET`) existem apenas como *secrets* das Edge Functions. O app só leva URL + chave publishable.

## Tabelas (supabase/migrations)
`profiles` (usuários; `role`, `status`, `is_primary`) · `permissions` (catálogo) · `user_permissions` · `cities` + `city_weekdays` (vários dias de carga) ·
`clients` · `tags` · `items` (+ `item_tags` com ordem, `image_id`, `version`, posições compartilhadas, `finished_at`) · `item_images` (public_id, secure_url…) ·
`attachments` (prazo de 1 h definido pelo servidor) · `messages` · `audit_log` (imutável).
IDs de negócio são `text` para preservar os ids atuais (`person-…`, `client-…`).

## Permissões (no banco, não só na tela)
| Permissão | Onde é aplicada |
|---|---|
| `addPerson` | RLS de insert em `items` + gatilho; trocar/remover imagem; função `images` |
| `manageTags` | RLS + gatilho em `tags` |
| `changeStatus` | gatilho `items_guard` (qualquer mudança de status); `finished_at` é gravado pelo servidor |
Nova permissão: `insert into permissions …` + usar `has_permission('nova')` numa política/gatilho. O administrador tem todas.

## Conflitos de edição simultânea
Cada registro editável tem `version`. As funções `save_item/save_city/save_client` recebem a versão que o usuário viu; se mudou, retornam erro `40001`
("alterado por outro usuário") e o app recarrega o registro. Arrastar cards não altera a versão; mudar só tags ou dias de carga altera.
Sem versão, a função apenas **cria** (id existente = erro `23505`). Com versão, apenas edita (registro excluído = `P0002`).

## Imagens no aplicativo
App → função `images` → Cloudinary. Não precisa de migrations, contas Supabase nem configuração por computador.
Secrets da função: `CLOUDINARY_URL` e `VCM_APP_TOKEN` (64 caracteres aleatórios). O mesmo `VCM_APP_TOKEN` e `VITE_SUPABASE_URL`
vão no `.env` da raiz e são embutidos no instalador. Quem tiver o instalador consegue extrair a chave e **enviar** imagens
(não consegue ler a API Secret nem apagar arquivos). Se vazar: troque o secret e gere um novo instalador.
Remover a imagem de um cadastro apaga só a referência. Nenhuma rotina apaga arquivos no Cloudinary.

## Exclusão de usuários e imagens
Quem tem anexos armazenados não pode ser excluído (erro 409): bloqueie e exclua depois que vencerem. Excluir um usuário remove suas permissões
e mensagens do chat; a autoria dos registros fica vazia.

## Guia de configuração (Windows / PowerShell) — rode na pasta do projeto, passo a passo
Pré-requisitos: Node 20+, a senha do banco do projeto (Project Settings → Database; se esquecer, "Reset database password") e a API Key + API Secret do Cloudinary (Console → Settings → API Keys).
Use `npx supabase …` (a CLI **não** é instalada com `npm i -g`). Digite credenciais **apenas no terminal**, nunca em arquivos do projeto.

**1. Conectar:** `npx supabase login` → `npx supabase link --project-ref bwwxvoxweuxzndevgwzw` (pede a senha do banco).
**2. Migrations:** `npx supabase db push --dry-run` (lista as migrations pendentes, sem aplicar) → `npx supabase db push`.
  A `…000005_integridade` cria índices de nomes únicos: se já houver duplicatas ela falha sem apagar nada; corrija-as manualmente e repita.
  **Aplique as migrations antes de publicar as funções.**
  Conferir (SQL Editor): `select tablename, rowsecurity from pg_tables where schemaname='public' order by 1;` (tudo `true`) e `select id from public.permissions order by 1;` (3 linhas).
**3. Secrets:** gere o CRON_SECRET (PowerShell):
  `$b = New-Object byte[] 32; (New-Object Security.Cryptography.RNGCryptoServiceProvider).GetBytes($b); ([BitConverter]::ToString($b) -replace '-','').ToLower()`
  `Copy-Item supabase\functions\.env.example supabase\functions\.env` → edite com `notepad` (VCM_SECRET_KEY, CLOUDINARY_URL, CRON_SECRET) →
  `npx supabase secrets set --env-file supabase/functions/.env` → `npx supabase secrets list` → **apague** `Remove-Item supabase\functions\.env`.
**4. Funções:** `npx supabase functions deploy admin-users images maintenance --no-verify-jwt` (sem Docker, acrescente `--use-api`).
**5. Agendamentos:** Dashboard → Database → Extensions: ligar **pg_cron**, **pg_net**, **supabase_vault**. No SQL Editor (sem salvar o snippet):
  `select vault.create_secret('https://bwwxvoxweuxzndevgwzw.supabase.co/functions/v1', 'vcm_functions_url');`
  `select vault.create_secret('<o mesmo CRON_SECRET>', 'vcm_cron_secret');` → depois rode o conteúdo de `supabase/schedule.sql`.
  Conferir: `select jobname, schedule, active from cron.job order by 1;` (3 jobs) e, após 2–3 min, `select status, return_message from cron.job_run_details order by start_time desc limit 5;`
  e `select status_code from net._http_response order by created desc limit 3;` (200).
**6. Administrador:** Authentication → Sign In / Providers → Email: desative *Confirm email* e *Allow new users to sign up*. Depois:
  `$env:SUPABASE_URL='https://bwwxvoxweuxzndevgwzw.supabase.co'; $env:VCM_SECRET_KEY='…'; $env:ADMIN_PASSWORD='…'; node scripts\bootstrap-admin.mjs; Remove-Item Env:VCM_SECRET_KEY, Env:ADMIN_PASSWORD`
**7. Verificação automática:** `cd scripts; npm install` e, com `SUPABASE_URL`, `VCM_PUBLISHABLE_KEY`, `ADMIN_PASSWORD` e `CRON_SECRET` definidos em `$env:`, `node verify-backend.mjs --realtime`.

## Testes
`npm test` roda tudo que não precisa de banco. Com um PostgreSQL local: `npm run test:db` (usa `VCM_TEST_PG`) aplica as migrations sobre um simulador de `auth`/`storage`
e verifica RLS, permissões, auditoria, versões, imagens, anexos, chat e a virada da meia-noite. **Não cobre** Realtime, GoTrue e Edge Functions rodando de verdade: valide no seu projeto.

## Recuperação de acesso
Os e-mails internos não recebem mensagens; "recuperar acesso" = o administrador redefine a senha (função `admin-users`, ação `set_password`).
