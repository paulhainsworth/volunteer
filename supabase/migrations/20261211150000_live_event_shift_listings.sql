-- A signed-in volunteer is offered shifts of live events only. Anonymous visitors already
-- have that limit. Owners, administrators, a shift's leader, and a team's leader still
-- see a draft so they can set it up, and a volunteer still sees a shift they have confirmed.
-- A cancelled signup does not keep the shift visible.
-- These helpers read signups as the owner so the policies do not recurse through
-- the signup policies, which themselves read shifts.

CREATE FUNCTION public.current_volunteer_holds_shift(p_role uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.signups
    WHERE role_id = p_role AND volunteer_id = auth.uid() AND status = 'confirmed'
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

-- Locks the shift's event so this confirmation and a status change cannot pass each other.
-- A status change waits until the confirmation commits, and the confirmation waits if a
-- status change is already in progress. Volunteers cannot call this themselves. The
-- signup trigger below is the only caller, so a draft event is not locked or revealed
-- by a direct call.
CREATE FUNCTION public.shift_event_is_live(p_role uuid)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  event_status text;
BEGIN
  SELECT event.status INTO event_status
  FROM public.volunteer_roles AS shift
  JOIN public.events AS event ON event.id = shift.event_id
  WHERE shift.id = p_role
  FOR SHARE OF event;
  RETURN event_status = 'live';
END;
$$;

REVOKE ALL ON FUNCTION public.current_volunteer_holds_shift(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.current_volunteer_already_confirmed(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.shift_event_is_live(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.current_volunteer_holds_shift(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_volunteer_already_confirmed(uuid, uuid) TO authenticated;

-- Runs as the function owner, before the live-event policies below. A cancellation, a
-- phone edit of a seat already confirmed on this shift, and an owner or administrator
-- assignment do not lock the event. A new confirmation does.
CREATE FUNCTION public.lock_new_signup_event()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM 'confirmed' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND public.current_volunteer_already_confirmed(NEW.id, NEW.role_id) THEN
    RETURN NEW;
  END IF;
  IF public.can_manage_event((SELECT shift.event_id FROM public.volunteer_roles AS shift WHERE shift.id = NEW.role_id)) THEN
    RETURN NEW;
  END IF;
  PERFORM public.shift_event_is_live(NEW.role_id);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.lock_new_signup_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER lock_new_signup_event
  BEFORE INSERT OR UPDATE ON public.signups
  FOR EACH ROW EXECUTE FUNCTION public.lock_new_signup_event();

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
-- CASE stops at the first match, so a cancellation or an edit of an already confirmed
-- seat does not ask whether the event is live. The lock for a new confirmation is the
-- trigger above, not a function volunteers can call.
-- Confirming through confirm_volunteer_signup is unchanged: that function already
-- refuses an event that is not live, including a repeat of a seat already held.
CREATE POLICY "New signups are for live events"
  ON public.signups AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    CASE
      WHEN status IS DISTINCT FROM 'confirmed' THEN true
      WHEN public.can_manage_event((SELECT shift.event_id FROM public.volunteer_roles AS shift WHERE shift.id = role_id)) THEN true
      ELSE EXISTS (
        SELECT 1 FROM public.events
        WHERE events.id = (SELECT shift.event_id FROM public.volunteer_roles AS shift WHERE shift.id = role_id)
          AND events.status = 'live'
      )
    END
  );

CREATE POLICY "Newly confirmed signups are for live events"
  ON public.signups AS RESTRICTIVE FOR UPDATE TO authenticated
  WITH CHECK (
    CASE
      WHEN status IS DISTINCT FROM 'confirmed' THEN true
      WHEN public.current_volunteer_already_confirmed(id, role_id) THEN true
      WHEN public.can_manage_event((SELECT shift.event_id FROM public.volunteer_roles AS shift WHERE shift.id = role_id)) THEN true
      ELSE EXISTS (
        SELECT 1 FROM public.events
        WHERE events.id = (SELECT shift.event_id FROM public.volunteer_roles AS shift WHERE shift.id = role_id)
          AND events.status = 'live'
      )
    END
  );
