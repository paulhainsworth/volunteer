BEGIN;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-4000-8000-000000000091', 'reminder-volunteer@example.invalid'),
  ('00000000-0000-4000-8000-000000000092', 'reminder-leader@example.invalid'),
  ('00000000-0000-4000-8000-000000000093', 'reminder-cancelled@example.invalid');
UPDATE profiles SET first_name = 'Rita', last_name = 'Reminder'
WHERE id = '00000000-0000-4000-8000-000000000091';
UPDATE profiles SET role = 'volunteer_leader', first_name = 'Lee', last_name = 'Leader', phone = '5550199'
WHERE id = '00000000-0000-4000-8000-000000000092';
INSERT INTO volunteer_roles (id, name, event_date, completion_month, start_time, end_time, positions_total, leader_id) VALUES
  ('00000000-0000-4000-8000-000000000094', 'Week out shift', CURRENT_DATE + 7, NULL, '08:00', '10:00', 3,
    '00000000-0000-4000-8000-000000000092'),
  ('00000000-0000-4000-8000-000000000095', 'Tomorrow shift', CURRENT_DATE + 1, NULL, '08:00', '10:00', 3, NULL),
  ('00000000-0000-4000-8000-000000000096', 'Later shift', CURRENT_DATE + 3, NULL, '08:00', '10:00', 3, NULL),
  ('00000000-0000-4000-8000-000000000097', 'Month shift', NULL, date_trunc('month', CURRENT_DATE + 7)::date, NULL, NULL, 3, NULL),
  ('00000000-0000-4000-8000-000000000098', 'Archived shift', CURRENT_DATE + 1, NULL, '08:00', '10:00', 3, NULL);
INSERT INTO signups (id, volunteer_id, role_id, status) VALUES
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000094', 'confirmed'),
  ('00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000095', 'confirmed'),
  ('00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000096', 'confirmed'),
  ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000097', 'confirmed'),
  ('00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000094', 'confirmed');
UPDATE signups SET status = 'cancelled' WHERE id = '00000000-0000-4000-8000-0000000000a5';

DO $$
DECLARE
  notices jsonb;
  week_out jsonb;
BEGIN
  IF has_function_privilege('authenticated', 'public.claim_shift_reminders(date,integer)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.release_shift_reminder(uuid,smallint,date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Reminder claims must be server only';
  END IF;
  IF (SELECT shift_reminders_enabled FROM email_digest_settings WHERE id = 1) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Shift reminders should be enabled by default';
  END IF;

  SELECT jsonb_agg(n ORDER BY n->>'daysBefore') INTO notices FROM public.claim_shift_reminders(CURRENT_DATE) n;
  IF jsonb_array_length(notices) <> 2 THEN
    RAISE EXCEPTION 'Expected the 1-day and 7-day reminders only, got %', notices;
  END IF;
  IF notices->0->>'roleName' <> 'Tomorrow shift' OR (notices->0->>'daysBefore')::int <> 1 THEN
    RAISE EXCEPTION 'The 1-day reminder should describe the tomorrow shift: %', notices->0;
  END IF;
  week_out := notices->1;
  IF week_out->>'roleName' <> 'Week out shift' OR (week_out->>'daysBefore')::int <> 7
    OR week_out->'recipients' IS DISTINCT FROM '["reminder-volunteer@example.invalid"]'::jsonb
    OR week_out->>'firstName' <> 'Rita'
    OR week_out->>'leaderEmail' <> 'reminder-leader@example.invalid'
    OR week_out->>'leaderName' <> 'Lee Leader' THEN
    RAISE EXCEPTION 'The 7-day reminder must go to the volunteer with leader contact: %', week_out;
  END IF;

  IF EXISTS (SELECT 1 FROM public.claim_shift_reminders(CURRENT_DATE)) THEN
    RAISE EXCEPTION 'A claimed reminder must not be claimed again';
  END IF;

  -- Batches claim only unclaimed rows, so a small limit still works through the queue.
  TRUNCATE shift_reminder_sends;
  IF (SELECT count(*) FROM public.claim_shift_reminders(CURRENT_DATE, 1)) <> 1
    OR (SELECT count(*) FROM public.claim_shift_reminders(CURRENT_DATE, 1)) <> 1
    OR (SELECT count(*) FROM public.claim_shift_reminders(CURRENT_DATE, 1)) <> 0 THEN
    RAISE EXCEPTION 'Batched claims must take each due reminder exactly once';
  END IF;

  PERFORM public.release_shift_reminder('00000000-0000-4000-8000-0000000000a1', 7::smallint, CURRENT_DATE + 7);
  IF (SELECT count(*) FROM public.claim_shift_reminders(CURRENT_DATE)) <> 1 THEN
    RAISE EXCEPTION 'A released reminder should be claimable again';
  END IF;

  UPDATE volunteer_roles SET event_date = CURRENT_DATE + 7 WHERE id = '00000000-0000-4000-8000-000000000095';
  IF (SELECT count(*) FROM public.claim_shift_reminders(CURRENT_DATE)) <> 1 THEN
    RAISE EXCEPTION 'A rescheduled shift should get a reminder for its new date';
  END IF;
END
$$;

-- Shifts from an archived season get no reminders.
INSERT INTO signups (volunteer_id, role_id, status)
VALUES ('00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000098', 'confirmed');
UPDATE volunteer_season SET active_year = extract(year FROM CURRENT_DATE + 30)::int + 1 WHERE id = 1;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.claim_shift_reminders(CURRENT_DATE)) THEN
    RAISE EXCEPTION 'Archived-season shifts must not be reminded';
  END IF;
END
$$;

ROLLBACK;
