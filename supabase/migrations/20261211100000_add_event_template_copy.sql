-- Events for other clubs, step 3b: a new event starts from a copy of Berkeley Omnium's teams and
-- current-season shifts. The copy only reads Berkeley Omnium and only inserts rows for the new
-- event. Draft events stay off the public site until they go live.

-- Team names are unique within an event rather than across all events, so a copied event keeps
-- Berkeley Omnium's team names. Berkeley Omnium's own names stay unique.
ALTER TABLE public.volunteer_leader_domains DROP CONSTRAINT volunteer_leader_domains_name_key;
ALTER TABLE public.volunteer_leader_domains
  ADD CONSTRAINT volunteer_leader_domains_event_id_name_key UNIQUE (event_id, name);

CREATE FUNCTION public.copy_event_template(p_event_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  template_event constant uuid := 'b0000000-0000-4000-8000-000000000001';
  template_year integer;
  target_status text;
  team_ids jsonb;
  teams_copied integer;
  shifts_copied integer;
BEGIN
  IF NOT public.can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only administrators and this event''s owners can set it up' USING ERRCODE = '42501';
  END IF;
  IF p_event_id = template_event THEN
    RAISE EXCEPTION 'Berkeley Omnium is the template; choose another event' USING ERRCODE = '22023';
  END IF;

  -- Locking the event row makes a second copy of the same event wait, then see the first one's rows.
  SELECT status INTO target_status FROM public.events WHERE id = p_event_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Event not found' USING ERRCODE = 'P0002';
  END IF;
  IF target_status <> 'draft' THEN
    RAISE EXCEPTION 'Only a draft event can start from the template' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.volunteer_roles WHERE event_id = p_event_id)
    OR EXISTS (SELECT 1 FROM public.volunteer_leader_domains WHERE event_id = p_event_id) THEN
    RAISE EXCEPTION 'This event already has shifts or teams' USING ERRCODE = '22023';
  END IF;

  SELECT active_year INTO template_year FROM public.volunteer_season WHERE event_id = template_event;

  -- Each Berkeley Omnium team gets a new id, so copied shifts point at the copied team.
  SELECT coalesce(jsonb_object_agg(id, gen_random_uuid()), '{}'::jsonb) INTO team_ids
  FROM public.volunteer_leader_domains WHERE event_id = template_event;

  -- Rows are built from the tables' own types so hosted-only columns copy without being named here.
  -- Leaders are not copied: the new event's owners choose their own.
  INSERT INTO public.volunteer_leader_domains
  SELECT (jsonb_populate_record(
    NULL::public.volunteer_leader_domains,
    to_jsonb(team) || jsonb_build_object(
      'id', team_ids ->> team.id::text, 'event_id', p_event_id, 'leader_id', NULL,
      'created_at', now(), 'updated_at', now())
  )).*
  FROM public.volunteer_leader_domains team
  WHERE team.event_id = template_event;
  GET DIAGNOSTICS teams_copied = ROW_COUNT;

  -- Shifts from Berkeley Omnium's current season, matching what its public list shows.
  INSERT INTO public.volunteer_roles
  SELECT (jsonb_populate_record(
    NULL::public.volunteer_roles,
    to_jsonb(shift) || jsonb_build_object(
      'id', gen_random_uuid(), 'event_id', p_event_id, 'leader_id', NULL,
      'domain_id', team_ids -> shift.domain_id::text,
      'created_by', auth.uid(), 'created_at', now(), 'updated_at', now())
  )).*
  FROM public.volunteer_roles shift
  WHERE shift.event_id = template_event
    AND (template_year IS NULL
      OR coalesce(shift.event_date, shift.completion_month) IS NULL
      OR coalesce(shift.event_date, shift.completion_month) >= make_date(template_year, 1, 1));
  GET DIAGNOSTICS shifts_copied = ROW_COUNT;

  RETURN jsonb_build_object('teams', teams_copied, 'shifts', shifts_copied);
END;
$$;

REVOKE ALL ON FUNCTION public.copy_event_template(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.copy_event_template(uuid) TO authenticated, service_role;

-- Public visitors see shifts and teams of live events only, so a draft stays private while its
-- owners set it up. Berkeley Omnium is live, so its public list is unchanged.
CREATE POLICY "Public listings show live events only"
  ON public.volunteer_roles AS RESTRICTIVE FOR SELECT TO anon
  USING (EXISTS (SELECT 1 FROM public.events WHERE events.id = volunteer_roles.event_id AND events.status = 'live'));
CREATE POLICY "Public team listings show live events only"
  ON public.volunteer_leader_domains AS RESTRICTIVE FOR SELECT TO anon
  USING (EXISTS (SELECT 1 FROM public.events WHERE events.id = volunteer_leader_domains.event_id AND events.status = 'live'));
