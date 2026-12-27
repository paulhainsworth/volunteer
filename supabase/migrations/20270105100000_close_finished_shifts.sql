-- A volunteer can't sign up for a shift that is over. Owners, administrators and leaders can
-- still add someone afterwards, to record who helped: they don't use this function.
-- Everything else in the function is as it was in 20261211140000. CREATE OR REPLACE keeps its grants.

CREATE OR REPLACE FUNCTION public.confirm_volunteer_signup(
  p_role_id uuid,
  p_phone text DEFAULT NULL,
  p_consent jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  volunteer uuid := auth.uid();
  assignment public.signups%ROWTYPE;
  assessment_date date;
  shift_event uuid;
  event_status text;
  shift public.volunteer_roles%ROWTYPE;
  pacific_now timestamp := now() AT TIME ZONE 'America/Los_Angeles';
BEGIN
  IF volunteer IS NULL THEN
    RAISE EXCEPTION 'Sign in before confirming your signup' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO shift FROM public.volunteer_roles WHERE id = p_role_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Volunteer role not found';
  END IF;
  assessment_date := coalesce(shift.event_date, CURRENT_DATE);
  shift_event := shift.event_id;
  SELECT * INTO assignment FROM public.signups WHERE role_id = p_role_id AND volunteer_id = volunteer;
  IF assignment.status = 'confirmed' THEN
    RETURN jsonb_build_object('signup', to_jsonb(assignment), 'created', false);
  END IF;
  -- Lock the event itself, including a draft, so a status change waits for this signup.
  -- The missing-shift error also covers an event that is not live, so a caller cannot tell a hidden shift exists.
  SELECT status INTO event_status FROM public.events WHERE id = shift_event FOR SHARE;
  IF NOT FOUND OR event_status IS DISTINCT FROM 'live' THEN
    RAISE EXCEPTION 'Volunteer role not found';
  END IF;
  -- The same cutoff as accept_shift_handoff. A shift that ends at or before its start time
  -- runs past midnight, so it closes with its day. A month-long job closes with its month.
  IF shift.event_date < pacific_now::date
     OR (shift.event_date = pacific_now::date AND shift.end_time > shift.start_time AND shift.end_time <= pacific_now::time)
     OR (shift.event_date IS NULL AND shift.completion_month + interval '1 month' <= pacific_now::date) THEN
    RAISE EXCEPTION 'This shift has already happened';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = volunteer
      AND nullif(btrim(p.emergency_contact_name), '') IS NOT NULL
      AND nullif(btrim(p.emergency_contact_phone), '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Add an emergency contact before taking a shift' USING ERRCODE = '23514';
  END IF;

  IF p_consent IS NOT NULL THEN
    PERFORM public.record_volunteer_waiver(volunteer, assessment_date, p_consent, shift_event);
  END IF;

  IF assignment.id IS NULL THEN
    INSERT INTO public.signups (role_id, volunteer_id, status, phone)
    VALUES (p_role_id, volunteer, 'confirmed', nullif(btrim(p_phone), ''))
    RETURNING * INTO assignment;
  ELSE
    UPDATE public.signups
    SET status = 'confirmed', phone = nullif(btrim(p_phone), ''), signed_up_at = now()
    WHERE id = assignment.id
    RETURNING * INTO assignment;
  END IF;

  RETURN jsonb_build_object('signup', to_jsonb(assignment), 'created', true);
END;
$$;
