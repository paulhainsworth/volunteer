-- Events for other clubs: replies to an event's volunteer email go to an address its owners choose,
-- or to the event's first owner when none is set. Berkeley Omnium's email is not changed. The
-- address lives in its own table so visitors, who can read a live event's row, never see it.

CREATE TABLE public.event_mail_settings (
  event_id uuid PRIMARY KEY REFERENCES public.events (id) ON DELETE CASCADE,
  reply_to_email text NOT NULL CHECK (
    length(reply_to_email) <= 254
    AND reply_to_email ~ '^[^][:space:]@<>",;:\\()[]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'
  ),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.event_mail_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_mail_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.event_mail_settings TO authenticated;
GRANT ALL ON public.event_mail_settings TO service_role;

CREATE POLICY "Event managers read their mail settings" ON public.event_mail_settings
  FOR SELECT TO authenticated USING (public.can_manage_event(event_id));

-- Saves the reply address; a blank address clears it, so replies go to the event's first owner.
CREATE FUNCTION public.save_event_reply_to(p_event_id uuid, p_email text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  new_email text := btrim(coalesce(p_email, ''));
BEGIN
  IF NOT public.can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can change where replies go' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Berkeley Omnium''s reply address is not changed here' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;

  IF new_email = '' THEN
    DELETE FROM public.event_mail_settings WHERE event_id = p_event_id;
    RETURN NULL;
  END IF;

  INSERT INTO public.event_mail_settings (event_id, reply_to_email, updated_at)
  VALUES (p_event_id, new_email, now())
  ON CONFLICT (event_id) DO UPDATE SET reply_to_email = EXCLUDED.reply_to_email, updated_at = now();
  RETURN new_email;
EXCEPTION
  WHEN check_violation THEN
    RAISE EXCEPTION 'Enter one email address, such as volunteers@yourclub.org' USING ERRCODE = '22023';
END;
$$;

REVOKE ALL ON FUNCTION public.save_event_reply_to(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_event_reply_to(uuid, text) TO authenticated, service_role;

-- The address mail functions put in Reply-To: the saved one, else the earliest owner's email.
-- Berkeley Omnium has none, so its email keeps having no Reply-To.
CREATE FUNCTION public.event_reply_to(p_event_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE WHEN p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN NULL ELSE coalesce(
    (SELECT reply_to_email FROM public.event_mail_settings WHERE event_id = p_event_id),
    (SELECT p.email FROM public.event_owners o JOIN public.profiles p ON p.id = o.profile_id
      WHERE o.event_id = p_event_id AND p.email IS NOT NULL
      ORDER BY o.created_at, p.email LIMIT 1)
  ) END;
$$;

REVOKE ALL ON FUNCTION public.event_reply_to(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.event_reply_to(uuid) TO service_role;
