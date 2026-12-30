# Integração do aplicativo com Supabase

O cliente Electron agora usa Supabase Auth, Postgres, Realtime e Storage. Cloudinary continua recebendo as imagens; a função `images` registra os metadados em `public.item_images`. A sessão Auth é armazenada em arquivo cifrado pelo `safeStorage` do Electron. As preferências de enquadramento do canvas continuam locais.

## Publicação pendente

Esta alteração não conectou nem modificou o projeto remoto. Para colocar a versão em produção, faça estas etapas no projeto Supabase correto:

1. Confira o destino da CLI e veja o plano sem aplicar nada:

   ```powershell
   npx supabase link --project-ref bwwxvoxweuxzndevgwzw
   npx supabase db push --dry-run
   ```

2. Com autorização para atualizar o banco, aplique as migrations existentes:

   ```powershell
   npx supabase db push
   ```

   Elas criam o esquema/RLS, as RPCs usadas pelo cliente, o bucket `attachments` e habilitam Realtime. Não há migração automática de dados locais; o app começa com as tabelas existentes no servidor e não cria registros fictícios.

3. Configure secrets somente no Supabase. `VCM_SECRET_KEY` (ou `SUPABASE_SERVICE_ROLE_KEY`), `VCM_PUBLISHABLE_KEY`, `CLOUDINARY_URL`, `VCM_APP_TOKEN` e `CRON_SECRET` nunca devem ser copiados para o código do cliente. Publique as funções, após revisar o diff:

   ```powershell
   npx supabase functions deploy admin-users images maintenance --no-verify-jwt
   ```

   `admin-users` valida a sessão e o papel administrativo no código; `images` valida a sessão, a permissão de envio e o token do aplicativo; `maintenance` valida `CRON_SECRET`.

4. Configure Auth para não aceitar cadastro público e desative confirmação de e-mail para as contas internas `usuario@vcm.internal`. Crie o administrador principal uma vez usando `scripts/bootstrap-admin.mjs`, com `VCM_SECRET_KEY` e `ADMIN_PASSWORD` somente no terminal. Nunca embuta essas variáveis no instalador.

5. Configure `pg_cron`, `pg_net` e `supabase_vault`, e execute `supabase/schedule.sql` no SQL Editor para expirar anexos e limpar mensagens antigas. O job de manutenção apaga anexos expirados do Storage; não apaga imagens do Cloudinary.

6. No `.env` local do build, configure somente os valores públicos `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` e o token do aplicativo `VCM_APP_TOKEN`. Depois gere o instalador:

   ```powershell
   npm run dist
   ```

   Instale o mesmo build nos quatro computadores. Eles apontarão para as mesmas tabelas, mensagens e anexos no Supabase.

## Limites conhecidos do cliente

- A gravação do quadro usa as RPCs existentes (`save_item`, `save_city`, `save_client`, `set_positions`) e grava tags e exclusões com operações protegidas por RLS. Uma ação que abrange vários registros pode consistir em mais de uma requisição; se uma etapa falhar, a tela mostra erro e mantém o estado local anterior, mas a etapa já confirmada no servidor pode continuar aplicada.
- O cliente não inclui migração dos cadastros que estavam no `localStorage` antigo. Preserve uma cópia dos dados antigos antes de remover instalações antigas; qualquer importação deve ser planejada separadamente e revisada antes de gravar no banco.
- A Edge Function `images` mudou e precisa ser publicada junto com o cliente. Um instalador antigo não envia o token de sessão exigido pela nova função.
