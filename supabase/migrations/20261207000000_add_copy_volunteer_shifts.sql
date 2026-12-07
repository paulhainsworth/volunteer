-- Copy a past season's shifts in one transaction. An advisory lock serializes copies, so two
-- administrators copying the same season at once cannot both insert the same shift.
-- A shift is skipped when one with the same name, date or month, and start time already exists.
-- Runs as the owner after its own administrator check, like the other admin functions.
CREATE FUNCTION public.copy_volunteer_shifts(p_shifts jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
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
      || jsonb_build_object('id', gen_random_uuid(), 'created_by', auth.uid(), 'created_at', now(), 'updated_at', now())
  )).*
  FROM (
    SELECT DISTINCT ON (lower(btrim(value->>'name')), value->>'event_date', value->>'completion_month', value->>'start_time')
      value AS shift
    FROM jsonb_array_elements(p_shifts)
  ) AS incoming
  WHERE NOT EXISTS (
    SELECT 1 FROM public.volunteer_roles existing
    WHERE lower(btrim(existing.name)) = lower(btrim(incoming.shift->>'name'))
      AND existing.event_date IS NOT DISTINCT FROM (incoming.shift->>'event_date')::date
      AND existing.completion_month IS NOT DISTINCT FROM (incoming.shift->>'completion_month')::date
      AND existing.start_time IS NOT DISTINCT FROM (incoming.shift->>'start_time')::time
  );

  GET DIAGNOSTICS copied = ROW_COUNT;
  RETURN copied;
END;
$$;

REVOKE ALL ON FUNCTION public.copy_volunteer_shifts(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.copy_volunteer_shifts(jsonb) TO authenticated;
