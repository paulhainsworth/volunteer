-- A signed-in volunteer is offered shifts of live events only. Anonymous visitors already
-- have that limit. Owners, administrators, a shift's leader, and a team's leader still
-- see a draft so they can set it up, and a volunteer still sees a shift they already hold.
-- These two helpers read signups as the owner so the policies do not recurse through
-- the signup policies, which themselves read shifts.

CREATE FUNCTION public.current_volunteer_holds_shift(p_role uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.signups
    WHERE role_id = p_role AND volunteer_id = auth.uid()
  );
$$;

-- The second argument is the shift on the row being saved. A phone edit keeps the same
-- shift, so it still passes after the event goes offline. Pointing the row at another
-- shift does not.
CREATE FUNCTION public.current_volunteer_already_confirmed(p_signup uuid, p_role uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.signups
    WHERE id = p_signup AND volunteer_id = auth.uid() AND status = 'confirmed' AND role_id = p_role
  );
$$;

REVOKE ALL ON FUNCTION public.current_volunteer_holds_shift(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.current_volunteer_already_confirmed(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_volunteer_holds_shift(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_volunteer_already_confirmed(uuid, uuid) TO authenticated;

CREATE POLICY "Signed-in shift listings show live events only"
  ON public.volunteer_roles AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.events
      WHERE events.id = volunteer_roles.event_id AND events.status = 'live'
    )
    OR public.can_manage_event(volunteer_roles.event_id)
    OR volunteer_roles.leader_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.volunteer_leader_domains AS team
      WHERE team.id = volunteer_roles.domain_id AND team.leader_id = auth.uid()
    )
    OR public.current_volunteer_holds_shift(volunteer_roles.id)
  );

-- A volunteer cannot take a new confirmed seat on an event that is not live.
-- Owners and administrators still assign people while the event is a draft.
-- Confirming through confirm_volunteer_signup is unchanged: that function already
-- refuses an event that is not live, including a repeat of a seat already held.
CREATE POLICY "New signups are for live events"
  ON public.signups AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    status IS DISTINCT FROM 'confirmed'
    OR EXISTS (
      SELECT 1 FROM public.volunteer_roles AS shift
      JOIN public.events AS event ON event.id = shift.event_id
      WHERE shift.id = role_id AND event.status = 'live'
    )
    OR public.can_manage_event((SELECT shift.event_id FROM public.volunteer_roles AS shift WHERE shift.id = role_id))
  );

CREATE POLICY "Newly confirmed signups are for live events"
  ON public.signups AS RESTRICTIVE FOR UPDATE TO authenticated
  WITH CHECK (
    status IS DISTINCT FROM 'confirmed'
    OR public.current_volunteer_already_confirmed(id, role_id)
    OR EXISTS (
      SELECT 1 FROM public.volunteer_roles AS shift
      JOIN public.events AS event ON event.id = shift.event_id
      WHERE shift.id = role_id AND event.status = 'live'
    )
    OR public.can_manage_event((SELECT shift.event_id FROM public.volunteer_roles AS shift WHERE shift.id = role_id))
  );
