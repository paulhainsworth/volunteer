-- How many people from the caller's own team or club have a confirmed shift this season.
-- Returns only a team name and a count for the signed-in caller's own affiliation, so no
-- other volunteer's identity or team is exposed. No row when the caller has no affiliation.
CREATE FUNCTION public.get_my_team_volunteer_count()
RETURNS TABLE (team_name text, volunteer_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT affiliation.name,
    (SELECT count(DISTINCT s.volunteer_id)
     FROM public.signups s
     JOIN public.profiles teammate ON teammate.id = s.volunteer_id
     JOIN public.volunteer_roles r ON r.id = s.role_id
     LEFT JOIN public.volunteer_season season ON season.id = 1
     WHERE s.status = 'confirmed'
       AND teammate.team_club_affiliation_id = me.team_club_affiliation_id
       AND (season.active_year IS NULL
         OR coalesce(r.event_date, r.completion_month) IS NULL
         OR coalesce(r.event_date, r.completion_month) >= make_date(season.active_year, 1, 1)))
  FROM public.profiles me
  JOIN public.team_club_affiliations affiliation ON affiliation.id = me.team_club_affiliation_id
  WHERE me.id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.get_my_team_volunteer_count() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_team_volunteer_count() TO authenticated;
