-- A team leader chooses which roles are on their own Berkeley Omnium team. The table policy lets a
-- leader change only roles they already lead, and only if they still lead them afterwards, so it
-- refuses both taking a role that has no team and giving one up. This function allows those two
-- moves and nothing else.
--
-- Adding a role shows the leader the people signed up for it, so a leader can add only a role in
-- the current season that nobody else leads.
CREATE FUNCTION public.set_my_team_role(p_role_id uuid, p_team_id uuid, p_on_team boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  omnium constant uuid := 'b0000000-0000-4000-8000-000000000001';
BEGIN
  IF p_role_id IS NULL OR p_team_id IS NULL OR p_on_team IS NULL THEN
    RAISE EXCEPTION 'Choose a role and a team' USING ERRCODE = '22023';
  END IF;

  -- Locked so the team can't change hands before the role moves.
  PERFORM 1
  FROM public.volunteer_leader_domains AS team
  JOIN public.profiles AS viewer ON viewer.id = team.leader_id
  WHERE team.id = p_team_id
    AND team.event_id = omnium
    AND viewer.id = auth.uid()
    AND viewer.role IN ('volunteer_leader', 'admin')
  FOR SHARE OF team;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'You can change roles only on a team you lead' USING ERRCODE = '42501';
  END IF;

  IF NOT p_on_team THEN
    -- A role that already left the team needs no change.
    UPDATE public.volunteer_roles SET domain_id = NULL
    WHERE id = p_role_id AND domain_id = p_team_id;
    RETURN;
  END IF;

  UPDATE public.volunteer_roles AS shift SET domain_id = p_team_id
  WHERE shift.id = p_role_id
    AND shift.event_id = omnium
    AND (shift.domain_id IS NULL OR shift.domain_id = p_team_id)
    AND (shift.leader_id IS NULL OR shift.leader_id = auth.uid() OR shift.domain_id = p_team_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.volunteer_season AS season
      WHERE season.id = 1
        AND coalesce(shift.event_date, shift.completion_month) < make_date(season.active_year, 1, 1)
    );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This role is no longer available to add. Someone else may lead it now.' USING ERRCODE = 'P0001';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_my_team_role(uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_team_role(uuid, uuid, boolean) TO authenticated;
