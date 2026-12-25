-- Events for other clubs: per-event leaders. Leading a club event's shift or team is the
-- permission; it never gives the volunteer_leader site role, which reads every profile.
-- Berkeley Omnium's access is unchanged.
--
-- 1. A club event's shift or team leader sees the profiles of volunteers confirmed on what
--    they lead.
-- 2. That leader, and that event's owners, read the emergency contacts of volunteers
--    confirmed on the event's shifts.
-- 3. Only administrators and server code choose who leads a club event's shift or team.
--    Until now an owner could set leader_id to any profile id and then read that profile
--    (AUDIT.md SEC-09).

-- The first four branches are the existing definition (20261210120000_add_events.sql), unchanged.
CREATE OR REPLACE FUNCTION public.profile_visible_to_current_volunteer(p_profile uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    p_profile = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.profiles AS viewer
      WHERE viewer.id = auth.uid()
        AND viewer.role IN ('admin', 'volunteer_leader')
    )
    OR EXISTS (
      SELECT 1
      FROM public.signups AS signup
      JOIN public.volunteer_roles AS shift ON shift.id = signup.role_id
      LEFT JOIN public.volunteer_leader_domains AS domain ON domain.id = shift.domain_id
      WHERE signup.volunteer_id = auth.uid() AND signup.status = 'confirmed'
        AND p_profile IN (shift.leader_id, domain.leader_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.event_owners AS owner
      WHERE owner.profile_id = auth.uid()
        AND (
          EXISTS (
            SELECT 1 FROM public.signups AS signup
            JOIN public.volunteer_roles AS shift ON shift.id = signup.role_id
            WHERE shift.event_id = owner.event_id AND signup.volunteer_id = p_profile
          )
          OR EXISTS (
            SELECT 1 FROM public.volunteer_roles AS shift
            WHERE shift.event_id = owner.event_id AND shift.leader_id = p_profile
          )
          OR EXISTS (
            SELECT 1 FROM public.volunteer_leader_domains AS team
            WHERE team.event_id = owner.event_id AND team.leader_id = p_profile
          )
        )
    )
    -- New: a club event's shift or team leader sees the volunteers confirmed on what they lead.
    OR EXISTS (
      SELECT 1
      FROM public.signups AS signup
      JOIN public.volunteer_roles AS shift ON shift.id = signup.role_id
      LEFT JOIN public.volunteer_leader_domains AS team ON team.id = shift.domain_id
      WHERE signup.volunteer_id = p_profile AND signup.status = 'confirmed'
        AND shift.event_id <> 'b0000000-0000-4000-8000-000000000001'::uuid
        AND auth.uid() IN (shift.leader_id, team.leader_id)
    )
  );
$$;

-- The first two conditions are the existing definition (20261118000900), unchanged.
CREATE OR REPLACE FUNCTION public.get_volunteer_emergency_contacts(p_profile_ids uuid[])
RETURNS TABLE (
  profile_id uuid,
  emergency_contact_name text,
  emergency_contact_phone text,
  emergency_contact_relationship text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT profile.id, profile.emergency_contact_name,
    profile.emergency_contact_phone, profile.emergency_contact_relationship
  FROM public.profiles AS profile
  JOIN public.profiles AS viewer ON viewer.id = auth.uid()
  WHERE profile.id = ANY(p_profile_ids)
    AND (
      viewer.id = profile.id
      OR viewer.role IN ('admin', 'volunteer_leader')
      -- New: in a club event, the leader of a volunteer's confirmed shift (or its team) and
      -- the event's owners.
      OR EXISTS (
        SELECT 1
        FROM public.signups AS signup
        JOIN public.volunteer_roles AS shift ON shift.id = signup.role_id
        LEFT JOIN public.volunteer_leader_domains AS team ON team.id = shift.domain_id
        WHERE signup.volunteer_id = profile.id AND signup.status = 'confirmed'
          AND shift.event_id <> 'b0000000-0000-4000-8000-000000000001'::uuid
          AND (
            viewer.id IN (shift.leader_id, team.leader_id)
            OR EXISTS (
              SELECT 1 FROM public.event_owners AS owner
              WHERE owner.event_id = shift.event_id AND owner.profile_id = viewer.id
            )
          )
      )
    );
$$;

-- Who leads a club event's shift or team decides who sees its volunteers, so signed-in users
-- other than administrators can't change it. Server code can: the service role (the
-- set-event-leader function) and SECURITY DEFINER functions run as the database owner.
-- Berkeley Omnium rows keep today's rules.
CREATE FUNCTION public.guard_club_event_leader()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.leader_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.leader_id IS NOT DISTINCT FROM OLD.leader_id AND NEW.event_id = OLD.event_id THEN
    RETURN NEW;
  END IF;
  IF NEW.event_id = 'b0000000-0000-4000-8000-000000000001'::uuid
     AND (TG_OP = 'INSERT' OR OLD.event_id = NEW.event_id) THEN
    RETURN NEW;
  END IF;
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Only administrators choose who leads a club event''s shift or team'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.guard_club_event_leader() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_club_event_leader
  BEFORE INSERT OR UPDATE OF leader_id, event_id ON public.volunteer_roles
  FOR EACH ROW EXECUTE FUNCTION public.guard_club_event_leader();

CREATE TRIGGER guard_club_event_leader
  BEFORE INSERT OR UPDATE OF leader_id, event_id ON public.volunteer_leader_domains
  FOR EACH ROW EXECUTE FUNCTION public.guard_club_event_leader();
