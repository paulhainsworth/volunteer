-- A volunteer taking a shift for themselves must have an emergency contact on file.
-- The signup form collects it first; this stops a client that skips the form.
-- Admin-added signups use other paths and are not affected.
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
BEGIN
  IF volunteer IS NULL THEN
    RAISE EXCEPTION 'Sign in before confirming your signup' USING ERRCODE = '42501';
  END IF;

  -- Serialize retries and seat allocation with every other writer for this role.
  SELECT coalesce(event_date, CURRENT_DATE) INTO assessment_date
  FROM public.volunteer_roles WHERE id = p_role_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Volunteer role not found';
  END IF;
  SELECT * INTO assignment FROM public.signups WHERE role_id = p_role_id AND volunteer_id = volunteer;
  IF assignment.status = 'confirmed' THEN
    RETURN jsonb_build_object('signup', to_jsonb(assignment), 'created', false);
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
    PERFORM public.record_volunteer_waiver(volunteer, assessment_date, p_consent);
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

REVOKE ALL ON FUNCTION public.confirm_volunteer_signup(uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_volunteer_signup(uuid, text, jsonb) TO authenticated;
