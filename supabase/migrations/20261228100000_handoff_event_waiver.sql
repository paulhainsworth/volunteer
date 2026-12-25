-- Accepting a hand-off checked Berkeley Omnium's waiver for every shift, so someone who had signed
-- only another club's waiver was refused that club's shift. Check the shift's own event instead,
-- and return the event so the hand-off page can open the right waiver.
-- Both functions keep their existing grants.
CREATE OR REPLACE FUNCTION public.get_shift_handoff(p_handoff_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', h.id,
    'status', CASE WHEN h.status = 'pending' AND h.expires_at <= now() THEN 'expired' ELSE h.status END,
    'acceptedByYou', h.accepted_by IS NOT DISTINCT FROM auth.uid() AND h.status = 'accepted',
    'expiresAt', h.expires_at,
    'fromFirstName', giver.first_name,
    'roleId', r.id, 'roleName', r.name, 'eventDate', r.event_date, 'completionMonth', r.completion_month,
    'startTime', r.start_time, 'endTime', r.end_time, 'location', r.location,
    'eventId', r.event_id
  )
  FROM public.shift_handoffs h
  JOIN public.volunteer_roles r ON r.id = h.role_id
  JOIN public.profiles giver ON giver.id = h.from_volunteer
  WHERE h.id = p_handoff_id
    AND h.recipient_email = (SELECT lower(email) FROM auth.users WHERE id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.accept_shift_handoff(p_handoff_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  volunteer uuid := auth.uid();
  handoff public.shift_handoffs%ROWTYPE;
  given public.signups%ROWTYPE;
  assignment public.signups%ROWTYPE;
  shift public.volunteer_roles%ROWTYPE;
  pacific_now timestamp := now() AT TIME ZONE 'America/Los_Angeles';
BEGIN
  IF volunteer IS NULL THEN
    RAISE EXCEPTION 'Sign in before accepting a shift' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO handoff FROM public.shift_handoffs WHERE id = p_handoff_id FOR UPDATE;
  IF NOT FOUND OR handoff.recipient_email IS DISTINCT FROM
      (SELECT lower(email) FROM auth.users WHERE id = volunteer) THEN
    RAISE EXCEPTION 'This hand-off was sent to a different email address' USING ERRCODE = '42501';
  END IF;
  IF handoff.status <> 'pending' THEN
    RAISE EXCEPTION 'This hand-off is no longer available';
  END IF;
  IF handoff.expires_at <= now() THEN
    RAISE EXCEPTION 'This hand-off has expired';
  END IF;

  -- Lock the role the same way signup confirmation does, then the giver's seat.
  SELECT * INTO shift FROM public.volunteer_roles WHERE id = handoff.role_id FOR NO KEY UPDATE;
  IF shift.event_date < pacific_now::date OR (shift.event_date = pacific_now::date
      AND shift.end_time > shift.start_time AND shift.end_time <= pacific_now::time) THEN
    RAISE EXCEPTION 'This shift has already happened';
  END IF;
  SELECT * INTO given FROM public.signups WHERE id = handoff.signup_id FOR UPDATE;
  IF given.status IS DISTINCT FROM 'confirmed' OR given.volunteer_id <> handoff.from_volunteer THEN
    RAISE EXCEPTION 'This hand-off is no longer available';
  END IF;
  SELECT * INTO assignment FROM public.signups WHERE role_id = handoff.role_id AND volunteer_id = volunteer;
  IF assignment.status = 'confirmed' THEN
    RAISE EXCEPTION 'You are already signed up for this shift';
  END IF;
  IF NOT public.has_applicable_waiver(volunteer, coalesce(shift.event_date, CURRENT_DATE), shift.event_id) THEN
    RAISE EXCEPTION 'Sign the current waiver before accepting this shift' USING HINT = 'waiver_required';
  END IF;

  -- Release the giver's seat first so the capacity check counts the move as one seat.
  UPDATE public.signups SET status = 'cancelled' WHERE id = given.id;
  IF assignment.id IS NULL THEN
    INSERT INTO public.signups (role_id, volunteer_id, status)
    VALUES (handoff.role_id, volunteer, 'confirmed')
    RETURNING * INTO assignment;
  ELSE
    UPDATE public.signups SET status = 'confirmed', signed_up_at = now()
    WHERE id = assignment.id
    RETURNING * INTO assignment;
  END IF;
  -- Overrides the cancellation the signup trigger applied when the giver's seat was released.
  UPDATE public.shift_handoffs
  SET status = 'accepted', accepted_by = volunteer, accepted_at = now(), new_signup_id = assignment.id
  WHERE id = handoff.id;
  RETURN jsonb_build_object('signup', to_jsonb(assignment), 'roleId', handoff.role_id);
END;
$$;
