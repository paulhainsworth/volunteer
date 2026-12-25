-- Event page checklist: a club event remembers its first race day and that its owner looked
-- through the shifts, and its owner can move every shift to a new race day in one step.
-- Signed-in users may update only the events columns granted in 20261211120000, so these two
-- columns change only through the functions below. Berkeley Omnium is refused by both.

ALTER TABLE public.events
  ADD COLUMN race_day date,
  ADD COLUMN shifts_checked_at timestamptz;

COMMENT ON COLUMN public.events.race_day IS 'First race day, set by move_event_shifts. Null until an owner sets it.';
COMMENT ON COLUMN public.events.shifts_checked_at IS 'When an owner first said the shifts look right.';

-- Moves every dated shift by the days between p_from and p_to, so setup days and second race days
-- keep their place around the race. Shifts with only a month move by whole months; shifts with
-- neither stay. Returns how many shifts moved. The same day twice just records the race day.
CREATE FUNCTION public.move_event_shifts(p_event_id uuid, p_from date, p_to date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_race_day date;
  months integer;
  moved integer := 0;
BEGIN
  IF NOT public.can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can move its shifts' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Berkeley Omnium''s dates are set by its season' USING ERRCODE = '22023';
  END IF;
  IF p_from IS NULL OR p_to IS NULL
    OR p_from NOT BETWEEN '2000-01-01' AND '2100-12-31' OR p_to NOT BETWEEN '2000-01-01' AND '2100-12-31' THEN
    RAISE EXCEPTION 'Enter both race days' USING ERRCODE = '22023';
  END IF;

  -- The row lock makes a second request wait. It then sees the new race day and is refused,
  -- so a repeated request can't move the shifts twice.
  SELECT race_day INTO current_race_day FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  IF current_race_day IS NOT NULL AND current_race_day <> p_from THEN
    RAISE EXCEPTION 'The race day has already changed' USING ERRCODE = '22023', HINT = 'race_day_changed';
  END IF;

  IF p_from <> p_to THEN
    months := (extract(year FROM p_to) * 12 + extract(month FROM p_to)
      - extract(year FROM p_from) * 12 - extract(month FROM p_from))::integer;
    UPDATE public.volunteer_roles
    SET event_date = event_date + (p_to - p_from),
      completion_month = (completion_month + make_interval(months => months))::date
    WHERE event_id = p_event_id
      AND (event_date IS NOT NULL OR (completion_month IS NOT NULL AND months <> 0));
    GET DIAGNOSTICS moved = ROW_COUNT;
  END IF;

  UPDATE public.events SET race_day = p_to, updated_at = now() WHERE id = p_event_id;
  RETURN moved;
END;
$$;

CREATE FUNCTION public.mark_event_shifts_checked(p_event_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  checked_at timestamptz;
BEGIN
  IF NOT public.can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can set it up' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Berkeley Omnium has no setup checklist' USING ERRCODE = '22023';
  END IF;
  UPDATE public.events
  SET shifts_checked_at = coalesce(shifts_checked_at, now()), updated_at = now()
  WHERE id = p_event_id
  RETURNING shifts_checked_at INTO checked_at;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  RETURN checked_at;
END;
$$;

REVOKE ALL ON FUNCTION public.move_event_shifts(uuid, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_event_shifts_checked(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_event_shifts(uuid, date, date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_event_shifts_checked(uuid) TO authenticated, service_role;
