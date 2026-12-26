-- Run an event again: once a club event is over, its owner starts next year's from it in one step.
-- The new event is its own draft, so last year's shifts, signups and signed waivers stay as they were.
-- repeat_of is written only by repeat_event: signed-in users may insert and update only the events
-- columns granted in 20261211120000.

ALTER TABLE public.events
  ADD COLUMN repeat_of uuid UNIQUE REFERENCES public.events (id) ON DELETE SET NULL,
  ADD CONSTRAINT events_repeat_of_other_event CHECK (repeat_of <> id);

COMMENT ON COLUMN public.events.repeat_of IS 'The event this one was started from by repeat_event. Each event is repeated at most once.';

-- Copies teams, shifts, the waiver text, owners and the reply address into a new draft event, and
-- moves the dates with the race day as move_event_shifts does. Leaders are not copied: leading shows
-- volunteers' contact details, so the owners choose again. Returns the new event's id.
CREATE FUNCTION public.repeat_event(p_event_id uuid, p_name text, p_race_day date)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  today constant date := (now() AT TIME ZONE 'America/Los_Angeles')::date;
  new_id constant uuid := gen_random_uuid();
  new_name constant text := btrim(coalesce(p_name, ''));
  old_race_day date;
  new_slug text;
  months integer;
  team_ids jsonb;
BEGIN
  IF NOT public.can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can run it again' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Berkeley Omnium starts a new season instead' USING ERRCODE = '22023';
  END IF;
  IF length(new_name) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Enter a name of up to 120 characters' USING ERRCODE = '22023';
  END IF;
  IF p_race_day IS NULL OR p_race_day <= today OR p_race_day > '2100-12-31' THEN
    RAISE EXCEPTION 'Enter a race day that is still to come' USING ERRCODE = '22023';
  END IF;

  -- The row lock makes a second request wait. It then finds the first one's event and is refused.
  SELECT race_day INTO old_race_day FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.events WHERE repeat_of = p_event_id) THEN
    RAISE EXCEPTION 'This event has already been run again' USING ERRCODE = '22023', HINT = 'already_repeated';
  END IF;
  IF old_race_day IS NULL OR old_race_day >= today
    OR EXISTS (SELECT 1 FROM public.volunteer_roles WHERE event_id = p_event_id AND event_date >= today) THEN
    RAISE EXCEPTION 'This event is not over yet' USING ERRCODE = '22023', HINT = 'not_over';
  END IF;

  new_slug := btrim(left(btrim(regexp_replace(lower(new_name), '[^a-z0-9]+', '-', 'g'), '-'), 50), '-');
  IF new_slug = '' OR EXISTS (SELECT 1 FROM public.events WHERE slug = new_slug) THEN
    new_slug := btrim(new_slug || '-' || left(new_id::text, 8), '-');
  END IF;

  INSERT INTO public.events (id, slug, name, race_day, repeat_of)
  VALUES (new_id, new_slug, new_name, p_race_day, p_event_id);

  -- event_reply_to falls back to the first owner, so keep the order they were added in.
  INSERT INTO public.event_owners (event_id, profile_id, created_at)
  SELECT new_id, profile_id, created_at FROM public.event_owners WHERE event_id = p_event_id;

  INSERT INTO public.event_mail_settings (event_id, reply_to_email)
  SELECT new_id, reply_to_email FROM public.event_mail_settings WHERE event_id = p_event_id;

  INSERT INTO public.waiver_settings (event_id, waiver_text, version, updated_at)
  SELECT new_id, waiver_text, 1, now() FROM public.waiver_settings WHERE event_id = p_event_id;

  SELECT coalesce(jsonb_object_agg(id, gen_random_uuid()), '{}'::jsonb) INTO team_ids
  FROM public.volunteer_leader_domains WHERE event_id = p_event_id;

  -- Rows are built from the tables' own types, as in copy_event_template, so hosted-only columns copy too.
  INSERT INTO public.volunteer_leader_domains
  SELECT (jsonb_populate_record(
    NULL::public.volunteer_leader_domains,
    to_jsonb(team) || jsonb_build_object(
      'id', team_ids ->> team.id::text, 'event_id', new_id, 'leader_id', NULL,
      'created_at', now(), 'updated_at', now())
  )).*
  FROM public.volunteer_leader_domains team
  WHERE team.event_id = p_event_id;

  months := (extract(year FROM p_race_day) * 12 + extract(month FROM p_race_day)
    - extract(year FROM old_race_day) * 12 - extract(month FROM old_race_day))::integer;
  INSERT INTO public.volunteer_roles
  SELECT (jsonb_populate_record(
    NULL::public.volunteer_roles,
    to_jsonb(shift) || jsonb_build_object(
      'id', gen_random_uuid(), 'event_id', new_id, 'leader_id', NULL,
      'domain_id', team_ids -> shift.domain_id::text,
      'event_date', shift.event_date + (p_race_day - old_race_day),
      'completion_month', (shift.completion_month + make_interval(months => months))::date,
      'created_by', auth.uid(), 'created_at', now(), 'updated_at', now())
  )).*
  FROM public.volunteer_roles shift
  WHERE shift.event_id = p_event_id;

  RETURN new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.repeat_event(uuid, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.repeat_event(uuid, text, date) TO authenticated, service_role;

-- As in 20261225100000, and: opening signups on a repeated event brings last year's web address with
-- it, unless the new event has its own. Until then the address keeps showing last year's event.
CREATE OR REPLACE FUNCTION public.set_event_status(p_event_id uuid, p_status text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_status text;
  own_domain text;
  previous public.events;
BEGIN
  IF NOT public.can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can publish it' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Berkeley Omnium is always live' USING ERRCODE = '22023';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('draft', 'live') THEN
    RAISE EXCEPTION 'Status must be draft or live' USING ERRCODE = '22023';
  END IF;

  -- The row lock makes a status change wait for a confirmation in progress, and the reverse.
  SELECT status, domain INTO current_status, own_domain FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  IF current_status = p_status THEN
    RETURN p_status;
  END IF;
  IF p_status = 'live' AND NOT EXISTS (
    SELECT 1 FROM public.waiver_settings WHERE event_id = p_event_id AND btrim(coalesce(waiver_text, '')) <> ''
  ) THEN
    RAISE EXCEPTION 'Save the volunteer waiver before publishing' USING ERRCODE = '22023', HINT = 'needs_waiver';
  END IF;

  IF p_status = 'live' AND own_domain IS NULL THEN
    SELECT source.* INTO previous FROM public.events source
    JOIN public.events repeated ON repeated.repeat_of = source.id
    WHERE repeated.id = p_event_id AND source.domain_status = 'connected'
    FOR UPDATE OF source;
    IF FOUND THEN
      -- Addresses are unique, so the old event gives it up first.
      UPDATE public.events
      SET domain = NULL, domain_status = 'none', domain_dns = '[]'::jsonb, domain_checked_at = NULL, updated_at = now()
      WHERE id = previous.id;
      UPDATE public.events
      SET domain = previous.domain, domain_status = previous.domain_status,
        domain_dns = previous.domain_dns, domain_checked_at = previous.domain_checked_at
      WHERE id = p_event_id;
    END IF;
  END IF;

  UPDATE public.events SET status = p_status, updated_at = now() WHERE id = p_event_id;
  RETURN p_status;
END;
$$;
