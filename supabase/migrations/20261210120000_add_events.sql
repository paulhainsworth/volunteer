-- Events for other clubs, step 1a: an event table, its owners, and an event on each shift,
-- team and race meeting point. Berkeley Omnium becomes the first event and every existing
-- row joins it through the column default, so current screens, functions and policies keep
-- working unchanged. Owner access is added through new permissive policies only; nothing
-- here narrows or rewrites an existing policy, and with no owners nothing changes for anyone.

CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 63),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'live')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- The Berkeley Omnium event keeps a fixed id so code and later migrations can name it.
INSERT INTO public.events (id, slug, name, status)
VALUES ('b0000000-0000-4000-8000-000000000001', 'berkeley-omnium', 'Berkeley Omnium', 'live');

CREATE TABLE public.event_owners (
  event_id uuid NOT NULL REFERENCES public.events (id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, profile_id)
);
CREATE INDEX event_owners_profile_id_idx ON public.event_owners (profile_id);

-- Existing rows take the default in place (no table rewrite on PostgreSQL 11+).
ALTER TABLE public.volunteer_roles
  ADD COLUMN event_id uuid NOT NULL DEFAULT 'b0000000-0000-4000-8000-000000000001'
  REFERENCES public.events (id);
ALTER TABLE public.volunteer_leader_domains
  ADD COLUMN event_id uuid NOT NULL DEFAULT 'b0000000-0000-4000-8000-000000000001'
  REFERENCES public.events (id);
-- Meeting points stay keyed by race for now; the domain-routing step makes the key per event.
ALTER TABLE public.race_meeting_points
  ADD COLUMN event_id uuid NOT NULL DEFAULT 'b0000000-0000-4000-8000-000000000001'
  REFERENCES public.events (id);
-- A column default does not apply when a writer names the column with NULL, as
-- copy_volunteer_shifts does through jsonb_populate_record. Until every writer passes an
-- event, a missing event means Berkeley Omnium.
CREATE FUNCTION public.default_to_berkeley_omnium_event()
RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  NEW.event_id := coalesce(NEW.event_id, 'b0000000-0000-4000-8000-000000000001'::uuid);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.default_to_berkeley_omnium_event() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER volunteer_roles_default_event BEFORE INSERT ON public.volunteer_roles
  FOR EACH ROW EXECUTE FUNCTION public.default_to_berkeley_omnium_event();
CREATE TRIGGER volunteer_leader_domains_default_event BEFORE INSERT ON public.volunteer_leader_domains
  FOR EACH ROW EXECUTE FUNCTION public.default_to_berkeley_omnium_event();
CREATE TRIGGER race_meeting_points_default_event BEFORE INSERT ON public.race_meeting_points
  FOR EACH ROW EXECUTE FUNCTION public.default_to_berkeley_omnium_event();

CREATE INDEX volunteer_roles_event_id_idx ON public.volunteer_roles (event_id);
CREATE INDEX volunteer_leader_domains_event_id_idx ON public.volunteer_leader_domains (event_id);

-- Does the signed-in person own this event?
CREATE FUNCTION public.is_event_owner(p_event uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.event_owners
    WHERE event_id = p_event AND profile_id = auth.uid()
  );
$$;

-- May the signed-in person manage this event? Administrators manage every event.
CREATE FUNCTION public.can_manage_event(p_event uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin')
    OR public.is_event_owner(p_event)
  );
$$;

REVOKE ALL ON FUNCTION public.is_event_owner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_event(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_event_owner(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.can_manage_event(uuid) TO authenticated, service_role;

-- Events: anyone may read a live event (routing needs it); owners and admins also see drafts.
-- Only administrators create, change or delete events and owner lists.
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.events TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.events TO authenticated;

CREATE POLICY "Anyone can read live events"
  ON public.events FOR SELECT TO anon, authenticated USING (status = 'live');
CREATE POLICY "Event managers can read their events"
  ON public.events FOR SELECT TO authenticated USING (public.can_manage_event(id));
CREATE POLICY "Administrators create events"
  ON public.events FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));
CREATE POLICY "Administrators change events"
  ON public.events FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));
CREATE POLICY "Administrators delete events"
  ON public.events FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

ALTER TABLE public.event_owners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.event_owners FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.event_owners TO authenticated;

CREATE POLICY "Owners see their own ownership and administrators see all"
  ON public.event_owners FOR SELECT TO authenticated
  USING (profile_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));
CREATE POLICY "Administrators add event owners"
  ON public.event_owners FOR INSERT TO authenticated
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));
CREATE POLICY "Administrators remove event owners"
  ON public.event_owners FOR DELETE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));

-- Owners manage shifts, teams and meeting points in their own events. WITH CHECK keeps a row
-- from being created in, or moved to, an event the owner does not manage.
CREATE POLICY "Event owners add shifts to their events"
  ON public.volunteer_roles FOR INSERT TO authenticated
  WITH CHECK (public.is_event_owner(event_id));
CREATE POLICY "Event owners change shifts in their events"
  ON public.volunteer_roles FOR UPDATE TO authenticated
  USING (public.is_event_owner(event_id)) WITH CHECK (public.is_event_owner(event_id));
CREATE POLICY "Event owners delete shifts in their events"
  ON public.volunteer_roles FOR DELETE TO authenticated
  USING (public.is_event_owner(event_id));

CREATE POLICY "Event owners add teams to their events"
  ON public.volunteer_leader_domains FOR INSERT TO authenticated
  WITH CHECK (public.is_event_owner(event_id));
CREATE POLICY "Event owners change teams in their events"
  ON public.volunteer_leader_domains FOR UPDATE TO authenticated
  USING (public.is_event_owner(event_id)) WITH CHECK (public.is_event_owner(event_id));
CREATE POLICY "Event owners delete teams in their events"
  ON public.volunteer_leader_domains FOR DELETE TO authenticated
  USING (public.is_event_owner(event_id));

CREATE POLICY "Event owners edit meeting points in their events"
  ON public.race_meeting_points FOR UPDATE TO authenticated
  USING (public.is_event_owner(event_id)) WITH CHECK (public.is_event_owner(event_id));

-- Owners see and manage signups for shifts in their events.
CREATE FUNCTION public.signup_in_owned_event(p_role uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.volunteer_roles AS shift
    WHERE shift.id = p_role AND public.is_event_owner(shift.event_id)
  );
$$;
REVOKE ALL ON FUNCTION public.signup_in_owned_event(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.signup_in_owned_event(uuid) TO authenticated, service_role;

CREATE POLICY "Event owners manage signups in their events"
  ON public.signups FOR ALL TO authenticated
  USING (public.signup_in_owned_event(role_id))
  WITH CHECK (public.signup_in_owned_event(role_id));

-- Profiles: the restrictive read policy calls this function, so an owner's access is added
-- here. The first three branches are the existing definition, unchanged. The new branch lets
-- an owner see people who signed up for, or lead, a shift or team in an event they own.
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
  );
$$;
