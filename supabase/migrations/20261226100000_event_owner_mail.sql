-- Events for other clubs: an event's owners (and administrators) email that event's confirmed
-- volunteers. The send-event-email function calls claim_event_mail with the service role; the
-- database decides who may send and who receives it, so a browser never supplies addresses.
-- Every event shares Berkeley Omnium's sending domain, so each event may send at most
-- 10 messages in any 24 hours.

CREATE TABLE public.event_mail_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  sender_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  -- One shift of the event, or NULL for all of its confirmed volunteers.
  role_id uuid REFERENCES public.volunteer_roles (id) ON DELETE SET NULL,
  -- The browser's id for one composed message, so a retry sends to the same people once.
  draft_id uuid NOT NULL,
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 200),
  recipient_ids uuid[] NOT NULL,
  recipient_count integer NOT NULL CHECK (recipient_count >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  UNIQUE (event_id, draft_id)
);

CREATE INDEX event_mail_sends_event_created_idx ON public.event_mail_sends (event_id, created_at);

ALTER TABLE public.event_mail_sends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_mail_sends FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.event_mail_sends TO service_role;

-- Returns the send's id and its recipients' email addresses. A repeated draft returns the
-- people it was first sent to, and whether it was delivered, without counting against the
-- daily limit again.
CREATE FUNCTION public.claim_event_mail(p_sender uuid, p_event uuid, p_role uuid, p_draft uuid, p_subject text)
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

  IF (SELECT count(*) FROM public.event_mail_sends
      WHERE event_id = p_event AND created_at > now() - interval '24 hours') >= 10 THEN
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

REVOKE ALL ON FUNCTION public.claim_event_mail(uuid, uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_event_mail(uuid, uuid, uuid, uuid, text) TO service_role;
