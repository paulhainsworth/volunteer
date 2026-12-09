CREATE FUNCTION public.get_my_teammate_shifts()
RETURNS TABLE (team_name text, shifts jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT affiliation.name, coalesce((
    SELECT jsonb_agg(to_jsonb(shared) ORDER BY
      coalesce(shared.event_date, shared.completion_month), shared.start_time, shared.name, shared.id)
    FROM (
      SELECT r.id, r.name, r.event_date, r.completion_month, r.start_time, r.end_time,
        array_agg(share.display_name ORDER BY share.display_name) AS names
      FROM public.profiles teammate
      JOIN public.shift_name_sharing_candidates candidate ON candidate.volunteer_id = teammate.id
      JOIN public.shift_name_shares share
        ON share.signup_id = candidate.signup_id AND share.waiver_id = candidate.waiver_id
      JOIN public.volunteer_roles r ON r.id = candidate.role_id
      WHERE teammate.team_club_affiliation_id = me.team_club_affiliation_id
        AND teammate.id <> me.id
      GROUP BY r.id
    ) shared
  ), '[]'::jsonb)
  FROM public.profiles me
  JOIN public.team_club_affiliations affiliation ON affiliation.id = me.team_club_affiliation_id
  WHERE me.id = auth.uid()
    AND affiliation.name <> 'N/A';
$$;

REVOKE ALL ON FUNCTION public.get_my_teammate_shifts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_teammate_shifts() TO authenticated;
