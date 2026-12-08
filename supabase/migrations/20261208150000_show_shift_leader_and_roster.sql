-- Public profile reads hide the shift leader, so the board always said the leader
-- was not assigned. Staff already may read a shift roster, but the board never asked.

CREATE FUNCTION public.get_public_shift_leaders(p_role_ids uuid[])
RETURNS TABLE (role_id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT r.id,
    btrim(p.first_name) || ' ' || btrim(p.last_name)
  FROM public.volunteer_roles r
  LEFT JOIN public.volunteer_leader_domains d ON d.id = r.domain_id
  JOIN public.profiles p ON p.id = coalesce(d.leader_id, r.leader_id)
  WHERE cardinality(p_role_ids) BETWEEN 1 AND 100
    AND r.id = ANY(p_role_ids)
    AND nullif(btrim(p.first_name), '') IS NOT NULL
    AND nullif(btrim(p.last_name), '') IS NOT NULL
    AND strpos(p.first_name, '@') = 0;
$$;

CREATE FUNCTION public.get_staff_shift_roster(p_role_ids uuid[])
RETURNS TABLE (role_id uuid, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT s.role_id,
    btrim(p.first_name) || ' ' || btrim(p.last_name)
  FROM public.signups s
  JOIN public.volunteer_roles r ON r.id = s.role_id
  JOIN public.profiles p ON p.id = s.volunteer_id
  WHERE cardinality(p_role_ids) BETWEEN 1 AND 100
    AND s.role_id = ANY(p_role_ids)
    AND s.status = 'confirmed'
    AND nullif(btrim(p.first_name), '') IS NOT NULL
    AND nullif(btrim(p.last_name), '') IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.profiles viewer
        WHERE viewer.id = auth.uid() AND viewer.role = 'admin'
      )
      OR r.leader_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.volunteer_leader_domains d
        WHERE d.id = r.domain_id AND d.leader_id = auth.uid()
      )
    )
  ORDER BY s.role_id, 2;
$$;

REVOKE ALL ON FUNCTION public.get_public_shift_leaders(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_staff_shift_roster(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_shift_leaders(uuid[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_staff_shift_roster(uuid[]) TO authenticated;
