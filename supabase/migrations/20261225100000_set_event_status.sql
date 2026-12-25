-- Events for other clubs: an event's owners (and administrators) publish their event, or take it
-- back to draft. Publishing needs a saved waiver, because volunteers sign it before a shift.
-- Berkeley Omnium always stays live and is not changed here.

CREATE FUNCTION public.set_event_status(p_event_id uuid, p_status text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_status text;
BEGIN
  IF NOT public.can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can publish it' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Berkeley Omnium is always live' USING ERRCODE = '22023';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('draft', 'live') THEN
    RAISE EXCEPTION 'Status must be draft or live' USING ERRCODE = '22023';
  END IF;

  -- The row lock makes a status change wait for a confirmation in progress, and the reverse.
  SELECT status INTO current_status FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  IF current_status = p_status THEN
    RETURN p_status;
  END IF;
  IF p_status = 'live' AND NOT EXISTS (
    SELECT 1 FROM public.waiver_settings WHERE event_id = p_event_id AND btrim(coalesce(waiver_text, '')) <> ''
  ) THEN
    RAISE EXCEPTION 'Save the volunteer waiver before publishing' USING ERRCODE = '22023', HINT = 'needs_waiver';
  END IF;

  UPDATE public.events SET status = p_status, updated_at = now() WHERE id = p_event_id;
  RETURN p_status;
END;
$$;

REVOKE ALL ON FUNCTION public.set_event_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_event_status(uuid, text) TO authenticated, service_role;
