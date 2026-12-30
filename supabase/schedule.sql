-- Agendamentos (pg_cron). Rode UMA vez no SQL Editor do Supabase, DEPOIS de publicar as funções.
-- 1) habilite as extensões em Database > Extensions: pg_cron, pg_net, supabase_vault
-- 2) cadastre os segredos (troque os valores):
--      select vault.create_secret('https://bwwxvoxweuxzndevgwzw.supabase.co/functions/v1', 'vcm_functions_url');
--      select vault.create_secret('<mesmo valor de CRON_SECRET das funções>', 'vcm_cron_secret');

-- Chat: apaga tudo de dias anteriores às 00:00 de São Paulo (03:00 UTC; o Brasil não tem horário de verão).
-- A rotina horária é um "catch-up": apaga tudo antes da meia-noite de hoje, então nunca falha por ficar parado.
select cron.unschedule(jobid) from cron.job where jobname in ('vcm-chat-midnight', 'vcm-chat-catchup', 'vcm-maintenance');
select cron.schedule('vcm-chat-midnight', '0 3 * * *', $$select public.purge_chat()$$);
select cron.schedule('vcm-chat-catchup',  '7 * * * *', $$select public.purge_chat()$$);

-- Manutenção a cada minuto: anexos vencidos (arquivo + registro), arquivos soltos, imagens órfãs no Cloudinary.
select cron.schedule('vcm-maintenance', '* * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'vcm_functions_url') || '/maintenance',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'vcm_cron_secret')),
    body    := '{}'::jsonb)
$$);
