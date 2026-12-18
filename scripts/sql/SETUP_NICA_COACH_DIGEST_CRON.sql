-- Schedule send-nica-coach-digest (same pattern as SETUP_DAILY_ADMIN_SUMMARY_CRON.sql).
--
-- Use only after selecting database cron as the NICA digest scheduler.
-- Prerequisites:
-- 1. Extensions pg_cron, pg_net, and Supabase Vault available on the project.
-- 2. Vault secrets used by the admin summary job — same names:
--      daily_admin_summary_project_url   → https://YOUR_PROJECT_REF.supabase.co
--      daily_admin_summary_service_role_key → your service_role JWT
--    Create any missing entries in Vault before applying this script.
-- 3. Edge function send-nica-coach-digest deployed.
--
-- This job runs every 15 minutes. The function only sends email during the 8am Pacific hour.
--
-- To apply: Supabase Dashboard → SQL Editor → paste → Run.

do $setup$
declare
  secret_name text;
begin
  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'NICA digest scheduler requires Supabase Vault.';
  end if;

  foreach secret_name in array array[
    'daily_admin_summary_project_url',
    'daily_admin_summary_service_role_key'
  ] loop
    if not exists (
      select 1
      from vault.decrypted_secrets
      where name = secret_name
      having count(*) = 1
        and count(*) filter (where decrypted_secret ~ '[^[:space:]]') = 1
    ) then
      raise exception 'NICA digest scheduler requires exactly one nonblank Vault entry named %.', secret_name;
    end if;
  end loop;

  perform cron.schedule(
    'nica-coach-digest-email',
    '*/15 * * * *',
    $$
    select
      net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'daily_admin_summary_project_url') || '/functions/v1/send-nica-coach-digest',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'daily_admin_summary_service_role_key')
        ),
        body := jsonb_build_object('source', 'cron'),
        timeout_milliseconds := 60000
      ) as request_id;
    $$
  );
end;
$setup$;

-- If you need to remove this job later:
-- select cron.unschedule('nica-coach-digest-email');
