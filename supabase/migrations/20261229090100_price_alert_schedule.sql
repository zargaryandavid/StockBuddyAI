-- Checks price alerts every 15 minutes on weekdays while US markets are open
-- (13:00-21:59 UTC covers 9:30-16:00 New York time in summer and winter).
--
-- The database calls the app's /api/cron/alerts with the app's CRON_SECRET. Both the address
-- and the secret are kept in Supabase Vault, never in code:
--   select vault.create_secret('https://www.myportfoliobuddy.com/api/cron/alerts', 'alerts_cron_url');
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');
-- Until both exist (a local database, for one) the job runs but calls nothing.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule(
  'price-alerts',
  '*/15 13-21 * * 1-5',
  $$
  select net.http_get(
    url := address.decrypted_secret,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret.decrypted_secret),
    timeout_milliseconds := 120000
  )
  from vault.decrypted_secrets address, vault.decrypted_secrets secret
  where address.name = 'alerts_cron_url' and secret.name = 'cron_secret'
  $$
);
