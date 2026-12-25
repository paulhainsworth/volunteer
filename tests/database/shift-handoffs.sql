BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-0000000000b1', 'giver@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b2', 'taker@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b3', 'other@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b4', 'handoff-leader@example.invalid'),
  ('00000000-0000-4000-8000-0000000000b5', 'handoff-admin@example.invalid');
UPDATE profiles SET first_name = 'Gina', last_name = 'Giver' WHERE id = '00000000-0000-4000-8000-0000000000b1';
UPDATE profiles SET first_name = 'Tom', last_name = 'Taker' WHERE id = '00000000-0000-4000-8000-0000000000b2';
UPDATE profiles SET role = 'volunteer_leader' WHERE id = '00000000-0000-4000-8000-0000000000b4';
UPDATE profiles SET role = 'admin' WHERE id = '00000000-0000-4000-8000-0000000000b5';
INSERT INTO volunteer_roles (id, name, event_date, start_time, end_time, positions_total, leader_id) VALUES
  ('00000000-0000-4000-8000-0000000000b6', 'Full hand-off shift', CURRENT_DATE + 10, '08:00', '10:00', 1,
    '00000000-0000-4000-8000-0000000000b4'),
  ('00000000-0000-4000-8000-0000000000b7', 'Past hand-off shift', CURRENT_DATE - 3, '08:00', '10:00', 3, NULL),
  ('00000000-0000-4000-8000-0000000000b8', 'Open hand-off shift', CURRENT_DATE + 10, '08:00', '10:00', 3, NULL);
INSERT INTO signups (id, volunteer_id, role_id, status) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b6', 'confirmed'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b7', 'confirmed'),
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000b8', 'confirmed');

-- The giver offers the full shift.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
DO $$
DECLARE
  first_offer uuid;
  second_offer uuid;
BEGIN
  BEGIN
    PERFORM public.create_shift_handoff('00000000-0000-4000-8000-0000000000c1', 'not-an-email');
    RAISE EXCEPTION 'An invalid email must be refused';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Enter a valid email%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_shift_handoff('00000000-0000-4000-8000-0000000000c1', 'Giver@Example.invalid');
    RAISE EXCEPTION 'Handing a shift to yourself must be refused';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Enter someone else%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.create_shift_handoff('00000000-0000-4000-8000-0000000000c2', 'taker@example.invalid');
    RAISE EXCEPTION 'A past shift must not be handed off';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'This shift has already happened%' THEN RAISE; END IF;
  END;
  first_offer := public.create_shift_handoff('00000000-0000-4000-8000-0000000000c1', 'taker@example.invalid');
  second_offer := public.create_shift_handoff('00000000-0000-4000-8000-0000000000c1', '  Taker@Example.invalid ');
  IF (SELECT status FROM shift_handoffs WHERE id = first_offer) <> 'cancelled'
    OR (SELECT recipient_email FROM shift_handoffs WHERE id = second_offer) <> 'taker@example.invalid' THEN
    RAISE EXCEPTION 'A new offer must replace the pending one and normalize the email';
  END IF;
  PERFORM set_config('fixture.offer', second_offer::text, true);
END
$$;

-- Another account cannot see or accept it.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b3', true);
DO $$
DECLARE
  offer uuid := current_setting('fixture.offer')::uuid;
BEGIN
  IF public.get_shift_handoff(offer) IS NOT NULL OR EXISTS (SELECT 1 FROM shift_handoffs) THEN
    RAISE EXCEPTION 'Only the invited account may read the hand-off';
  END IF;
  BEGIN
    PERFORM public.accept_shift_handoff(offer);
    RAISE EXCEPTION 'Another account must not accept the hand-off';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.create_shift_handoff('00000000-0000-4000-8000-0000000000c3', 'taker@example.invalid');
    RAISE EXCEPTION 'Only the volunteer on the shift may hand it off';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;

-- The invited account sees the shift but needs a current waiver first.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
DO $$
DECLARE
  offer uuid := current_setting('fixture.offer')::uuid;
  details jsonb := public.get_shift_handoff(offer);
BEGIN
  IF details->>'roleName' <> 'Full hand-off shift' OR details->>'status' <> 'pending'
    OR details->>'fromFirstName' <> 'Gina' THEN
    RAISE EXCEPTION 'The invited account should see the shift details: %', details;
  END IF;
  BEGIN
    PERFORM public.accept_shift_handoff(offer);
    RAISE EXCEPTION 'Accepting without a waiver must be refused';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Sign the current waiver%' THEN RAISE; END IF;
  END;
END
$$;

