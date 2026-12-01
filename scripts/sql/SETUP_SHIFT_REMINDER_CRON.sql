-- Schedule automatic shift reminder emails in Supabase.
--
-- What this does:
-- Calls the send-shift-reminders edge function every 15 minutes. The function sends
-- from 9am Pacific onward, emails volunteers whose shifts are 7 days or 1 day away,
-- and uses shift_reminder_sends so each reminder is delivered once. Runs later in the
-- day retry any failed delivery. Admins can turn reminders off in Communications.
--
-- Before running:
-- - Apply migration 20261130000000_add_shift_reminders.sql
-- - Deploy the send-shift-reminders edge function (it needs the RESEND_API_KEY secret)
-- - This job reuses the Vault secrets created by SETUP_DAILY_ADMIN_SUMMARY_CRON.sql.
--   If they do not exist yet, create them first (replace the placeholders):
--   select vault.create_secret('https://YOUR_PROJECT_REF.supabase.co', 'daily_admin_summary_project_url');
--   select vault.create_secret('YOUR_SUPABASE_SERVICE_ROLE_KEY', 'daily_admin_summary_service_role_key');

create extension if not exists pg_cron;
create extension if not exists pg_net;

select
  cron.schedule(
    'shift-reminder-email',
    '*/15 * * * *',
    $$
    select
      net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'daily_admin_summary_project_url') || '/functions/v1/send-shift-reminders',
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
-- select cron.unschedule('shift-reminder-email');
