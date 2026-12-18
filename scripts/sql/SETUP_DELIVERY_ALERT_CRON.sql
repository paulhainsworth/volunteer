-- Schedule the hourly delivery alert check in Supabase.
--
-- What this does:
-- Calls the send-delivery-alerts edge function at 20 minutes past every hour. The
-- function emails the ALERT_EMAIL recipient about delivery problems: a missed daily
-- admin summary or NICA digest, kids clinic registrations with no confirmation, or a
-- missing, paused or failing scheduler job for an enabled email. Each problem is
-- reported once per Pacific day while it lasts.
--
-- Before running:
-- - Apply migration 20261208170000_add_delivery_alerts.sql
-- - Set the ALERT_EMAIL secret (comma-separated addresses) and deploy send-delivery-alerts
-- - This job reuses the Vault secrets created by SETUP_DAILY_ADMIN_SUMMARY_CRON.sql.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select
  cron.schedule(
    'delivery-alert-check',
    '20 * * * *',
    $$
    select
      net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'daily_admin_summary_project_url') || '/functions/v1/send-delivery-alerts',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'daily_admin_summary_service_role_key')
        ),
        body := jsonb_build_object('source', 'cron'),
        timeout_milliseconds := 30000
      ) as request_id;
    $$
  );

-- To stop the job later:
-- select cron.unschedule('delivery-alert-check');
