-- Owner email: a send that reached no one no longer counts toward an event's 10 messages in
-- 24 hours. send-event-email sets failed_at when an attempt fails before any batch was accepted,
-- and clears it when a failing attempt had already reached someone. A delivered send always
-- counts, and retrying a send that reached no one is checked against the limit again. Grants on claim_event_mail are unchanged (CREATE OR REPLACE keeps them).

ALTER TABLE public.event_mail_sends ADD COLUMN failed_at timestamptz;

CREATE OR REPLACE FUNCTION public.claim_event_mail(p_sender uuid, p_event uuid, p_role uuid, p_draft uuid, p_subject text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  existing public.event_mail_sends%ROWTYPE;
  people uuid[];
  send_id uuid;
BEGIN
  IF p_sender IS NULL OR p_event IS NULL OR p_draft IS NULL THEN
    RAISE EXCEPTION 'Sender, event and draft are required' USING ERRCODE = '22023';
  END IF;
  IF NOT (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = p_sender AND role = 'admin')
    OR EXISTS (SELECT 1 FROM public.event_owners WHERE event_id = p_event AND profile_id = p_sender)
  ) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can email its volunteers' USING ERRCODE = '42501';
  END IF;
  IF p_event = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Email Berkeley Omnium volunteers from Communications' USING ERRCODE = '22023';
  END IF;
  IF p_role IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.volunteer_roles WHERE id = p_role AND event_id = p_event
  ) THEN
    RAISE EXCEPTION 'That shift is not part of this event' USING ERRCODE = '22023';
  END IF;

  -- One sender at a time per event, so two sends can't both pass the daily limit.
  PERFORM pg_advisory_xact_lock(hashtextextended('event-mail:' || p_event::text, 0));

  SELECT * INTO existing FROM public.event_mail_sends WHERE event_id = p_event AND draft_id = p_draft;
  -- A retry of a send that reached no one counts again, so it can't pass a limit reached since.
  IF FOUND AND existing.failed_at IS NOT NULL AND existing.delivered_at IS NULL AND (
    SELECT count(*) FROM public.event_mail_sends
    WHERE event_id = p_event AND created_at > now() - interval '24 hours' AND id <> existing.id
      AND (failed_at IS NULL OR delivered_at IS NOT NULL)
  ) >= 10 THEN
    RAISE EXCEPTION 'This event has sent 10 messages in the last 24 hours' USING ERRCODE = 'P0001', HINT = 'daily_limit';
  END IF;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'id', existing.id,
      'repeat', true,
      'delivered', existing.delivered_at IS NOT NULL,
      'recipients', coalesce((
        SELECT jsonb_agg(DISTINCT lower(btrim(p.email)))
        FROM public.profiles p
        WHERE p.id = ANY (existing.recipient_ids) AND coalesce(btrim(p.email), '') <> ''
      ), '[]'::jsonb)
    );
  END IF;

  -- A send that reached no one (failed_at set, never delivered) doesn't count. A send still going
  -- out counts, so two sends at once can't both pass the limit.
  IF (SELECT count(*) FROM public.event_mail_sends
      WHERE event_id = p_event AND created_at > now() - interval '24 hours'
        AND (failed_at IS NULL OR delivered_at IS NOT NULL)) >= 10 THEN
    RAISE EXCEPTION 'This event has sent 10 messages in the last 24 hours' USING ERRCODE = 'P0001', HINT = 'daily_limit';
  END IF;

  SELECT array_agg(DISTINCT s.volunteer_id) INTO people
  FROM public.signups s
  JOIN public.volunteer_roles r ON r.id = s.role_id
  JOIN public.profiles p ON p.id = s.volunteer_id
  WHERE r.event_id = p_event
    AND s.status = 'confirmed'
    AND (p_role IS NULL OR r.id = p_role)
    AND coalesce(btrim(p.email), '') <> '';
  IF people IS NULL THEN
    RAISE EXCEPTION 'No confirmed volunteers to email' USING ERRCODE = '22023', HINT = 'no_recipients';
  END IF;

  INSERT INTO public.event_mail_sends (event_id, sender_id, role_id, draft_id, subject, recipient_ids, recipient_count)
  VALUES (p_event, p_sender, p_role, p_draft, btrim(p_subject), people, cardinality(people))
  RETURNING id INTO send_id;

  RETURN jsonb_build_object(
    'id', send_id,
    'repeat', false,
    'recipients', (SELECT jsonb_agg(DISTINCT lower(btrim(p.email))) FROM public.profiles p WHERE p.id = ANY (people))
  );
END;
$$;
