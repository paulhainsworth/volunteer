-- Lets an administrator delete a draft event nobody has signed up for, such as a practice event.
-- Refuses Berkeley Omnium, a live event, any event with a signup (cancelled ones too) or a signed
-- waiver, and one that still has a web address, which manage-event-domain must disconnect first.
CREATE FUNCTION public.delete_draft_event(p_event_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_status text;
  current_domain text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Only administrators can delete an event' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = 'b0000000-0000-4000-8000-000000000001'::uuid THEN
    RAISE EXCEPTION 'Berkeley Omnium cannot be deleted' USING ERRCODE = '22023';
  END IF;

  SELECT status, domain INTO current_status, current_domain FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  IF current_status <> 'draft' THEN
    RAISE EXCEPTION 'Close signups before deleting the event' USING ERRCODE = '22023', HINT = 'not_draft';
  END IF;
  IF current_domain IS NOT NULL THEN
    RAISE EXCEPTION 'Disconnect the web address before deleting the event' USING ERRCODE = '22023', HINT = 'has_domain';
  END IF;

  -- Locking the shifts makes a signup in progress finish first, so the check below sees it.
  PERFORM 1 FROM public.volunteer_roles WHERE event_id = p_event_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.signups s JOIN public.volunteer_roles r ON r.id = s.role_id WHERE r.event_id = p_event_id)
    OR EXISTS (SELECT 1 FROM public.waivers WHERE event_id = p_event_id) THEN
    RAISE EXCEPTION 'Volunteers have signed up for this event' USING ERRCODE = '22023', HINT = 'has_volunteers';
  END IF;

  DELETE FROM public.volunteer_roles WHERE event_id = p_event_id;
  DELETE FROM public.volunteer_leader_domains WHERE event_id = p_event_id;
  -- Owners, the waiver text and the reply address go with the event.
  DELETE FROM public.events WHERE id = p_event_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_draft_event(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_draft_event(uuid) TO authenticated, service_role;