RESET ROLE;
DO $$
DECLARE
  notice jsonb := public.claim_volunteer_mail('00000000-0000-4000-8000-0000000000b1', 'handoff_invite',
    current_setting('fixture.offer')::uuid);
BEGIN
  IF notice->'recipients' IS DISTINCT FROM '["taker@example.invalid"]'::jsonb
    OR notice->>'fromName' <> 'Gina Giver' OR notice->>'handoffId' <> current_setting('fixture.offer') THEN
    RAISE EXCEPTION 'The invitation must go only to the invited address: %', notice;
  END IF;
END
$$;
INSERT INTO waivers (volunteer_id, signature_name, waiver_version, waiver_text, declared_minor, age_assessment_date)
VALUES ('00000000-0000-4000-8000-0000000000b2', 'Tom Taker', 1, 'Fixture', false, CURRENT_DATE);

-- With a waiver, accepting moves the only seat on a full shift in one step.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
DO $$
DECLARE
  offer uuid := current_setting('fixture.offer')::uuid;
BEGIN
  PERFORM public.accept_shift_handoff(offer);
  BEGIN
    PERFORM public.accept_shift_handoff(offer);
    RAISE EXCEPTION 'A hand-off must be accepted only once';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'This hand-off is no longer available%' THEN RAISE; END IF;
  END;
END
$$;

RESET ROLE;
DO $$
DECLARE
  offer uuid := current_setting('fixture.offer')::uuid;
  recipients jsonb;
BEGIN
  IF (SELECT status FROM signups WHERE id = '00000000-0000-4000-8000-0000000000c1') <> 'cancelled'
    OR NOT EXISTS (SELECT 1 FROM signups WHERE role_id = '00000000-0000-4000-8000-0000000000b6'
      AND volunteer_id = '00000000-0000-4000-8000-0000000000b2' AND status = 'confirmed')
    OR (SELECT count(*) FROM signups WHERE role_id = '00000000-0000-4000-8000-0000000000b6' AND status = 'confirmed') <> 1
    OR (SELECT status FROM shift_handoffs WHERE id = offer) <> 'accepted' THEN
    RAISE EXCEPTION 'Accepting must move the seat from the giver to the recipient';
  END IF;
  IF public.claim_volunteer_mail('00000000-0000-4000-8000-0000000000b1', 'handoff_accepted', offer) IS NOT NULL THEN
    RAISE EXCEPTION 'Only the recipient can claim the accepted notice';
  END IF;
  recipients := public.claim_volunteer_mail('00000000-0000-4000-8000-0000000000b2', 'handoff_accepted', offer)->'recipients';
  IF recipients IS NULL OR NOT (recipients ? 'giver@example.invalid') OR NOT (recipients ? 'handoff-leader@example.invalid')
    OR recipients ? 'handoff-admin@example.invalid' OR recipients ? 'taker@example.invalid' THEN
    RAISE EXCEPTION 'The accepted notice must go to the giver and the leader: %', recipients;
  END IF;
END
$$;

-- Expired offers and shifts the giver already cancelled cannot be accepted.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
SELECT set_config('fixture.open_offer',
  public.create_shift_handoff('00000000-0000-4000-8000-0000000000c3', 'taker@example.invalid')::text, true);
RESET ROLE;
UPDATE shift_handoffs SET expires_at = now() - interval '1 second' WHERE id = current_setting('fixture.open_offer')::uuid;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
DO $$
DECLARE
  offer uuid := current_setting('fixture.open_offer')::uuid;
BEGIN
  IF public.get_shift_handoff(offer)->>'status' <> 'expired' THEN
    RAISE EXCEPTION 'A lapsed offer should read as expired';
  END IF;
  BEGIN
    PERFORM public.accept_shift_handoff(offer);
    RAISE EXCEPTION 'An expired hand-off must be refused';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'This hand-off has expired%' THEN RAISE; END IF;
  END;
END
$$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
SELECT set_config('fixture.open_offer',
  public.create_shift_handoff('00000000-0000-4000-8000-0000000000c3', 'taker@example.invalid')::text, true);
RESET ROLE;
UPDATE signups SET status = 'cancelled' WHERE id = '00000000-0000-4000-8000-0000000000c3';
SET LOCAL ROLE authenticated;
-- Signing up again reuses the signup row; the withdrawn offer must stay dead.
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
UPDATE signups SET status = 'confirmed' WHERE id = '00000000-0000-4000-8000-0000000000c3';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
DO $$
DECLARE
  offer uuid := current_setting('fixture.open_offer')::uuid;
