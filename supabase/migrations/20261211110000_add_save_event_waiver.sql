-- Events for other clubs, step 4a: an event's owners (and administrators) write the event's own
-- waiver text. Berkeley Omnium's waiver is not changed by this function.

CREATE FUNCTION public.save_event_waiver(p_event_id uuid, p_waiver_text text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  new_text text := btrim(coalesce(p_waiver_text, ''));
  saved_version integer;
BEGIN
  IF NOT public.can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can change its waiver' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Berkeley Omnium''s waiver is not changed here' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event_id) THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  IF new_text = '' OR length(new_text) > 50000 THEN
    RAISE EXCEPTION 'Enter waiver text of up to 50,000 characters' USING ERRCODE = '22023';
  END IF;

  -- A changed text is a new version, so volunteers who signed the old one sign again.
  INSERT INTO public.waiver_settings AS existing (event_id, waiver_text, version, updated_at)
  VALUES (p_event_id, new_text, 1, now())
  ON CONFLICT (event_id) DO UPDATE
    SET waiver_text = EXCLUDED.waiver_text, version = existing.version + 1, updated_at = now()
    WHERE existing.waiver_text IS DISTINCT FROM EXCLUDED.waiver_text
  RETURNING version INTO saved_version;

  IF saved_version IS NULL THEN
    SELECT version INTO saved_version FROM public.waiver_settings WHERE event_id = p_event_id;
  END IF;
  RETURN saved_version;
END;
$$;

REVOKE ALL ON FUNCTION public.save_event_waiver(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_event_waiver(uuid, text) TO authenticated, service_role;
