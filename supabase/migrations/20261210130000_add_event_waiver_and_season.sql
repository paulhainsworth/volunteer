-- Events for other clubs, step 1b: each event gets its own waiver settings and roster season,
-- and each signed waiver records its event. Berkeley Omnium keeps row id 1 in both settings
-- tables, so every reader that asks for id 1 (the app, has_applicable_waiver and
-- record_volunteer_waiver) still gets Berkeley Omnium. Readers that apply the season to a
-- shift now match the shift's own event; with one event the result is the same as today.

-- Settings tables: one row per event. The id = 1 check goes; new rows number from 2.
ALTER TABLE public.waiver_settings DROP CONSTRAINT waiver_settings_id_check;
ALTER TABLE public.waiver_settings
  ADD COLUMN event_id uuid NOT NULL DEFAULT 'b0000000-0000-4000-8000-000000000001'::uuid UNIQUE REFERENCES public.events (id) ON DELETE CASCADE;
CREATE SEQUENCE public.waiver_settings_id_seq START 2 OWNED BY public.waiver_settings.id;
ALTER TABLE public.waiver_settings ALTER COLUMN id SET DEFAULT nextval('public.waiver_settings_id_seq');

ALTER TABLE public.volunteer_season DROP CONSTRAINT volunteer_season_id_check;
ALTER TABLE public.volunteer_season
  ADD COLUMN event_id uuid NOT NULL DEFAULT 'b0000000-0000-4000-8000-000000000001'::uuid UNIQUE REFERENCES public.events (id) ON DELETE CASCADE;
CREATE SEQUENCE public.volunteer_season_id_seq START 2 OWNED BY public.volunteer_season.id;
ALTER TABLE public.volunteer_season ALTER COLUMN id SET DEFAULT nextval('public.volunteer_season_id_seq');

-- Signed waivers belong to an event. record_volunteer_waiver inserts without one, so it goes
-- to Berkeley Omnium through the default (the trigger covers an explicit NULL).
ALTER TABLE public.waivers
  ADD COLUMN event_id uuid NOT NULL DEFAULT 'b0000000-0000-4000-8000-000000000001'::uuid REFERENCES public.events (id);
CREATE INDEX waivers_event_id_idx ON public.waivers (event_id);
CREATE TRIGGER waivers_default_event BEFORE INSERT ON public.waivers
  FOR EACH ROW EXECUTE FUNCTION public.default_to_berkeley_omnium_event();

-- The public shift list hides archived shifts using the season of the shift's own event.
DROP POLICY "Public role listings show the active season" ON public.volunteer_roles;
CREATE POLICY "Public role listings show the active season"
  ON public.volunteer_roles AS RESTRICTIVE FOR SELECT TO anon
  USING (NOT EXISTS (
    SELECT 1 FROM public.volunteer_season
    WHERE volunteer_season.event_id = volunteer_roles.event_id
      AND coalesce(volunteer_roles.event_date, volunteer_roles.completion_month) < make_date(active_year, 1, 1)
  ));

-- Owners change their own event's waiver and season, and see waivers signed for it.
CREATE POLICY "Event owners update their waiver settings"
  ON public.waiver_settings FOR UPDATE TO authenticated
  USING (public.is_event_owner(event_id)) WITH CHECK (public.is_event_owner(event_id));
CREATE POLICY "Event owners change their roster season"
  ON public.volunteer_season FOR UPDATE TO authenticated
  USING (public.is_event_owner(event_id)) WITH CHECK (public.is_event_owner(event_id));
CREATE POLICY "Event owners see waivers signed for their events"
  ON public.waivers FOR SELECT TO authenticated
  USING (public.is_event_owner(event_id));

-- The functions below are the production definitions with one change each, noted above it.

-- Archived-shift guard: use the season of the shift's event.
CREATE OR REPLACE FUNCTION public.guard_archived_shift_signup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  season_year integer;
BEGIN
  IF NEW.status <> 'confirmed' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'confirmed' AND OLD.role_id = NEW.role_id AND OLD.volunteer_id = NEW.volunteer_id THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT active_year INTO season_year FROM public.volunteer_season
  WHERE event_id = (SELECT event_id FROM public.volunteer_roles WHERE id = NEW.role_id) FOR SHARE;
  IF EXISTS (
    SELECT 1 FROM public.volunteer_roles
    WHERE id = NEW.role_id AND coalesce(event_date, completion_month) < make_date(season_year, 1, 1)
  ) THEN
    RAISE EXCEPTION 'This volunteer shift belongs to an archived season';
  END IF;

  RETURN NEW;
END;
$function$;

-- Shift reminders: use the season of each shift's event.
CREATE OR REPLACE FUNCTION public.claim_shift_reminders(p_today date, p_limit integer DEFAULT 25)
 RETURNS SETOF jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    LEFT JOIN public.volunteer_season season ON season.event_id = r.event_id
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
$function$;

-- Season preview (Berkeley Omnium's rollover screen): count Berkeley Omnium shifts only.
CREATE OR REPLACE FUNCTION public.preview_volunteer_season(p_active_year integer)
 RETURNS TABLE(archived_shifts bigint, inactive_volunteers bigint, retained_staff bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  season_start date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Only administrators can preview a roster rollover' USING ERRCODE = '42501';
  END IF;
  IF p_active_year IS NULL OR p_active_year NOT BETWEEN 2001 AND 2100 THEN
    RAISE EXCEPTION 'Enter a roster year between 2001 and 2100' USING ERRCODE = '22023';
  END IF;
  season_start := make_date(p_active_year, 1, 1);

  RETURN QUERY
  WITH shift_dates AS (
    SELECT id, coalesce(event_date, completion_month) AS scheduled_date FROM public.volunteer_roles
    WHERE event_id = 'b0000000-0000-4000-8000-000000000001'::uuid
  ), participation AS (
    SELECT s.volunteer_id,
           bool_or(d.scheduled_date < season_start) AS has_history,
           bool_or(d.scheduled_date IS NULL OR d.scheduled_date >= season_start) AS takes_active_shift
    FROM public.signups s JOIN shift_dates d ON d.id = s.role_id
    WHERE s.status = 'confirmed'
    GROUP BY s.volunteer_id
  )
  SELECT
    (SELECT count(*) FROM shift_dates WHERE scheduled_date < season_start),
    (SELECT count(*) FROM participation p JOIN public.profiles u ON u.id = p.volunteer_id
      WHERE u.role = 'volunteer' AND p.has_history AND NOT p.takes_active_shift),
    (SELECT count(*) FROM public.profiles WHERE role IN ('admin', 'volunteer_leader'));
END;
$function$;

-- Waiver check: only a waiver signed for Berkeley Omnium counts against its settings.
CREATE OR REPLACE FUNCTION public.has_applicable_waiver(p_volunteer uuid, p_assessment_date date)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.waivers w
    JOIN public.waiver_settings s ON s.id = 1 AND s.event_id = w.event_id AND s.version = w.waiver_version
    WHERE w.volunteer_id = p_volunteer
      AND w.age_assessment_date IS NOT NULL
      AND (
        (w.declared_minor AND w.parent_signed_at IS NOT NULL)
        OR (NOT w.declared_minor AND w.age_assessment_date <= p_assessment_date)
      )
  );
$function$;
