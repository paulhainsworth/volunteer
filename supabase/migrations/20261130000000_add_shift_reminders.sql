-- Automatic shift reminders: an admin switch, a ledger that sends each reminder once,
-- and service-role functions the scheduled send-shift-reminders function calls.
ALTER TABLE public.email_digest_settings
  ADD COLUMN shift_reminders_enabled boolean NOT NULL DEFAULT true;

-- One row per reminder sent. The event date is part of the key so a rescheduled shift
-- gets fresh reminders for its new date.
CREATE TABLE public.shift_reminder_sends (
  signup_id uuid NOT NULL REFERENCES public.signups(id) ON DELETE CASCADE,
  days_before smallint NOT NULL CHECK (days_before IN (1, 7)),
  event_date date NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (signup_id, days_before, event_date)
);
ALTER TABLE public.shift_reminder_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shift_reminder_sends FROM PUBLIC, anon, authenticated;

-- Claims up to p_limit unclaimed reminders for confirmed signups whose dated shift is
-- 7 or 1 days after p_today, and returns one notice per claim. The caller loops in
-- small batches so a failed run leaves the rest unclaimed. Archived-season, undated,
-- and unmailable signups are skipped.
CREATE FUNCTION public.claim_shift_reminders(p_today date, p_limit integer DEFAULT 25)
RETURNS SETOF jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT s.id AS signup_id, s.volunteer_id, r.id AS role_id, r.name, r.event_date,
      r.start_time, r.end_time, r.location, r.leader_id, r.domain_id,
      (r.event_date - p_today)::smallint AS days_before,
      u.email, p.first_name, p.last_name
    FROM public.signups s
    JOIN public.volunteer_roles r ON r.id = s.role_id
    JOIN auth.users u ON u.id = s.volunteer_id
    JOIN public.profiles p ON p.id = s.volunteer_id
    LEFT JOIN public.volunteer_season season ON season.id = 1
    WHERE s.status = 'confirmed'
      AND u.email IS NOT NULL
      AND r.event_date IN (p_today + 7, p_today + 1)
      AND (season.active_year IS NULL OR r.event_date >= make_date(season.active_year, 1, 1))
      AND NOT EXISTS (
        SELECT 1 FROM public.shift_reminder_sends sent
        WHERE sent.signup_id = s.id AND sent.event_date = r.event_date
          AND sent.days_before = (r.event_date - p_today)
      )
    ORDER BY s.id
    LIMIT greatest(p_limit, 1)
  ), claimed AS (
    INSERT INTO public.shift_reminder_sends (signup_id, days_before, event_date)
    SELECT due.signup_id, due.days_before, due.event_date FROM due
    ON CONFLICT DO NOTHING
    RETURNING shift_reminder_sends.signup_id, shift_reminder_sends.days_before
  )
  SELECT jsonb_build_object(
    'signupId', d.signup_id,
    'daysBefore', d.days_before,
    'recipients', jsonb_build_array(d.email),
    'volunteerName', concat_ws(' ', d.first_name, d.last_name),
    'firstName', d.first_name,
    'guardianName', NULL,
    'roleId', d.role_id, 'roleName', d.name, 'roleDate', d.event_date, 'roleMonth', NULL,
    'roleStart', d.start_time, 'roleEnd', d.end_time, 'roleLocation', d.location,
    'leaderName', nullif(concat_ws(' ', leader.first_name, leader.last_name), ''),
    'leaderEmail', leader_user.email,
    'leaderPhone', leader.phone
  )
  FROM claimed c
  JOIN due d ON d.signup_id = c.signup_id AND d.days_before = c.days_before
  LEFT JOIN public.volunteer_leader_domains dom ON dom.id = d.domain_id
  LEFT JOIN public.profiles leader ON leader.id = coalesce(dom.leader_id, d.leader_id)
  LEFT JOIN auth.users leader_user ON leader_user.id = leader.id;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_shift_reminders(date, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_shift_reminders(date, integer) TO service_role;

-- Undo a claim after a failed delivery so the next scheduled run retries it.
CREATE FUNCTION public.release_shift_reminder(p_signup uuid, p_days_before smallint, p_event_date date)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.shift_reminder_sends
  WHERE signup_id = p_signup AND days_before = p_days_before AND event_date = p_event_date;
$$;
REVOKE ALL ON FUNCTION public.release_shift_reminder(uuid, smallint, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_shift_reminder(uuid, smallint, date) TO service_role;
