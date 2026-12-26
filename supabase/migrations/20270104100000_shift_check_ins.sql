-- Race-day check-in: who turned up for a confirmed shift.
-- Check-ins live in their own table because volunteers may update their own signup rows, and
-- because changing a signup runs its email and hand-off triggers. Nobody reads or writes the
-- table directly; the two functions below are the only way in.

CREATE TABLE public.shift_check_ins (
  signup_id uuid PRIMARY KEY REFERENCES public.signups(id) ON DELETE CASCADE,
  checked_in_at timestamptz NOT NULL DEFAULT now(),
  checked_in_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);
ALTER TABLE public.shift_check_ins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shift_check_ins FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shift_check_ins TO service_role;
CREATE INDEX shift_check_ins_checked_in_by_idx ON public.shift_check_ins (checked_in_by);

-- Administrators, the event's owners, the shift's leader and its team's leader.
CREATE FUNCTION public.can_run_shift(p_role uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.volunteer_roles AS shift
    LEFT JOIN public.volunteer_leader_domains AS team ON team.id = shift.domain_id
    WHERE shift.id = p_role
      AND (auth.uid() IN (shift.leader_id, team.leader_id) OR public.can_manage_event(shift.event_id))
  );
$$;

-- The check-ins for one event day, on the shifts this person runs.
CREATE FUNCTION public.get_shift_check_ins(p_event uuid, p_date date)
RETURNS TABLE (signup_id uuid, checked_in_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT check_in.signup_id, check_in.checked_in_at
  FROM public.shift_check_ins AS check_in
  JOIN public.signups AS signup ON signup.id = check_in.signup_id AND signup.status = 'confirmed'
  JOIN public.volunteer_roles AS shift ON shift.id = signup.role_id
  WHERE shift.event_id = p_event AND shift.event_date = p_date AND public.can_run_shift(shift.id);
$$;

-- Marks a volunteer as here, or takes the mark back. Returns when they were first marked, or NULL.
CREATE FUNCTION public.set_shift_check_in(p_signup uuid, p_here boolean)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  shift_id uuid;
  shift_date date;
  signup_status text;
  marked_at timestamptz;
BEGIN
  SELECT shift.id, shift.event_date, signup.status INTO shift_id, shift_date, signup_status
  FROM public.signups AS signup
  JOIN public.volunteer_roles AS shift ON shift.id = signup.role_id
  WHERE signup.id = p_signup
  FOR SHARE OF signup;

  -- The same answer for an unknown signup, so ids can't be probed.
  IF shift_id IS NULL OR NOT public.can_run_shift(shift_id) THEN
    RAISE EXCEPTION 'Only the people running this shift can check volunteers in' USING ERRCODE = '42501';
  END IF;
  IF p_here IS NULL THEN
    RAISE EXCEPTION 'Say whether the volunteer is here' USING ERRCODE = '22023';
  END IF;

  IF NOT p_here THEN
    DELETE FROM public.shift_check_ins WHERE signup_id = p_signup;
    RETURN NULL;
  END IF;

  IF signup_status <> 'confirmed' THEN
    RAISE EXCEPTION 'This volunteer is no longer on the shift' USING ERRCODE = '22023', HINT = 'not_confirmed';
  END IF;
  IF shift_date IS NULL OR shift_date > (now() AT TIME ZONE 'America/Los_Angeles')::date THEN
    RAISE EXCEPTION 'Check-in opens on the day of the shift' USING ERRCODE = '22023', HINT = 'not_today';
  END IF;

  INSERT INTO public.shift_check_ins (signup_id, checked_in_by) VALUES (p_signup, auth.uid())
  ON CONFLICT (signup_id) DO NOTHING;
  SELECT check_in.checked_in_at INTO marked_at FROM public.shift_check_ins AS check_in WHERE check_in.signup_id = p_signup;
  RETURN marked_at;
END;
$$;

REVOKE ALL ON FUNCTION public.can_run_shift(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_shift_check_ins(uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_shift_check_in(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_shift_check_ins(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_shift_check_in(uuid, boolean) TO authenticated;
