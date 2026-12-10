-- Events for other clubs, step 3a: Berkeley Omnium's season copy and team count only look at
-- Berkeley Omnium shifts, so another event's shifts can't block a copy, receive one, or inflate
-- the count. Each function is the production definition with the noted change.

-- Season copy (Berkeley Omnium's rollover screen): copies always go to Berkeley Omnium, set on
-- the server like the other managed fields, and only Berkeley Omnium shifts count as existing.
CREATE OR REPLACE FUNCTION public.copy_volunteer_shifts(p_shifts jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  copied integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Only administrators can copy volunteer shifts' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_shifts) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Shifts must be a JSON array' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('public.copy_volunteer_shifts', 0));

  -- Rows are built from the table's own type so hosted-only columns copy without being named here.
  -- Database-managed fields are always set by the server, never taken from the request.
  INSERT INTO public.volunteer_roles
  SELECT (jsonb_populate_record(
    NULL::public.volunteer_roles,
    '{"featured": false, "critical": false, "critical_positions_required": 0}'::jsonb
      || incoming.shift
      || jsonb_build_object('id', gen_random_uuid(), 'event_id', 'b0000000-0000-4000-8000-000000000001'::uuid, 'created_by', auth.uid(), 'created_at', now(), 'updated_at', now())
  )).*
  FROM (
    SELECT DISTINCT ON (lower(btrim(value->>'name')), value->>'event_date', value->>'completion_month', value->>'start_time')
      value AS shift
    FROM jsonb_array_elements(p_shifts)
  ) AS incoming
  WHERE NOT EXISTS (
    SELECT 1 FROM public.volunteer_roles existing
    WHERE existing.event_id = 'b0000000-0000-4000-8000-000000000001'::uuid
      AND lower(btrim(existing.name)) = lower(btrim(incoming.shift->>'name'))
      AND existing.event_date IS NOT DISTINCT FROM (incoming.shift->>'event_date')::date
      AND existing.completion_month IS NOT DISTINCT FROM (incoming.shift->>'completion_month')::date
      AND existing.start_time IS NOT DISTINCT FROM (incoming.shift->>'start_time')::time
  );

  GET DIAGNOSTICS copied = ROW_COUNT;
  RETURN copied;
END;
$function$;

-- Team volunteer count on the home page: Berkeley Omnium signups only.
CREATE OR REPLACE FUNCTION public.get_my_team_volunteer_count()
 RETURNS TABLE(team_name text, volunteer_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT affiliation.name,
    (SELECT count(DISTINCT s.volunteer_id)
     FROM public.signups s
     JOIN public.profiles teammate ON teammate.id = s.volunteer_id
     JOIN public.volunteer_roles r ON r.id = s.role_id
     LEFT JOIN public.volunteer_season season ON season.id = 1
     WHERE s.status = 'confirmed'
       AND r.event_id = 'b0000000-0000-4000-8000-000000000001'::uuid
       AND teammate.team_club_affiliation_id = me.team_club_affiliation_id
       AND (season.active_year IS NULL
         OR coalesce(r.event_date, r.completion_month) IS NULL
         OR coalesce(r.event_date, r.completion_month) >= make_date(season.active_year, 1, 1)))
  FROM public.profiles me
  JOIN public.team_club_affiliations affiliation ON affiliation.id = me.team_club_affiliation_id
  WHERE me.id = auth.uid();
$function$;