BEGIN
  IF public.get_shift_handoff(offer)->>'status' <> 'cancelled' THEN
    RAISE EXCEPTION 'Cancelling the signup must withdraw its pending offer';
  END IF;
  BEGIN
    PERFORM public.accept_shift_handoff(offer);
    RAISE EXCEPTION 'A withdrawn offer must not be accepted after the giver signs up again';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'This hand-off is no longer available%' THEN RAISE; END IF;
  END;
END
$$;

-- Another club's shift needs that event's waiver, and Berkeley Omnium's does not count.
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', '', true);
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-4000-8000-0000000000b9', 'club-taker@example.invalid');
INSERT INTO events (id, slug, name, status) VALUES
  ('00000000-0000-4000-8000-0000000000e9', 'handoff-club', 'Hand-off Club', 'live');
INSERT INTO waiver_settings (id, event_id, waiver_text, version) VALUES
  ((SELECT max(id) + 1 FROM waiver_settings), '00000000-0000-4000-8000-0000000000e9', 'Club terms', 1);
INSERT INTO volunteer_roles (id, name, event_date, start_time, end_time, positions_total, event_id) VALUES
  ('00000000-0000-4000-8000-0000000000ba', 'Club hand-off shift', CURRENT_DATE + 10, '08:00', '10:00', 1,
    '00000000-0000-4000-8000-0000000000e9');
INSERT INTO waivers (volunteer_id, signature_name, waiver_version, waiver_text, declared_minor, age_assessment_date, event_id) VALUES
  ('00000000-0000-4000-8000-0000000000b1', 'Gina Giver', 1, 'Club terms', false, CURRENT_DATE, '00000000-0000-4000-8000-0000000000e9'),
  ('00000000-0000-4000-8000-0000000000b9', 'Club Taker', 1, 'Club terms', false, CURRENT_DATE, '00000000-0000-4000-8000-0000000000e9');
INSERT INTO signups (id, volunteer_id, role_id, status) VALUES
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000ba', 'confirmed');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
SELECT set_config('fixture.club_offer',
  public.create_shift_handoff('00000000-0000-4000-8000-0000000000c4', 'club-taker@example.invalid')::text, true);
-- This recipient signed only the club's waiver, so the seat moves.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b9', true);
SELECT public.accept_shift_handoff(current_setting('fixture.club_offer')::uuid);
RESET ROLE;
SELECT set_config('fixture.club_seat', (SELECT id::text FROM signups WHERE status = 'confirmed'
  AND role_id = '00000000-0000-4000-8000-0000000000ba' AND volunteer_id = '00000000-0000-4000-8000-0000000000b9'), true);
SET LOCAL ROLE authenticated;
SELECT set_config('fixture.club_offer',
  public.create_shift_handoff(current_setting('fixture.club_seat')::uuid, 'taker@example.invalid')::text, true);
-- Tom signed only Berkeley Omnium's waiver.
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b2', true);
DO $$
DECLARE
  details jsonb := public.get_shift_handoff(current_setting('fixture.club_offer')::uuid);
  refusal_hint text;
BEGIN
  IF details->>'eventId' IS DISTINCT FROM '00000000-0000-4000-8000-0000000000e9' THEN
    RAISE EXCEPTION 'The hand-off must name its event so the right waiver opens: %', details;
  END IF;
  BEGIN
    PERFORM public.accept_shift_handoff(current_setting('fixture.club_offer')::uuid);
    RAISE EXCEPTION 'Berkeley Omnium''s waiver must not cover a club shift';
  EXCEPTION WHEN raise_exception THEN
    GET STACKED DIAGNOSTICS refusal_hint = PG_EXCEPTION_HINT;
    IF refusal_hint IS DISTINCT FROM 'waiver_required' THEN RAISE; END IF;
  END;
END
$$;

-- One address can receive offers from at most three different volunteers a day.
RESET ROLE;
INSERT INTO shift_handoffs (signup_id, role_id, from_volunteer, recipient_email, expires_at, status)
SELECT '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000b6', id,
  'target@example.invalid', now() + interval '1 day', 'cancelled'
FROM profiles WHERE id IN ('00000000-0000-4000-8000-0000000000b2', '00000000-0000-4000-8000-0000000000b3',
  '00000000-0000-4000-8000-0000000000b4');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-0000000000b1', true);
DO $$
BEGIN
  PERFORM public.create_shift_handoff('00000000-0000-4000-8000-0000000000c3', 'target@example.invalid');
  RAISE EXCEPTION 'A fourth sender to one address must be refused';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM NOT LIKE 'That address has received several%' THEN RAISE; END IF;
END
$$;

ROLLBACK;
