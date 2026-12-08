-- A cancellation notice goes to the role's leader with every admin account blind-copied.
-- send-email sends it as one message; with no leader the admins receive it directly.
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
  blind_copies text[];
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
    -- Cancellation: the role's leader, with admin accounts blind-copied by send-email.
    SELECT coalesce(d.leader_id, shift.leader_id) INTO leader_id
    FROM (SELECT 1) AS base
    LEFT JOIN public.volunteer_leader_domains d ON d.id = shift.domain_id;
    SELECT coalesce(array_agg(DISTINCT u.email), '{}') INTO recipients
    FROM auth.users u
    WHERE u.email IS NOT NULL AND u.id = leader_id;
    SELECT coalesce(array_agg(DISTINCT u.email), '{}') INTO blind_copies
    FROM auth.users u JOIN public.profiles p ON p.id = u.id
    WHERE u.email IS NOT NULL AND p.role = 'admin';
    IF recipients = '{}' AND blind_copies = '{}' THEN RETURN NULL; END IF;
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
    'blindCopies', blind_copies,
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
