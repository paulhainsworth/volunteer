ALTER TABLE public.volunteer_roles
  ADD COLUMN public_title text CHECK (length(public_title) <= 120),
  ADD COLUMN requirements text CHECK (length(requirements) <= 500),
  ADD COLUMN first_time_friendly boolean DEFAULT false,
  ADD COLUMN reviewed_shift_id uuid;

-- Template and repeat-event functions copy whole rows. Never copy an endorsement.
CREATE FUNCTION public.bind_shift_review() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.reviewed_shift_id IS NOT NULL THEN
    NEW.first_time_friendly := false;
  END IF;
  NEW.first_time_friendly := coalesce(NEW.first_time_friendly, false);
  NEW.reviewed_shift_id := CASE WHEN NEW.first_time_friendly THEN NEW.id END;
  RETURN NEW;
END;
$$;
CREATE TRIGGER bind_shift_review BEFORE INSERT OR UPDATE ON public.volunteer_roles
FOR EACH ROW EXECUTE FUNCTION public.bind_shift_review();

-- Receipt IDs deduplicate retries. No form fields or visitor identifiers.
CREATE TABLE public.setup_receipts (
  request_id uuid PRIMARY KEY,
  accepted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.setup_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.setup_receipts FROM PUBLIC, anon, authenticated;
GRANT INSERT, SELECT ON public.setup_receipts TO service_role;

CREATE FUNCTION public.volunteer_outcomes(p_from date, p_until date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  omnium constant uuid := 'b0000000-0000-4000-8000-000000000001';
BEGIN
  IF NOT EXISTS (SELECT FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_until IS NULL OR p_until < p_from OR p_until - p_from > 365 THEN
    RAISE EXCEPTION 'Choose up to 366 days' USING ERRCODE = '22023';
  END IF;
  RETURN (
    WITH shifts AS (
      SELECT id, positions_total, critical_positions_required FROM public.volunteer_roles
      WHERE event_id = omnium AND event_date BETWEEN p_from AND p_until
    ), assignments AS (
      SELECT role_id, volunteer_id, status FROM public.signups JOIN shifts ON shifts.id = role_id
    ), coverage AS (
      SELECT shifts.*, (SELECT count(*) FROM assignments WHERE role_id = shifts.id AND status = 'confirmed') AS filled
      FROM shifts
    ), people AS (
      SELECT DISTINCT volunteer_id FROM assignments WHERE status = 'confirmed'
    )
    SELECT jsonb_build_object(
      'spots', coalesce(sum(positions_total), 0),
      'confirmed', coalesce(sum(filled), 0),
      'critical', coalesce(sum(greatest(critical_positions_required - filled, 0)), 0),
      'required', coalesce(sum(critical_positions_required), 0),
      'cancelled', (SELECT count(*) FROM assignments WHERE status = 'cancelled'),
      'people', (SELECT count(*) FROM people),
      'returning', (SELECT count(*) FROM people p WHERE EXISTS (
        SELECT FROM public.signups s JOIN public.volunteer_roles r ON r.id = s.role_id
        WHERE s.volunteer_id = p.volunteer_id AND s.status = 'confirmed' AND r.event_id = omnium
          AND r.event_date < date_trunc('year', p_from::timestamp)::date)),
      'inquiries', (SELECT count(*) FROM public.setup_receipts WHERE (accepted_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN p_from AND p_until),
      'live', (SELECT count(*) FROM public.events WHERE id <> omnium AND status = 'live'),
      'clubs', (SELECT count(*) FROM public.events WHERE id <> omnium)
    ) FROM coverage
  );
END;
$$;
REVOKE ALL ON FUNCTION public.volunteer_outcomes(date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.volunteer_outcomes(date,date) TO authenticated;
