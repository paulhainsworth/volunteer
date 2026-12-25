INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-000000000001', 'volunteer@example.invalid');
GRANT UPDATE ON profiles TO authenticated;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
UPDATE profiles SET first_name = 'Updated' WHERE id = auth.uid();
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM profiles WHERE id = auth.uid() AND first_name = 'Updated') THEN
    RAISE EXCEPTION 'Own-profile edit did not persist';
  END IF;
END
$$;
ROLLBACK;


-- Verify normal account provisioning and role-management permissions.
INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-4000-8000-000000000004', 'admin-fixture@example.invalid');
UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-4000-8000-000000000004';
BEGIN;
SET LOCAL ROLE anon;
DO $$
BEGIN
  IF EXISTS (SELECT id FROM profiles) THEN
    RAISE EXCEPTION 'Anonymous profile reads must return no rows';
  END IF;
END
$$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.set_volunteer_profile_role(auth.uid(), 'volunteer_leader');
    RAISE EXCEPTION 'The role operation must require an administrator';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END
$$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);
SELECT public.set_volunteer_profile_role('00000000-0000-4000-8000-000000000001', 'volunteer_leader');
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM profiles WHERE
    id = '00000000-0000-4000-8000-000000000001' AND role = 'volunteer_leader') THEN
    RAISE EXCEPTION 'Authorized role assignment did not persist';
  END IF;
END
$$;
ROLLBACK;

BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000000005', 'leader-profile@example.invalid'),
  ('00000000-0000-4000-8000-000000000006', 'other-profile@example.invalid');
UPDATE profiles SET role = 'volunteer_leader'
WHERE id = '00000000-0000-4000-8000-000000000005';
INSERT INTO volunteer_roles (id, name, positions_total, leader_id)
VALUES ('00000000-0000-4000-8000-000000000007', 'Profile visibility fixture', 2,
  '00000000-0000-4000-8000-000000000005');
INSERT INTO signups (volunteer_id, role_id) VALUES
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000007');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
DO $$
BEGIN
  IF (SELECT array_agg(id::text ORDER BY id) FROM profiles) IS DISTINCT FROM ARRAY[
    '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005'
  ] THEN
    RAISE EXCEPTION 'Volunteers should see only their own profile and their assigned leader';
  END IF;
END
$$;
ROLLBACK;

-- A leader changes the phone number on their shift's signup, but not the volunteer's profile.
BEGIN;
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000000005', 'leader-profile@example.invalid');
UPDATE profiles SET role = 'volunteer_leader' WHERE id = '00000000-0000-4000-8000-000000000005';
INSERT INTO volunteer_roles (id, name, positions_total, leader_id)
VALUES ('00000000-0000-4000-8000-000000000007', 'Profile edit fixture', 2,
  '00000000-0000-4000-8000-000000000005');
INSERT INTO signups (volunteer_id, role_id) VALUES
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000007');
GRANT SELECT, UPDATE ON signups TO authenticated;
GRANT SELECT ON volunteer_roles, volunteer_leader_domains TO authenticated;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000005', true);
DO $$
DECLARE changed integer;
BEGIN
  UPDATE profiles SET first_name = 'Leader edit' WHERE id = '00000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 0 THEN RAISE EXCEPTION 'A leader must not change a volunteer profile'; END IF;
  UPDATE signups SET phone = '555-0199' WHERE role_id = '00000000-0000-4000-8000-000000000007';
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed <> 1 THEN RAISE EXCEPTION 'A leader should change the phone on their shift signup'; END IF;
END
$$;
ROLLBACK;

-- create-leader writes updated_at, and every profile change keeps it current.
BEGIN;
UPDATE profiles SET updated_at = '2020-01-01' WHERE id = '00000000-0000-4000-8000-000000000001';
DO $$
BEGIN
  IF (SELECT updated_at FROM profiles WHERE id = '00000000-0000-4000-8000-000000000001') IS DISTINCT FROM now() THEN
    RAISE EXCEPTION 'A profile change should set updated_at';
  END IF;
END
$$;
ROLLBACK;
