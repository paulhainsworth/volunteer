-- Hosted delivery alerts (REL-03). An hourly job calls send-delivery-alerts, which
-- claims today's new problems here and emails them to the alert recipient.
-- Each problem is claimed once per Pacific day so a lasting fault sends one email a day.

CREATE TABLE public.delivery_alert_sends (
  alert_key text NOT NULL,
  pacific_date date NOT NULL,
  summary text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (alert_key, pacific_date)
);
ALTER TABLE public.delivery_alert_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.delivery_alert_sends FROM anon, authenticated;

COMMENT ON TABLE public.delivery_alert_sends IS 'Delivery problems already emailed to the alert recipient, one row per problem per Pacific day.';

-- Current delivery problems. Summaries carry counts and dates only, never recipients or links.
CREATE FUNCTION public.delivery_health_problems(p_now timestamptz DEFAULT now())
RETURNS TABLE (alert_key text, summary text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  local_now timestamp := p_now AT TIME ZONE 'America/Los_Angeles';
  today date := (p_now AT TIME ZONE 'America/Los_Angeles')::date;
  summary_on boolean;
  digest_on boolean;
  reminders_on boolean;
  unconfirmed integer;
  job record;
BEGIN
  SELECT coalesce(s.admin_daily_volunteer_summary_enabled, false),
         coalesce(s.nica_coach_daily_digest_enabled, false),
         coalesce(s.shift_reminders_enabled, false)
    INTO summary_on, digest_on, reminders_on
    FROM public.email_digest_settings s ORDER BY s.id LIMIT 1;

  -- Both daily emails send in the 8 a.m. Pacific hour; allow until 10 a.m. for retries.
  IF coalesce(summary_on, false) AND local_now::time >= time '10:00'
     AND NOT EXISTS (
       SELECT 1 FROM public.admin_daily_summary_runs r
       WHERE r.summary_date = today - 1 AND r.status = 'sent'
     ) THEN
    alert_key := 'daily-summary';
    summary := format('The daily admin summary for %s has not been sent.', to_char(today - 1, 'FMMonth FMDD'));
    RETURN NEXT;
  END IF;

  IF coalesce(digest_on, false) AND local_now::time >= time '10:00'
     AND EXISTS (SELECT 1 FROM public.nica_coaches c WHERE c.email_end_date >= today)
     AND NOT EXISTS (SELECT 1 FROM public.nica_coach_digest_runs d WHERE d.pacific_date = today) THEN
    alert_key := 'nica-digest';
    summary := format('No NICA coach digest has been sent for %s.', to_char(today, 'FMMonth FMDD'));
    RETURN NEXT;
  END IF;

  -- A confirmation is sent while the parent waits, so 30 minutes without one means it failed.
  SELECT count(*) INTO unconfirmed
    FROM public.kids_clinic_signups k
   WHERE k.created_at BETWEEN p_now - interval '2 days' AND p_now - interval '30 minutes'
     AND k.confirmation_email_sent_at IS NULL;
  IF unconfirmed > 0 THEN
    alert_key := 'clinic-confirmations';
    summary := format('%s kids clinic registration(s) from the last two days have no confirmation email.', unconfirmed);
    RETURN NEXT;
  END IF;

  -- Each enabled scheduled email needs an active job whose latest run succeeded.
  IF to_regclass('cron.job') IS NOT NULL THEN
    FOR job IN EXECUTE $q$
      SELECT expected.name, j.active, (
               SELECT d.status FROM cron.job_run_details d
                WHERE d.jobid = j.jobid ORDER BY d.start_time DESC LIMIT 1
             ) AS last_status
        FROM (VALUES ('daily-admin-summary-email', $1), ('shift-reminder-email', $2)) AS expected(name, wanted)
        LEFT JOIN cron.job j ON j.jobname = expected.name
       WHERE expected.wanted
    $q$ USING coalesce(summary_on, false), coalesce(reminders_on, false)
    LOOP
      IF job.active IS DISTINCT FROM true THEN
        alert_key := 'scheduler-' || job.name;
        summary := format('The %s scheduler job is missing or paused.', job.name);
        RETURN NEXT;
      ELSIF job.last_status = 'failed' THEN
        alert_key := 'scheduler-' || job.name;
        summary := format('The latest run of the %s scheduler job failed.', job.name);
        RETURN NEXT;
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- Claim today's problems that have not been emailed yet.
CREATE FUNCTION public.claim_delivery_alerts(p_now timestamptz DEFAULT now())
RETURNS TABLE (alert_key text, summary text)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO public.delivery_alert_sends (alert_key, pacific_date, summary)
  SELECT p.alert_key, (p_now AT TIME ZONE 'America/Los_Angeles')::date, p.summary
    FROM public.delivery_health_problems(p_now) p
  ON CONFLICT ON CONSTRAINT delivery_alert_sends_pkey DO NOTHING
  RETURNING delivery_alert_sends.alert_key, delivery_alert_sends.summary;
$$;

-- Release claims when the alert email could not be sent, so the next run retries.
CREATE FUNCTION public.release_delivery_alerts(p_keys text[], p_now timestamptz DEFAULT now())
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.delivery_alert_sends
   WHERE alert_key = ANY (p_keys)
     AND pacific_date = (p_now AT TIME ZONE 'America/Los_Angeles')::date;
$$;

REVOKE ALL ON FUNCTION public.delivery_health_problems(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_delivery_alerts(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_delivery_alerts(text[], timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delivery_health_problems(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_delivery_alerts(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_delivery_alerts(text[], timestamptz) TO service_role;
