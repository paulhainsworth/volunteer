-- The daily admin summary run log was created without row-level security,
-- so anyone with the public project key could read, change or delete it.
-- Only the send-daily-admin-summary Edge Function uses it, with the service
-- role, which bypasses row-level security.

ALTER TABLE public.admin_daily_summary_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_daily_summary_runs FROM anon, authenticated;
