CREATE TABLE public.shift_name_shares (
  signup_id uuid PRIMARY KEY REFERENCES public.signups(id) ON DELETE CASCADE,
  waiver_id uuid NOT NULL REFERENCES public.waivers(id) ON DELETE CASCADE,
  display_name text NOT NULL
);

ALTER TABLE public.shift_name_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shift_name_shares FROM PUBLIC, anon, authenticated;

CREATE VIEW public.shift_name_sharing_candidates AS
SELECT s.id AS signup_id, s.role_id, s.volunteer_id, latest.id AS waiver_id,
       btrim(p.first_name) || ' ' || left(btrim(p.last_name), 1) || '.' AS display_name
FROM public.signups s
JOIN public.volunteer_roles r ON r.id = s.role_id
JOIN public.profiles p ON p.id = s.volunteer_id
LEFT JOIN public.volunteer_season season ON season.id = 1
JOIN LATERAL (
  SELECT w.id, w.declared_minor, w.age_assessment_date
  FROM public.waivers w
  WHERE w.volunteer_id = s.volunteer_id
  ORDER BY w.agreed_at DESC NULLS LAST, w.id DESC
  LIMIT 1
) latest ON latest.declared_minor IS FALSE
WHERE s.status = 'confirmed'
  AND latest.age_assessment_date IS NOT NULL
  AND latest.age_assessment_date <= coalesce(r.event_date, r.completion_month + interval '1 month' - interval '1 day')
  AND nullif(btrim(p.first_name), '') IS NOT NULL
  AND nullif(btrim(p.last_name), '') IS NOT NULL
  AND strpos(p.first_name, '@') = 0
  AND coalesce(r.event_date, r.completion_month + interval '1 month' - interval '1 day')
      >= (now() AT TIME ZONE 'America/Los_Angeles')::date
  AND (season.active_year IS NULL OR coalesce(r.event_date, r.completion_month) >= make_date(season.active_year, 1, 1));

REVOKE ALL ON public.shift_name_sharing_candidates FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.get_public_shift_names(p_role_ids uuid[])
RETURNS TABLE (role_id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT candidate.role_id, share.display_name
  FROM public.shift_name_shares share
  JOIN public.shift_name_sharing_candidates candidate
    ON candidate.signup_id = share.signup_id AND candidate.waiver_id = share.waiver_id
  WHERE cardinality(p_role_ids) BETWEEN 1 AND 100
    AND candidate.role_id = ANY(p_role_ids)
  ORDER BY candidate.role_id, share.display_name;
$$;

CREATE FUNCTION public.get_my_shift_name_sharing()
RETURNS TABLE (signup_id uuid, display_name text, shared boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT candidate.signup_id, coalesce(share.display_name, candidate.display_name), share.signup_id IS NOT NULL
  FROM public.shift_name_sharing_candidates candidate
  LEFT JOIN public.shift_name_shares share
    ON share.signup_id = candidate.signup_id AND share.waiver_id = candidate.waiver_id
  WHERE candidate.volunteer_id = auth.uid();
$$;

CREATE FUNCTION public.set_my_shift_name_sharing(p_signup_id uuid, p_share boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  candidate public.shift_name_sharing_candidates%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.signups
  WHERE id = p_signup_id AND volunteer_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND OR p_share IS NULL THEN
    RAISE EXCEPTION 'This signup cannot be changed' USING ERRCODE = '42501';
  END IF;

  IF NOT p_share THEN
    DELETE FROM public.shift_name_shares WHERE signup_id = p_signup_id;
    RETURN;
  END IF;

  SELECT * INTO candidate FROM public.shift_name_sharing_candidates
  WHERE signup_id = p_signup_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This signup is not eligible for public name sharing' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.shift_name_shares (signup_id, waiver_id, display_name)
  VALUES (candidate.signup_id, candidate.waiver_id, candidate.display_name)
  ON CONFLICT (signup_id) DO UPDATE
    SET waiver_id = excluded.waiver_id, display_name = excluded.display_name;
END;
$$;

CREATE FUNCTION public.clear_shift_name_share()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.shift_name_shares WHERE signup_id = OLD.id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER clear_shift_name_share
  AFTER UPDATE OF status, role_id, volunteer_id ON public.signups
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status
    OR OLD.role_id IS DISTINCT FROM NEW.role_id
    OR OLD.volunteer_id IS DISTINCT FROM NEW.volunteer_id)
  EXECUTE FUNCTION public.clear_shift_name_share();

REVOKE ALL ON FUNCTION public.get_public_shift_names(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_shift_name_sharing() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_my_shift_name_sharing(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.clear_shift_name_share() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_shift_names(uuid[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_shift_name_sharing() TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_my_shift_name_sharing(uuid, boolean) TO authenticated;
