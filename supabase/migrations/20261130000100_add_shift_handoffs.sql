-- Shift hand-offs: a volunteer offers their confirmed signup to a named email address.
-- Accepting moves the seat in one transaction, so it never opens up to anyone else.
CREATE TABLE public.shift_handoffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  signup_id uuid NOT NULL REFERENCES public.signups(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.volunteer_roles(id) ON DELETE CASCADE,
  from_volunteer uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_email text NOT NULL CHECK (recipient_email = lower(btrim(recipient_email))),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- A pending hand-off past this time is treated as expired.
  expires_at timestamptz NOT NULL,
  accepted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  new_signup_id uuid REFERENCES public.signups(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX shift_handoffs_one_pending_per_signup ON public.shift_handoffs (signup_id) WHERE status = 'pending';
CREATE INDEX ON public.shift_handoffs (from_volunteer, created_at);
ALTER TABLE public.shift_handoffs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shift_handoffs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shift_handoffs TO authenticated;
-- Volunteers see the hand-offs they offered; recipients use get_shift_handoff.
CREATE POLICY "Volunteers read their own hand-offs" ON public.shift_handoffs
  FOR SELECT TO authenticated USING (from_volunteer = auth.uid());

CREATE FUNCTION public.create_shift_handoff(p_signup_id uuid, p_recipient_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  volunteer uuid := auth.uid();
  recipient text := lower(btrim(coalesce(p_recipient_email, '')));
  assignment public.signups%ROWTYPE;
  shift public.volunteer_roles%ROWTYPE;
  pacific_today date := (now() AT TIME ZONE 'America/Los_Angeles')::date;
  handoff_id uuid;
BEGIN
  IF volunteer IS NULL THEN
    RAISE EXCEPTION 'Sign in before handing off a shift' USING ERRCODE = '42501';
  END IF;
  IF recipient !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Enter a valid email address';
  END IF;
  -- Serialize this volunteer's offers so the daily limit holds, and lock any pending
  -- offer before the signup, the same order accept_shift_handoff uses.
  PERFORM pg_advisory_xact_lock(hashtextextended('shift_handoff:' || volunteer::text, 0));
  PERFORM 1 FROM public.shift_handoffs WHERE signup_id = p_signup_id AND status = 'pending' FOR UPDATE;
  SELECT * INTO assignment FROM public.signups
  WHERE id = p_signup_id AND volunteer_id = volunteer AND status = 'confirmed'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only your own confirmed shifts can be handed off' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO shift FROM public.volunteer_roles WHERE id = assignment.role_id;
  IF shift.event_date < pacific_today THEN
    RAISE EXCEPTION 'This shift has already happened';
  END IF;
  IF recipient = (SELECT lower(email) FROM auth.users WHERE id = volunteer) THEN
    RAISE EXCEPTION 'Enter someone else''s email address';
  END IF;
  -- Limit invitations so the feature cannot be used to send bulk mail, from one account
  -- or to one address.
  IF (SELECT count(*) FROM public.shift_handoffs
      WHERE from_volunteer = volunteer AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Too many hand-off requests today. Try again tomorrow.';
  END IF;
  IF (SELECT count(DISTINCT from_volunteer) FROM public.shift_handoffs
      WHERE recipient_email = recipient AND from_volunteer <> volunteer
        AND created_at > now() - interval '1 day') >= 3 THEN
    RAISE EXCEPTION 'That address has received several hand-off requests today. Try again tomorrow.';
  END IF;

  UPDATE public.shift_handoffs SET status = 'cancelled'
  WHERE signup_id = assignment.id AND status = 'pending';
  INSERT INTO public.shift_handoffs (signup_id, role_id, from_volunteer, recipient_email, expires_at)
  VALUES (assignment.id, assignment.role_id, volunteer, recipient,
    -- Seven days, or the end of the shift's Pacific day if that comes first.
    least(now() + interval '7 days',
      coalesce(((shift.event_date + 1)::timestamp AT TIME ZONE 'America/Los_Angeles'), 'infinity')))
  RETURNING id INTO handoff_id;
  RETURN handoff_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_shift_handoff(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_shift_handoff(uuid, text) TO authenticated;

CREATE FUNCTION public.cancel_shift_handoff(p_handoff_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.shift_handoffs SET status = 'cancelled'
  WHERE id = p_handoff_id AND from_volunteer = auth.uid() AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This hand-off is no longer pending';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.cancel_shift_handoff(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_shift_handoff(uuid) TO authenticated;

-- Shift details for the invited account. Returns NULL for any other account.
CREATE FUNCTION public.get_shift_handoff(p_handoff_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', h.id,
    'status', CASE WHEN h.status = 'pending' AND h.expires_at <= now() THEN 'expired' ELSE h.status END,
    'acceptedByYou', h.accepted_by IS NOT DISTINCT FROM auth.uid() AND h.status = 'accepted',
    'expiresAt', h.expires_at,
    'fromFirstName', giver.first_name,
    'roleId', r.id, 'roleName', r.name, 'eventDate', r.event_date, 'completionMonth', r.completion_month,
    'startTime', r.start_time, 'endTime', r.end_time, 'location', r.location
  )
  FROM public.shift_handoffs h
  JOIN public.volunteer_roles r ON r.id = h.role_id
  JOIN public.profiles giver ON giver.id = h.from_volunteer
  WHERE h.id = p_handoff_id
    AND h.recipient_email = (SELECT lower(email) FROM auth.users WHERE id = auth.uid());
$$;
REVOKE ALL ON FUNCTION public.get_shift_handoff(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_shift_handoff(uuid) TO authenticated;

CREATE FUNCTION public.accept_shift_handoff(p_handoff_id uuid)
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
  IF NOT public.has_applicable_waiver(volunteer, coalesce(shift.event_date, CURRENT_DATE)) THEN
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
REVOKE ALL ON FUNCTION public.accept_shift_handoff(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.accept_shift_handoff(uuid) TO authenticated;

-- Cancelling a signup withdraws its pending offers, so signing up again later cannot
-- revive an old link.
CREATE FUNCTION public.withdraw_handoffs_for_cancelled_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.shift_handoffs SET status = 'cancelled'
  WHERE signup_id = NEW.id AND status = 'pending';
  RETURN NULL;
END;
$$;
CREATE TRIGGER withdraw_handoffs_for_cancelled_signup
  AFTER UPDATE OF status ON public.signups
  FOR EACH ROW WHEN (OLD.status = 'confirmed' AND NEW.status = 'cancelled')
  EXECUTE FUNCTION public.withdraw_handoffs_for_cancelled_signup();

-- Hand-off mail goes through the same once-only claim as other volunteer notices.
CREATE OR REPLACE FUNCTION public.claim_volunteer_mail(p_volunteer uuid, p_kind text, p_reference uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  volunteer public.profiles%ROWTYPE;
  assignment public.signups%ROWTYPE;
  shift public.volunteer_roles%ROWTYPE;
  consent public.waivers%ROWTYPE;
  handoff public.shift_handoffs%ROWTYPE;
  giver public.profiles%ROWTYPE;
  recipient text;
  recipients text[];
  leader_id uuid;
  activity_id uuid;
  event_at timestamptz;
BEGIN
  SELECT * INTO volunteer FROM public.profiles WHERE id = p_volunteer;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF p_kind = 'guardian_waiver' THEN
    SELECT * INTO consent FROM public.waivers w
    WHERE w.volunteer_id = p_volunteer AND w.id = p_reference
      AND w.declared_minor IS TRUE AND w.parent_signed_at IS NOT NULL
    ORDER BY w.agreed_at DESC, w.id DESC LIMIT 1;
    activity_id := consent.id;
    event_at := consent.agreed_at;
  ELSIF p_kind IN ('confirmation', 'guardian_signup', 'cancellation') THEN
    SELECT * INTO assignment FROM public.signups s
    WHERE s.volunteer_id = p_volunteer
      AND ((p_kind = 'cancellation' AND s.id = p_reference AND s.status = 'cancelled')
        OR (p_kind <> 'cancellation' AND s.role_id = p_reference AND s.status = 'confirmed'));
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT * INTO shift FROM public.volunteer_roles WHERE id = assignment.role_id;
    activity_id := assignment.id;
    event_at := CASE WHEN p_kind = 'cancellation' THEN assignment.cancelled_at ELSE assignment.signed_up_at END;

    IF p_kind = 'guardian_signup' THEN
      SELECT * INTO consent FROM public.waivers w
      WHERE w.volunteer_id = p_volunteer
        AND w.agreed_at = assignment.signed_up_at
        AND w.declared_minor IS TRUE AND w.parent_signed_at IS NOT NULL
      ORDER BY w.id DESC LIMIT 1;
      IF NOT FOUND THEN RETURN NULL; END IF;
      -- Both guardian paths describe this exact consent and share one claim.
      activity_id := consent.id;
    END IF;
  ELSIF p_kind IN ('handoff_invite', 'handoff_accepted') THEN
    SELECT * INTO handoff FROM public.shift_handoffs h
    WHERE h.id = p_reference
      AND ((p_kind = 'handoff_invite' AND h.from_volunteer = p_volunteer AND h.status = 'pending')
        OR (p_kind = 'handoff_accepted' AND h.accepted_by = p_volunteer AND h.status = 'accepted'));
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT * INTO shift FROM public.volunteer_roles WHERE id = handoff.role_id;
    SELECT * INTO giver FROM public.profiles WHERE id = handoff.from_volunteer;
    activity_id := handoff.id;
    event_at := CASE WHEN p_kind = 'handoff_invite' THEN handoff.created_at ELSE handoff.accepted_at END;
  ELSE
    RETURN NULL;
  END IF;

  IF event_at IS NULL OR event_at NOT BETWEEN now() - interval '15 minutes' AND now() THEN
    RETURN NULL;
  END IF;

  IF p_kind IN ('guardian_waiver', 'guardian_signup') THEN
    recipient := consent.parent_guardian_email;
  ELSIF p_kind = 'confirmation' THEN
    SELECT email INTO recipient FROM auth.users WHERE id = p_volunteer;
  ELSIF p_kind = 'handoff_invite' THEN
    recipient := handoff.recipient_email;
  ELSIF p_kind = 'handoff_accepted' THEN
    -- The volunteer who handed off the shift and the role's leader; admins when no leader is set.
    SELECT coalesce(d.leader_id, shift.leader_id) INTO leader_id
    FROM (SELECT 1) AS base
    LEFT JOIN public.volunteer_leader_domains d ON d.id = shift.domain_id;
    SELECT array_agg(DISTINCT u.email) INTO recipients
    FROM auth.users u JOIN public.profiles p ON p.id = u.id
    WHERE u.email IS NOT NULL AND (p.id = handoff.from_volunteer OR p.id = leader_id
      OR (leader_id IS NULL AND p.role = 'admin'));
  ELSE
    SELECT coalesce(d.leader_id, shift.leader_id) INTO leader_id
    FROM (SELECT 1) AS base
    LEFT JOIN public.volunteer_leader_domains d ON d.id = shift.domain_id;
    SELECT array_agg(DISTINCT u.email) INTO recipients
    FROM auth.users u JOIN public.profiles p ON p.id = u.id
    WHERE u.email IS NOT NULL AND (p.role = 'admin' OR p.id = leader_id);
  END IF;
  IF recipient IS NOT NULL THEN recipients := ARRAY[recipient]; END IF;
  IF recipients IS NULL THEN RETURN NULL; END IF;

  -- Serialize mail claims for one volunteer, including repeated waiver signing.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_volunteer::text, 0));
  IF (SELECT count(*) FROM public.volunteer_mail_claims c
      WHERE c.volunteer_id = p_volunteer AND c.event_at >= now() - interval '15 minutes') >= 12 THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.volunteer_mail_claims VALUES (
    CASE WHEN p_kind IN ('guardian_waiver', 'guardian_signup') THEN 'guardian' ELSE p_kind END,
    activity_id, event_at, p_volunteer
  )
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'recipients', recipients,
    'volunteerName', concat_ws(' ', volunteer.first_name, volunteer.last_name),
    'firstName', volunteer.first_name,
    'guardianName', consent.parent_guardian_name,
    'roleId', shift.id, 'roleName', shift.name, 'roleDate', shift.event_date,
    'roleMonth', shift.completion_month, 'roleStart', shift.start_time, 'roleEnd', shift.end_time, 'roleLocation', shift.location,
    'handoffId', handoff.id,
    'fromName', nullif(concat_ws(' ', giver.first_name, giver.last_name), '')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.claim_volunteer_mail(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_volunteer_mail(uuid, text, uuid) TO service_role;
