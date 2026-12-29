import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { promisify } from 'node:util';
import { setTimeout } from 'node:timers/promises';
import { test, expect } from '@playwright/test';

const name = `volunteer-test-${randomUUID()}`;
const image = 'postgres:17-alpine';
const migrationDirectory = 'supabase/migrations';
const migrations = readdirSync(migrationDirectory).filter((file) => file.endsWith('.sql')).sort();
const baselinePatches = [
  'supabase/bootstrap/ADD_EMERGENCY_CONTACT.sql',
  'supabase/bootstrap/ADD_VOLUNTEER_LEADER_ROLE.sql',
  'supabase/bootstrap/ADD_LEADER_DOMAINS_SAFE.sql',
  'supabase/bootstrap/ADD_TEAM_CLUB_AFFILIATION.sql',
];

function docker(args) {
  const result = spawnSync('docker', args, { encoding: 'utf8', timeout: 15000 });
  if (result.error) throw result.error;
  return result;
}

function sqlArgs(database, options) {
  return ['exec', name, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'postgres', '-d', database, ...options];
}

function sql(database, options) {
  return docker(sqlArgs(database, options));
}

function apply(database, path) {
  const result = sql(database, ['-f', `/repo/${path}`]);
  expect(result.status, result.stderr).toBe(0);
}

function bootstrap(database) {
  const creation = sql('postgres', ['-c', `CREATE DATABASE ${database}`]);
  expect(creation.status, creation.stderr).toBe(0);
  apply(database, 'tests/database/auth-baseline.sql');
  apply(database, 'supabase/bootstrap/SUPABASE_SCHEMA.sql');
}

test.describe.configure({ mode: 'serial', timeout: 60000 });

test.beforeAll(async () => {
  const result = docker(['run', '--rm', '-d', '--pull=never', '--network=none', '--name', name,
    '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '-v', `${process.cwd()}:/repo:ro`, image]);
  expect(result.status, `Docker and the local ${image} image are required. ${result.stderr}`).toBe(0);
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const ready = sql('postgres', ['-Atc', 'SELECT 1']);
    if (ready.stdout.trim() === '1') return;
    await setTimeout(500);
  }
  throw new Error('Disposable PostgreSQL server did not start');
});

test.afterAll(() => {
  docker(['rm', '-f', name]);
});

test('canonical bootstrap provisions a fresh local Supabase database', () => {
  const created = sql('postgres', ['-c', 'CREATE DATABASE fresh']);
  expect(created.status, created.stderr).toBe(0);
  apply('fresh', 'tests/database/auth-baseline.sql');
  const setup = docker(['exec', '-e', 'PGDATABASE=fresh', '-e', 'PGUSER=postgres', name,
    'sh', '/repo/scripts/bootstrap-local-db.sh']);
  expect(setup.status, setup.stderr).toBe(0);
  const objects = sql('fresh', ['-Atc', `SELECT
    to_regclass('public.nica_coaches'),
    to_regprocedure('public.get_confirmed_signup_counts(uuid[])') IS NOT NULL,
    to_regprocedure('public.volunteer_waiver_is_current(uuid)') IS NOT NULL`]);
  expect(objects.stdout.trim()).toBe('nica_coaches|t|t');

  const retired = sql('fresh', ['-Atc', `SELECT
    (SELECT count(*) FROM public.nica_beneficiaries),
    EXISTS (SELECT FROM public.nica_beneficiary_affiliations),
    has_function_privilege('authenticated', 'public.create_team_club_affiliation(text)', 'EXECUTE'),
    has_function_privilege('authenticated', 'public.save_nica_beneficiary(uuid,text,uuid[])', 'EXECUTE'),
    has_table_privilege('authenticated', 'public.nica_beneficiaries', 'SELECT'),
    EXISTS (SELECT FROM public.team_club_affiliations)`]);
  expect(retired.status, retired.stderr).toBe(0);
  expect(retired.stdout.trim()).toBe('6|t|f|f|f|t');

  const repeated = docker(['exec', '-e', 'PGDATABASE=fresh', '-e', 'PGUSER=postgres', name,
    'sh', '/repo/scripts/bootstrap-local-db.sh']);
  expect(repeated.status).not.toBe(0);
  expect(repeated.stderr).toContain('Bootstrap requires an empty volunteer schema');
});

test('the team or club list includes the added clubs in alphabetical order after the first two', () => {
  const list = sql('fresh', ['-Atc', `SELECT string_agg(sort_order || ' ' || name, '|' ORDER BY sort_order)
    FROM public.team_club_affiliations`]);
  expect(list.status, list.stderr).toBe(0);
  expect(list.stdout.trim().split('|')).toEqual([
    '1 Berkeley Bicycle Club', '2 Cal Cycling', '3 Albany High School Mountain Bike Team',
    '4 Berkeley Mountain Bike Association', '5 El Cerrito High School', '6 Grizzly Peak Cyclists',
    '7 Kai Velo Racing', '8 Monarch Racing Development', '9 N/A', '10 Oakland Composite',
    '11 Oakland Technical High School MTB', '12 Revolution Racing', '13 San Jose Bicycle Club',
    '14 Skyline High School Mountain Bike Team', '15 Super Sprinkles',
  ]);
});

test('the read-only baseline report handles absent and present migration history', () => {
  const report = '/repo/scripts/sql/CHECK_DATABASE_BASELINE.sql';
  const withoutHistory = sql('fresh', ['-Atf', report]);
  expect(withoutHistory.status, withoutHistory.stderr).toBe(0);
  expect(withoutHistory.stdout).toContain('public.waivers.declared_minor|t');
  expect(withoutHistory.stdout).toContain('public.sign_volunteer_waiver(jsonb) returns uuid|t');
  expect(withoutHistory.stdout).toContain('public.claim_auth_mail_request(text,text)|t');
  expect(withoutHistory.stdout).toContain('public.claim_volunteer_mail(uuid,text,uuid)|t');
  expect(withoutHistory.stdout).toContain('authenticated profile read policy|t');
  expect(withoutHistory.stdout).toContain('Supabase migration history table is missing.');

  const seeded = sql('fresh', ['-c', `
    CREATE SCHEMA supabase_migrations;
    CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY);
    INSERT INTO supabase_migrations.schema_migrations VALUES ('20261118000300');
  `]);
  expect(seeded.status, seeded.stderr).toBe(0);

  const withHistory = sql('fresh', ['-Atf', report]);
  expect(withHistory.status, withHistory.stderr).toBe(0);
  expect(withHistory.stdout).toContain('20261118000300');
  expect(withHistory.stdout).not.toContain('migration history table is missing');
});

test('notification scheduler inventory reports jobs and recent run counts without command details', () => {
  const database = 'notification_scheduler_fixture';
  const report = '/repo/scripts/sql/CHECK_NOTIFICATION_SCHEDULERS.sql';
  const created = sql('postgres', ['-c', `CREATE DATABASE ${database}`]);
  expect(created.status, created.stderr).toBe(0);

  const missing = sql(database, ['-Atf', report]);
  expect(missing.status, missing.stderr).toBe(0);
  expect(missing.stdout).toContain('pg_cron job table is unavailable.');

  const jobs = sql(database, ['-c', `
    CREATE SCHEMA cron;
    CREATE TABLE cron.job (
      jobid bigint PRIMARY KEY, jobname text, active boolean, schedule text, command text
    );
    INSERT INTO cron.job VALUES
      (1, 'daily-admin-summary-email', true, '*/15 * * * *', 'fixture command secret'),
      (2, 'nica-coach-digest-email', false, '*/15 * * * *', 'fixture command secret'),
      (3, 'nica-coach-digest-email', true, '7 * * * *', 'fixture command secret'),
      (4, 'unrelated-job', true, '*/5 * * * *', 'fixture command secret');
  `]);
  expect(jobs.status, jobs.stderr).toBe(0);

  const inventory = sql(database, ['-Atf', report]);
  expect(inventory.status, inventory.stderr).toBe(0);
  expect(inventory.stdout).toContain('pg_cron run history table is unavailable.');
  expect(inventory.stdout).toContain('daily-admin-summary-email|1|1|*/15 * * * *');
  expect(inventory.stdout).toContain('nica-coach-digest-email|2|1|*/15 * * * *, 7 * * * *');
  expect(inventory.stdout).toContain('shift-reminder-email|0|0|');
  expect(inventory.stdout).not.toMatch(/fixture command secret|unrelated-job/);

  const history = sql(database, ['-c', `
    CREATE TABLE cron.job_run_details (
      jobid bigint, start_time timestamptz, status text, return_message text
    );
    INSERT INTO cron.job_run_details VALUES
      (2, now() - interval '1 hour', 'failed', 'fixture return message private'),
      (3, now() - interval '2 hours', 'succeeded', 'fixture return message private'),
      (3, now() - interval '49 hours', 'failed', 'fixture return message private'),
      (4, now() - interval '5 minutes', 'succeeded', 'fixture return message private');
  `]);
  expect(history.status, history.stderr).toBe(0);

  const withHistory = sql(database, ['-Atf', report]);
  expect(withHistory.status, withHistory.stderr).toBe(0);
  expect(withHistory.stdout).toMatch(/^nica-coach-digest-email\|[^|\n]+\|2\|1\|1$/m);
  expect(withHistory.stdout).not.toMatch(/fixture return message|unrelated-job|history table is unavailable/);
});

test('clinic confirmation counts include only mature registrations from the last day', () => {
  const database = 'clinic_confirmation_monitor_fixture';
  const created = sql('postgres', ['-c', `CREATE DATABASE ${database}`]);
  expect(created.status, created.stderr).toBe(0);
  const fixture = sql(database, ['-c', `
    CREATE TABLE kids_clinic_signups (created_at timestamptz, confirmation_email_sent_at timestamptz);
    INSERT INTO kids_clinic_signups VALUES
      (now() - interval '10 minutes', now()),
      (now() - interval '12 hours', null),
      (now() - interval '1 minute', null),
      (now() - interval '25 hours', null);
  `]);
  expect(fixture.status, fixture.stderr).toBe(0);
  const report = sql(database, ['--quiet', '--csv', '-f', '/repo/scripts/sql/CHECK_CLINIC_CONFIRMATION_DELIVERY.sql']);
  expect(report.status, report.stderr).toBe(0);
  expect(report.stdout.trim()).toBe('registrations,recorded_confirmations,unrecorded_confirmations\n2,1,1');
});

test('alternate NICA scheduler validates Vault entries before registering a digest job', () => {
  const database = 'nica_scheduler_fixture';
  const setup = '/repo/scripts/sql/SETUP_NICA_COACH_DIGEST_CRON.sql';
  const created = sql('postgres', ['-c', `CREATE DATABASE ${database}`]);
  expect(created.status, created.stderr).toBe(0);
  const withoutVault = sql(database, ['-f', setup]);
  expect(withoutVault.status).not.toBe(0);
  expect(withoutVault.stderr).toContain('requires Supabase Vault');

  const fixture = sql(database, ['-c', `
    CREATE SCHEMA cron;
    CREATE SCHEMA net;
    CREATE SCHEMA vault;
    CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
    CREATE TABLE cron.job (jobname text, schedule text, command text);
    CREATE TABLE net.requests (url text, headers jsonb, body jsonb, timeout_milliseconds integer);
    CREATE FUNCTION cron.schedule(text, text, text) RETURNS bigint LANGUAGE sql AS $fixture$
      INSERT INTO cron.job VALUES ($1, $2, $3);
      SELECT 1::bigint;
    $fixture$;
    CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer)
    RETURNS bigint LANGUAGE sql AS $fixture$
      INSERT INTO net.requests VALUES ($1, $2, $3, $4);
      SELECT 1::bigint;
    $fixture$;
  `]);
  expect(fixture.status, fixture.stderr).toBe(0);

  for (const entries of [
    "('daily_admin_summary_project_url', 'https://project.example.invalid')",
    "('daily_admin_summary_project_url', 'https://project.example.invalid'), ('daily_admin_summary_service_role_key', ' ')",
    "('daily_admin_summary_project_url', 'https://project.example.invalid'), ('daily_admin_summary_service_role_key', 'fixture-secret'), ('daily_admin_summary_service_role_key', 'duplicate-fixture-secret')",
  ]) {
    const seed = sql(database, ['-c', `TRUNCATE vault.decrypted_secrets; INSERT INTO vault.decrypted_secrets VALUES ${entries}`]);
    expect(seed.status, seed.stderr).toBe(0);
    const rejected = sql(database, ['-f', setup]);
    expect(rejected.status).not.toBe(0);
    expect(rejected.stderr).toContain('daily_admin_summary_service_role_key');
    expect(rejected.stderr).not.toContain('fixture-secret');
    expect(sql(database, ['-Atc', 'SELECT count(*) FROM cron.job']).stdout.trim()).toBe('0');
  }

  const ready = sql(database, ['-c', `
    DELETE FROM vault.decrypted_secrets WHERE decrypted_secret = 'duplicate-fixture-secret';
  `]);
  expect(ready.status, ready.stderr).toBe(0);
  const registered = sql(database, ['-f', setup]);
  expect(registered.status, registered.stderr).toBe(0);

  const request = sql(database, ['-Atc', `
    SELECT jobname, schedule, command LIKE '%fixture-secret%' FROM cron.job;
    DO $fixture$
    BEGIN
      EXECUTE (SELECT command FROM cron.job);
    END
    $fixture$;
    SELECT url, headers->>'Authorization', headers->>'Content-Type', body->>'source', timeout_milliseconds
    FROM net.requests;
  `]);
  expect(request.status, request.stderr).toBe(0);
  expect(request.stdout.trim().split('\n')).toEqual([
    'nica-coach-digest-email|*/15 * * * *|f',
    'DO',
    'https://project.example.invalid/functions/v1/send-nica-coach-digest|Bearer fixture-secret|application/json|cron|60000',
  ]);
});

test('the staged security upgrade preserves existing signups and defers profile restrictions', () => {
  const database = 'security_rollout';
  bootstrap(database);
  for (const patch of baselinePatches) apply(database, patch);
  apply(database, 'supabase/manual/ADD_PUBLIC_SIGNUP_COUNTS_RLS.sql');
  const lastLegacyVersion = '20261118000200';
  const profileReadVersion = '20261118000800';
  for (const file of migrations.filter((file) => file.slice(0, 14) <= lastLegacyVersion)) {
    apply(database, `${migrationDirectory}/${file}`);
  }
  const volunteer = '00000000-0000-4000-8000-000000000071';
  const shift = '00000000-0000-4000-8000-000000000072';
  const seed = sql(database, ['-c', `
    INSERT INTO auth.users (id, email) VALUES ('${volunteer}', 'rollout@example.invalid');
    INSERT INTO volunteer_roles (id, name, event_date, start_time, end_time, positions_total)
      VALUES ('${shift}', 'Existing shift', '2099-04-18', '08:00', '09:00', 1);
    INSERT INTO waivers (volunteer_id, signature_name, waiver_version, waiver_text)
      VALUES ('${volunteer}', 'Fixture Volunteer', 1, 'Fixture waiver');
    INSERT INTO signups (volunteer_id, role_id, status, waiver_signed)
      VALUES ('${volunteer}', '${shift}', 'confirmed', true);
  `]);
  expect(seed.status, seed.stderr).toBe(0);

  const report = '/repo/scripts/sql/CHECK_DATABASE_BASELINE.sql';
  const before = sql(database, ['-Atf', report]);
  expect(before.status, before.stderr).toBe(0);
  expect(before.stdout).toContain('public.sign_volunteer_waiver(jsonb) returns uuid|f');
  expect(before.stdout).toContain('public.claim_volunteer_mail(uuid,text,uuid)|f');

  for (const file of migrations.filter((file) => {
    const version = file.slice(0, 14);
    return version > lastLegacyVersion && version < profileReadVersion;
  })) {
    apply(database, `${migrationDirectory}/${file}`);
  }
  const staged = sql(database, ['-Atf', report]);
  expect(staged.status, staged.stderr).toBe(0);
  expect(staged.stdout).toContain('public.sign_volunteer_waiver(jsonb) returns uuid|t');
  expect(staged.stdout).toContain('public.claim_volunteer_mail(uuid,text,uuid)|t');
  expect(staged.stdout).toContain('authenticated profile read policy|f');

  const finalMigration = migrations.find((file) => file.startsWith(profileReadVersion));
  expect(finalMigration).toBeDefined();
  apply(database, `${migrationDirectory}/${finalMigration}`);
  const after = sql(database, ['-Atf', report]);
  expect(after.status, after.stderr).toBe(0);
  expect(after.stdout).toContain('authenticated profile read policy|t');

  const preserved = sql(database, ['-Atc', `SELECT s.status, s.waiver_signed,
    w.signature_name, w.declared_minor IS NULL
    FROM signups s JOIN waivers w USING (volunteer_id)
    WHERE s.volunteer_id = '${volunteer}' AND s.role_id = '${shift}'`]);
  expect(preserved.status, preserved.stderr).toBe(0);
  expect(preserved.stdout.trim()).toBe('confirmed|t|Fixture Volunteer|t');
});

test('explicit baseline patches support migrations, profile editing, and scoped cleanup', () => {
  bootstrap('patched');
  for (const patch of baselinePatches) apply('patched', patch);
  const seed = sql('patched', ['-c', `INSERT INTO volunteer_roles
    (name, event_date, start_time, end_time, positions_total)
    VALUES ('Existing shift', '2099-04-18', '08:00', '09:00', 1)`]);
  expect(seed.status, seed.stderr).toBe(0);
  // Production had this policy from a manual script; the migrations must remove it.
  const leaderPolicy = sql('patched', ['-c', `CREATE POLICY "Users, admins, or leaders can update profiles"
    ON profiles FOR UPDATE USING (id = auth.uid() OR EXISTS (SELECT FROM profiles editor
      WHERE editor.id = auth.uid() AND editor.role IN ('admin', 'volunteer_leader')))`]);
  expect(leaderPolicy.status, leaderPolicy.stderr).toBe(0);
  for (const file of migrations) apply('patched', `${migrationDirectory}/${file}`);
  // Production already has updated_at and its trigger, so the migration must also run where they exist.
  apply('patched', `${migrationDirectory}/20261231100000_profiles_updated_at.sql`);
  apply('patched', 'tests/database/profile-access.sql');
  apply('patched', 'tests/database/emergency-contact-access.sql');
  apply('patched', 'tests/database/cleanup-scope.sql');
  apply('patched', 'tests/database/auth-mail-rate-limit.sql');
  apply('patched', 'tests/database/volunteer-mail-notifications.sql');
  apply('patched', 'tests/database/shift-reminders.sql');
  apply('patched', 'tests/database/shift-handoffs.sql');
  const schema = sql('patched', ['-Atc', "SELECT to_regclass('public.nica_coaches'), to_regclass('public.kids_clinic_signups'), (SELECT count(*) FROM volunteer_roles WHERE name = 'Existing shift')"]);
  expect(schema.stdout.trim()).toBe('nica_coaches|kids_clinic_signups|1');
});

test('concurrent voluntary signup allocates the last seat once and rolls back rejected consent', async () => {
  const first = '00000000-0000-4000-8000-000000000011';
  const second = '00000000-0000-4000-8000-000000000012';
  const third = '00000000-0000-4000-8000-000000000013';
  const roleId = '00000000-0000-4000-8000-000000000021';
  const secondRole = '00000000-0000-4000-8000-000000000022';
  const setup = sql('patched', ['-c', `
    INSERT INTO auth.users (id, email) VALUES
      ('${first}', 'first@example.invalid'), ('${second}', 'second@example.invalid'), ('${third}', 'third@example.invalid');
    UPDATE profiles SET emergency_contact_name = 'Fixture Contact', emergency_contact_phone = '555-0100';
    INSERT INTO volunteer_roles (id, name, event_date, start_time, end_time, positions_total) VALUES
      ('${roleId}', 'Last seat', '2099-04-18', '08:00', '09:00', 1),
      ('${secondRole}', 'Second shift', '2099-04-18', '08:00', '09:00', 2);
    ALTER TABLE waivers ADD CONSTRAINT fixture_reject_signature CHECK (signature_name <> 'Fixture rejected') NOT VALID;
  `]);
  expect(setup.status, setup.stderr).toBe(0);

  function confirm(id, role, signature, delay = 0) {
    return ['-Atc', `BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${id}', true);
      SELECT confirm_volunteer_signup('${role}', NULL, '{"version":1,"is_minor":false,"signature_name":"${signature}"}')->>'created';
      SELECT pg_sleep(${delay}); COMMIT;`];
  }

  const run = promisify(execFile);
  const outcomes = await Promise.allSettled([first, second].map((id) =>
    run('docker', sqlArgs('patched', confirm(id, roleId, 'Fixture signed', 0.25)), { timeout: 10000 })
  ));
  expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
  const loser = outcomes.find(({ status }) => status === 'rejected');
  expect(loser.reason.stderr).toContain('This role is already full');
  const winner = outcomes[0].status === 'fulfilled' ? first : second;

  const retry = sql('patched', confirm(winner, roleId, 'Fixture signed'));
  expect(retry.status, retry.stderr).toBe(0);
  expect(retry.stdout).toContain('\nfalse\n');

  const failed = sql('patched', confirm(third, secondRole, 'Fixture rejected'));
  expect(failed.status).not.toBe(0);
  expect(failed.stderr).toContain('fixture_reject_signature');

  const counts = sql('patched', ['-Atc', `SELECT
    (SELECT count(*) FROM signups WHERE role_id = '${roleId}' AND waiver_signed),
    (SELECT count(*) FROM waivers WHERE volunteer_id IN ('${first}', '${second}', '${third}')),
    (SELECT count(*) FROM signups WHERE role_id = '${secondRole}'),
    has_function_privilege('anon', 'public.confirm_volunteer_signup(uuid,text,jsonb)', 'EXECUTE');`]);
  expect(counts.stdout.trim()).toBe('1|1|0|f');

  const cancelled = sql('patched', ['-Atc', `INSERT INTO signups (role_id, volunteer_id, status)
    VALUES ('${roleId}', '${third}', 'cancelled') RETURNING id;`]);
  expect(cancelled.status, cancelled.stderr).toBe(0);
  const signupId = cancelled.stdout.split('\n')[0];
  const rejectedReactivation = sql('patched', confirm(third, roleId, 'Fixture signed'));
  expect(rejectedReactivation.stderr).toContain('This role is already full');
  expect(sql('patched', ['-Atc', `SELECT status FROM signups WHERE id = '${signupId}'`]).stdout.trim()).toBe('cancelled');

  const released = sql('patched', ['-c', `UPDATE signups SET status = 'cancelled' WHERE role_id = '${roleId}' AND volunteer_id = '${winner}'`]);
  expect(released.status, released.stderr).toBe(0);
  const reactivated = sql('patched', confirm(third, roleId, 'Fixture signed'));
  expect(reactivated.status, reactivated.stderr).toBe(0);
  expect(sql('patched', ['-Atc', `SELECT status FROM signups WHERE id = '${signupId}'`]).stdout.trim()).toBe('confirmed');
});

test('clinic retries reserve one registration and enforce request limits per parent', async () => {
  const payload = (name) => JSON.stringify({
    parent_first_name: 'Test', parent_last_name: 'Parent', parent_email: 'parent@example.invalid',
    child_name: name, child_gender: 'prefer_not_to_say', child_age: 10,
    waiver_version: 'fixture', waiver_consent: true,
  });
  const reserve = (name) => ['-qAtc', `SET ROLE service_role; SELECT reserve_clinic_registration('${payload(name)}');`];
  const run = promisify(execFile);
  const outcomes = await Promise.all(['First Child', ' first   child '].map((name) =>
    run('docker', sqlArgs('patched', reserve(name)), { timeout: 10000 })
  ));
  const registrations = outcomes.map(({ stdout }) => JSON.parse(stdout));
  expect(registrations.filter(({ created }) => created)).toHaveLength(1);
  expect(new Set(registrations.map(({ id }) => id)).size).toBe(1);

  for (let index = 2; index <= 5; index += 1) {
    const outcome = sql('patched', reserve(`Child ${index}`));
    expect(outcome.status, outcome.stderr).toBe(0);
    expect(JSON.parse(outcome.stdout).created).toBe(true);
  }
  const blocked = sql('patched', reserve('One more child'));
  expect(blocked.status, blocked.stderr).toBe(0);
  expect(JSON.parse(blocked.stdout)).toEqual({ limited: true });

  const grants = sql('patched', ['-Atc', `SELECT
    has_function_privilege('anon','public.reserve_clinic_registration(jsonb)','EXECUTE'),
    has_function_privilege('service_role','public.reserve_clinic_registration(jsonb)','EXECUTE');`]);
  expect(grants.stdout.trim()).toBe('f|t');
});

test('clinic rollover preserves verified registrations and separates retries by event year', () => {
  const database = 'clinic_rollover';
  const created = sql('postgres', ['-c', `CREATE DATABASE ${database}`]);
  expect(created.status, created.stderr).toBe(0);
  apply(database, 'tests/database/auth-baseline.sql');
  apply(database, 'supabase/migrations/20260413120000_kids_clinic_signups.sql');
  apply(database, 'supabase/migrations/20261118000100_make_clinic_registration_retry_safe.sql');

  function reserve(child_name, clinic_year) {
    const payload = JSON.stringify({
      parent_first_name: 'Test', parent_last_name: 'Parent', parent_email: 'returning@example.invalid',
      child_name, child_gender: 'prefer_not_to_say', child_age: 10,
      waiver_version: 'fixture', waiver_consent: true, clinic_year,
    });
    const result = sql(database, ['-qAtc', `SET ROLE service_role; SELECT reserve_clinic_registration('${payload}');`]);
    expect(result.status, result.stderr).toBe(0);
    return JSON.parse(result.stdout);
  }

  const previous = reserve('Returning');
  const early = reserve('Already registered');
  apply(database, 'supabase/migrations/20261218000000_add_clinic_year.sql');
  const migration = 'supabase/migrations/20261218000100_scope_clinic_registrations_by_year.sql';
  const blocked = sql(database, ['-f', `/repo/${migration}`]);
  expect(blocked.status).not.toBe(0);
  expect(blocked.stderr).toContain('column "clinic_year" of relation "kids_clinic_signups" contains null values');

  const verified = sql(database, ['-c', `
    UPDATE kids_clinic_signups SET clinic_year = 2026 WHERE id = '${previous.id}';
    UPDATE kids_clinic_signups SET clinic_year = 2027, confirmation_email_sent_at = now() WHERE id = '${early.id}';
  `]);
  expect(verified.status, verified.stderr).toBe(0);
  apply(database, migration);
  expect(reserve('Already registered', 2027)).toEqual({ id: early.id, created: false, emailSent: true });
  expect(reserve('Returning', 2026)).toMatchObject({ id: previous.id, created: false });
  const current = reserve('Returning', 2027);
  expect(current.created).toBe(true);
  expect(current.id).not.toBe(previous.id);
  expect(reserve('Returning', 2027)).toMatchObject({ id: current.id, created: false });
  expect(reserve('Returning')).toMatchObject({ id: current.id, created: false });
  expect(reserve('Fourth', 2027).created).toBe(true);
  expect(reserve('Fifth', 2027).created).toBe(true);
  expect(reserve('Sixth', 2027)).toEqual({ limited: true });
});

test('MG-07 signup requires complete guardian consent and stores it once', () => {
  const minor = '00000000-0000-4000-8000-000000000031';
  const adult = '00000000-0000-4000-8000-000000000032';
  const roleId = '00000000-0000-4000-8000-000000000033';
  const minorWithoutAssent = '00000000-0000-4000-8000-000000000034';
  const fixture = sql('patched', ['-c', `
    INSERT INTO auth.users (id, email) VALUES
      ('${minor}', 'minor@example.invalid'), ('${adult}', 'adult@example.invalid'),
      ('${minorWithoutAssent}', 'no-assent@example.invalid');
    UPDATE profiles SET emergency_contact_name = 'Fixture Contact', emergency_contact_phone = '555-0100';
    INSERT INTO volunteer_roles (id, name, event_date, start_time, end_time, positions_total)
    VALUES ('${roleId}', 'Guardian fixture', '2099-04-18', '08:00', '09:00', 3);
  `]);
  expect(fixture.status, fixture.stderr).toBe(0);

  const consent = {
    version: 1, signature_name: 'Fixture Volunteer', is_minor: true,
    parent_guardian_name: ' Fixture Guardian ', parent_guardian_email: ' guardian@example.invalid ',
    parent_signature_name: ' Fixture Signature ', parent_guardian_phone: ' ',
  };
  function confirm(volunteer, fields) {
    return sql('patched', ['-qAtc', `BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${volunteer}', true);
      SELECT confirm_volunteer_signup('${roleId}', NULL, '${JSON.stringify(fields)}')->>'created';
      COMMIT;`]);
  }

  for (const field of ['parent_guardian_name', 'parent_guardian_email', 'parent_signature_name']) {
    for (const value of [undefined, '   ']) {
      const rejected = confirm(minor, { ...consent, [field]: value });
      expect(rejected.status).not.toBe(0);
      expect(rejected.stderr).toContain('Parent or guardian consent is required');
    }
  }
  const blankSignature = confirm(adult, { version: 1, is_minor: false, signature_name: '' });
  expect(blankSignature.status).not.toBe(0);
  expect(blankSignature.stderr).toContain('Review and sign the current waiver');
  const before = sql('patched', ['-Atc', `SELECT
    (SELECT count(*) FROM waivers WHERE volunteer_id = '${minor}'),
    (SELECT count(*) FROM signups WHERE volunteer_id = '${minor}')`]);
  expect(before.stdout.trim()).toBe('0|0');

  for (const [volunteer, fields, created] of [
    [minor, consent, 'true'],
    [minor, consent, 'false'],
    [minorWithoutAssent, { ...consent, signature_name: '   ' }, 'true'],
    [adult, { version: 1, signature_name: 'Fixture Adult', is_minor: false }, 'true'],
  ]) {
    const saved = confirm(volunteer, fields);
    expect(saved.status, saved.stderr).toBe(0);
    expect(saved.stdout.trim().split('\n').at(-1)).toBe(created);
  }

  const stored = sql('patched', ['-Atc', `SELECT signature_name, parent_guardian_name, parent_guardian_email,
    parent_signature_name, parent_guardian_phone IS NULL, parent_signed_at IS NOT NULL
    FROM waivers WHERE volunteer_id = '${minor}'`]);
  expect(stored.stdout.trim()).toBe('Fixture Volunteer|Fixture Guardian|guardian@example.invalid|Fixture Signature|t|t');
  const absentAssent = sql('patched', ['-Atc', `SELECT signature_name IS NULL, parent_signature_name
    FROM waivers WHERE volunteer_id = '${minorWithoutAssent}'`]);
  expect(absentAssent.stdout.trim()).toBe('t|Fixture Signature');
  const adultStored = sql('patched', ['-Atc', `SELECT count(*) FROM waivers WHERE volunteer_id = '${adult}'
    AND parent_guardian_name IS NULL AND parent_guardian_email IS NULL
    AND parent_guardian_phone IS NULL AND parent_signature_name IS NULL AND parent_signed_at IS NULL`]);
  expect(adultStored.stdout.trim()).toBe('1');
  const adultDateScope = sql('patched', ['-qAtc', `BEGIN; SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${adult}', true);
    SELECT volunteer_waiver_is_current(), volunteer_waiver_is_current('${roleId}');
    ROLLBACK;`]);
  expect(adultDateScope.status, adultDateScope.stderr).toBe(0);
  expect(adultDateScope.stdout.trim().split('\n').at(-1)).toBe('f|t');
});

test('MG-08 standalone consent replaces legacy eligibility and is reusable for roles', () => {
  const adult = '00000000-0000-4000-8000-000000000041';
  const minor = '00000000-0000-4000-8000-000000000042';
  const role = '00000000-0000-4000-8000-000000000043';
  const fixture = sql('patched', ['-c', `
    INSERT INTO auth.users (id, email) VALUES
      ('${adult}', 'legacy-adult@example.invalid'), ('${minor}', 'standalone-minor@example.invalid');
    UPDATE profiles SET emergency_contact_name = 'Fixture Contact', emergency_contact_phone = '555-0100';
    INSERT INTO volunteer_roles (id, name, event_date, start_time, end_time, positions_total)
    VALUES ('${role}', 'Waiver fixture', CURRENT_DATE + 5, '08:00', '09:00', 2);
    INSERT INTO waivers (volunteer_id, signature_name, waiver_version, waiver_text)
    VALUES ('${adult}', 'Legacy signature', 1, 'Fixture waiver');
  `]);
  expect(fixture.status, fixture.stderr).toBe(0);

  function asVolunteer(volunteer, query) {
    return sql('patched', ['-qAtc', `BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${volunteer}', true);
      ${query}; COMMIT;`]);
  }
  const adultBefore = asVolunteer(adult, `SELECT volunteer_waiver_is_current(),
    volunteer_waiver_is_current('${role}')`);
  expect(adultBefore.status, adultBefore.stderr).toBe(0);
  expect(adultBefore.stdout.trim().split('\n').at(-1)).toBe('f|f');

  const missingDeclaration = asVolunteer(adult,
    `SELECT sign_volunteer_waiver('{"version":1,"signature_name":"Fixture Adult"}')`);
  expect(missingDeclaration.stderr).toContain('Declare whether the volunteer will be under 18');
  const missingGuardian = asVolunteer(minor, `SELECT sign_volunteer_waiver('{"version":1,"is_minor":true}')`);
  expect(missingGuardian.stderr).toContain('Parent or guardian consent is required');

  const adultConsent = { version: 1, is_minor: false, signature_name: 'Fixture Adult' };
  const minorConsent = {
    version: 1, is_minor: true, parent_guardian_name: 'Fixture Guardian',
    parent_guardian_email: 'guardian@example.invalid', parent_signature_name: 'Fixture Signature',
  };
  for (const [volunteer, consent] of [[adult, adultConsent], [minor, minorConsent]]) {
    const saved = asVolunteer(volunteer, `
      SELECT sign_volunteer_waiver('${JSON.stringify(consent)}');
      SELECT volunteer_waiver_is_current(), volunteer_waiver_is_current('${role}');
      SELECT confirm_volunteer_signup('${role}')->>'created'`);
    expect(saved.status, saved.stderr).toBe(0);
    expect(saved.stdout.trim().split('\n').slice(-2)).toEqual(['t|t', 'true']);
  }

  const history = sql('patched', ['-Atc', `SELECT
    count(*) FILTER (WHERE age_assessment_date IS NULL AND declared_minor IS NULL),
    count(*) FILTER (WHERE age_assessment_date = CURRENT_DATE AND declared_minor IS FALSE
      AND signature_name = 'Fixture Adult' AND parent_signed_at IS NULL),
    count(*) FILTER (WHERE age_assessment_date = CURRENT_DATE AND declared_minor IS TRUE
      AND signature_name IS NULL AND parent_signed_at IS NOT NULL)
    FROM waivers WHERE volunteer_id IN ('${adult}', '${minor}')`]);
  expect(history.stdout.trim()).toBe('1|1|1');

  const access = sql('patched', ['-Atc', `SELECT
    has_table_privilege('authenticated', 'public.waivers', 'INSERT'),
    has_function_privilege('anon', 'public.sign_volunteer_waiver(jsonb)', 'EXECUTE'),
    has_function_privilege('authenticated', 'public.record_volunteer_waiver(uuid,date,jsonb)', 'EXECUTE')`]);
  expect(access.stdout.trim()).toBe('f|f|f');
});


test('administrator and volunteer-leader accounts can use the staff directory', () => {
  const fixture = sql('patched', ['-Atc', `
    BEGIN;
    INSERT INTO auth.users (id,email,raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000091', 'directory-admin@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000092', 'directory-leader@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000093', 'fixture-directory@example.invalid', '{}');
    UPDATE profiles SET role = 'admin' WHERE email = 'directory-admin@example.invalid';
    UPDATE profiles SET role = 'volunteer_leader' WHERE email = 'directory-leader@example.invalid';
    SELECT has_function_privilege('anon','public.search_volunteer_contacts(text)','EXECUTE');
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000091', true);
    SELECT 'admin|' || count(*) FROM search_volunteer_contacts('fixture-directory');
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000092', true);
    SELECT 'leader|' || count(*) FROM search_volunteer_contacts('fixture-directory');
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000093', true);
    SELECT 'volunteer|' || count(*) FROM search_volunteer_contacts('fixture-directory');
    ROLLBACK;
  `]);
  expect(fixture.status, fixture.stderr).toBe(0);
  expect(fixture.stdout.trim().split('\n')).toEqual(expect.arrayContaining(['f', 'admin|1', 'leader|1', 'volunteer|0']));
});

test('website messages are publicly readable and editable only by administrators', () => {
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000171', 'message-admin@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000172', 'message-leader@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000173', 'message-volunteer@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE email = 'message-admin@example.invalid';
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE email = 'message-leader@example.invalid';
    SELECT has_column_privilege('anon', 'public.website_messages', 'event_year', 'UPDATE'),
           has_column_privilege('authenticated', 'public.website_messages', 'revision', 'UPDATE'),
           has_table_privilege('authenticated', 'public.website_messages', 'INSERT'),
           has_table_privilege('authenticated', 'public.website_messages', 'DELETE');
    SET LOCAL ROLE anon;
    SELECT 'public|' || event_year FROM public.website_messages;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000172', true);
    WITH changed AS (UPDATE public.website_messages SET event_year = 2027 RETURNING id)
    SELECT 'leader|' || count(*) FROM changed;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000173', true);
    WITH changed AS (UPDATE public.website_messages SET event_year = 2027 RETURNING id)
    SELECT 'volunteer|' || count(*) FROM changed;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000171', true);
    UPDATE public.website_messages SET event_year = 2027 WHERE revision = 1
    RETURNING 'admin|' || event_year || '|' || revision;
    WITH changed AS (UPDATE public.website_messages SET event_year = 2028 WHERE revision = 1 RETURNING id)
    SELECT 'outdated|' || count(*) FROM changed;
    SET LOCAL ROLE anon;
    SELECT 'published|' || event_year FROM public.website_messages;
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n')).toEqual(expect.arrayContaining([
    'f|f|f|f', 'public|2026', 'leader|0', 'volunteer|0', 'admin|2027|2', 'outdated|0', 'published|2027',
  ]));
});

test('a roster rollover preserves historical signups and staff while closing old shifts', () => {
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    -- Match the public read grant in the live Supabase project for this policy check.
    GRANT SELECT ON public.volunteer_roles TO anon;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000181', 'season-admin@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000182', 'season-leader@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000183', 'season-inactive@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000184', 'season-returning@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE email = 'season-admin@example.invalid';
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE email = 'season-leader@example.invalid';
    INSERT INTO public.volunteer_roles (id, name, event_date, completion_month, positions_total, leader_id) VALUES
      ('00000000-0000-4000-8000-000000000185', 'Season history fixture', '2026-04-19', NULL, 5, '00000000-0000-4000-8000-000000000182'),
      ('00000000-0000-4000-8000-000000000186', 'Season month fixture', NULL, '2026-04-01', 5, NULL),
      ('00000000-0000-4000-8000-000000000187', 'Season active fixture', '2027-04-17', NULL, 5, '00000000-0000-4000-8000-000000000182'),
      ('00000000-0000-4000-8000-000000000188', 'Season flexible fixture', NULL, NULL, 5, NULL);
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES
      ('00000000-0000-4000-8000-000000000182', '00000000-0000-4000-8000-000000000185', 'confirmed'),
      ('00000000-0000-4000-8000-000000000183', '00000000-0000-4000-8000-000000000185', 'confirmed'),
      ('00000000-0000-4000-8000-000000000184', '00000000-0000-4000-8000-000000000185', 'confirmed'),
      ('00000000-0000-4000-8000-000000000184', '00000000-0000-4000-8000-000000000187', 'confirmed');
    INSERT INTO public.waivers (volunteer_id, signature_name, waiver_text)
      VALUES ('00000000-0000-4000-8000-000000000183', 'Fixture Volunteer', 'Fixture waiver');
    SELECT has_column_privilege('anon', 'public.volunteer_season', 'active_year', 'UPDATE'),
           has_function_privilege('anon', 'public.preview_volunteer_season(integer)', 'EXECUTE');
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000182', true);
    WITH changed AS (UPDATE public.volunteer_season SET active_year = 2027 RETURNING id)
    SELECT 'leader|' || count(*) FROM changed;
    DO $test$ BEGIN
      PERFORM public.preview_volunteer_season(2027);
      RAISE EXCEPTION 'Expected the preview to require an administrator';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END $test$;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000183', true);
    WITH changed AS (UPDATE public.volunteer_season SET active_year = 2027 RETURNING id)
    SELECT 'volunteer|' || count(*) FROM changed;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000181', true);
    SELECT 'preview', archived_shifts, inactive_volunteers, retained_staff
    FROM public.preview_volunteer_season(2027);
    UPDATE public.volunteer_season SET active_year = 2027 WHERE active_year IS NULL
    RETURNING 'started|' || active_year;
    SET LOCAL ROLE anon;
    SELECT 'public|' || string_agg(name, ',' ORDER BY name)
    FROM public.volunteer_roles WHERE name LIKE 'Season % fixture';
    RESET ROLE;
    SELECT 'history|' || count(*) FROM public.signups WHERE role_id = '00000000-0000-4000-8000-000000000185';
    SELECT 'waivers|' || count(*) FROM public.waivers WHERE volunteer_id = '00000000-0000-4000-8000-000000000183';
    SELECT 'leaders|' || count(*) FROM public.volunteer_roles WHERE leader_id = '00000000-0000-4000-8000-000000000182';
    DO $test$ BEGIN
      INSERT INTO public.signups (volunteer_id, role_id, status)
      VALUES ('00000000-0000-4000-8000-000000000184', '00000000-0000-4000-8000-000000000186', 'confirmed');
      RAISE EXCEPTION 'Expected archived signup to fail';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'This volunteer shift belongs to an archived season' THEN RAISE; END IF;
    END $test$;
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES
      ('00000000-0000-4000-8000-000000000183', '00000000-0000-4000-8000-000000000187', 'confirmed');
    SELECT 'returning|' || inactive_volunteers FROM public.preview_volunteer_season(2027);
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n')).toEqual(expect.arrayContaining([
    'f|f', 'leader|0', 'volunteer|0', 'preview|2|1|2', 'started|2027',
    'public|Season active fixture,Season flexible fixture', 'history|3', 'waivers|1', 'leaders|2', 'returning|0',
  ]));
});

test('a volunteer sees only their own team count for the active season', () => {
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO public.team_club_affiliations (id, name) VALUES
      ('00000000-0000-4000-8000-000000000301', 'Fixture Team A'),
      ('00000000-0000-4000-8000-000000000302', 'Fixture Team B');
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000311', 'team-a-1@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000312', 'team-a-2@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000313', 'team-a-old@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000314', 'team-b@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000315', 'no-team@example.invalid', '{}');
    UPDATE public.profiles SET team_club_affiliation_id = '00000000-0000-4000-8000-000000000301'
      WHERE id IN ('00000000-0000-4000-8000-000000000311', '00000000-0000-4000-8000-000000000312', '00000000-0000-4000-8000-000000000313');
    UPDATE public.profiles SET team_club_affiliation_id = '00000000-0000-4000-8000-000000000302'
      WHERE id = '00000000-0000-4000-8000-000000000314';
    UPDATE public.profiles SET team_club_affiliation_id = NULL WHERE id = '00000000-0000-4000-8000-000000000315';
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total) VALUES
      ('00000000-0000-4000-8000-000000000321', 'Team count old fixture', '2026-04-18', 5),
      ('00000000-0000-4000-8000-000000000322', 'Team count active fixture', '2027-04-17', 5),
      ('00000000-0000-4000-8000-000000000323', 'Team count second fixture', '2027-04-18', 5);
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES
      ('00000000-0000-4000-8000-000000000311', '00000000-0000-4000-8000-000000000322', 'confirmed'),
      ('00000000-0000-4000-8000-000000000311', '00000000-0000-4000-8000-000000000323', 'confirmed'),
      ('00000000-0000-4000-8000-000000000312', '00000000-0000-4000-8000-000000000322', 'cancelled'),
      ('00000000-0000-4000-8000-000000000313', '00000000-0000-4000-8000-000000000321', 'confirmed'),
      ('00000000-0000-4000-8000-000000000314', '00000000-0000-4000-8000-000000000322', 'confirmed');
    UPDATE public.volunteer_season SET active_year = 2027;
    SELECT 'anon|' || has_function_privilege('anon', 'public.get_my_team_volunteer_count()', 'EXECUTE');
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000312', true);
    SELECT 'team-a|' || team_name || '|' || volunteer_count FROM public.get_my_team_volunteer_count();
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000314', true);
    SELECT 'team-b|' || team_name || '|' || volunteer_count FROM public.get_my_team_volunteer_count();
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000315', true);
    SELECT 'no-team|' || count(*) FROM public.get_my_team_volunteer_count();
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n')).toEqual(expect.arrayContaining([
    'anon|false', 'team-a|Fixture Team A|1', 'team-b|Fixture Team B|1', 'no-team|0',
  ]));
});

test('concurrent season copies insert each shift once and only administrators may copy', async () => {
  const admin = '00000000-0000-4000-8000-0000000000c1';
  const otherAdmin = '00000000-0000-4000-8000-0000000000c2';
  const volunteer = '00000000-0000-4000-8000-0000000000c3';
  const setup = sql('patched', ['-c', `
    INSERT INTO auth.users (id, email) VALUES
      ('${admin}', 'copy-admin@example.invalid'), ('${otherAdmin}', 'copy-admin-2@example.invalid'), ('${volunteer}', 'copy-volunteer@example.invalid');
    UPDATE profiles SET role = 'admin' WHERE id IN ('${admin}', '${otherAdmin}');
    INSERT INTO volunteer_roles (name, event_date, start_time, end_time, positions_total) VALUES
      ('Copy takedown', '2098-06-13', '15:00', '17:00', 2);
  `]);
  expect(setup.status, setup.stderr).toBe(0);

  const shifts = JSON.stringify([
    { id: '00000000-0000-4000-8000-0000000000cf', created_by: volunteer, name: 'Copy registration', event_date: '2098-06-12', start_time: '07:00:00', end_time: '09:00:00', positions_total: 3 },
    { name: 'copy registration ', event_date: '2098-06-12', start_time: '07:00:00', positions_total: 3 },
    { name: 'Copy marshal', event_date: '2098-06-12', start_time: '08:00:00', end_time: '12:00:00', positions_total: 4 },
    { name: 'Copy hay bales', event_date: null, completion_month: '2098-05-01', start_time: null, positions_total: 1 },
    { name: 'Copy takedown', event_date: '2098-06-13', start_time: '15:00:00', positions_total: 2 },
  ]);
  function copyAs(id, delay = 0) {
    return ['-Atc', `BEGIN; SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${id}', true);
      SELECT copy_volunteer_shifts('${shifts}'::jsonb);
      SELECT pg_sleep(${delay}); COMMIT;`];
  }

  const refused = sql('patched', copyAs(volunteer));
  expect(refused.status).not.toBe(0);
  expect(refused.stderr).toContain('Only administrators can copy volunteer shifts');

  const run = promisify(execFile);
  const outcomes = await Promise.all([admin, otherAdmin].map((id) =>
    run('docker', sqlArgs('patched', copyAs(id, 0.25)), { timeout: 10000 })
  ));
  const copied = outcomes.map(({ stdout }) => Number(stdout.split('\n').find((line) => /^\d+$/.test(line))));
  expect(copied.sort()).toEqual([0, 3]);

  const rows = sql('patched', ['-Atc', `SELECT
    (SELECT count(*) FROM volunteer_roles WHERE name ILIKE 'copy registration%'),
    (SELECT count(*) FROM volunteer_roles WHERE name = 'Copy takedown'),
    (SELECT count(*) FROM volunteer_roles WHERE id = '00000000-0000-4000-8000-0000000000cf'),
    (SELECT count(*) FROM volunteer_roles WHERE name LIKE 'Copy %' AND created_by = '${volunteer}'),
    (SELECT completion_month FROM volunteer_roles WHERE name = 'Copy hay bales'),
    has_function_privilege('anon', 'public.copy_volunteer_shifts(jsonb)', 'EXECUTE');`]);
  expect(rows.status, rows.stderr).toBe(0);
  expect(rows.stdout.trim()).toBe('1|1|0|0|2098-05-01|f');
});

test('a volunteer needs an emergency contact before taking a shift', () => {
  const volunteer = '00000000-0000-4000-8000-000000000511';
  const role = '00000000-0000-4000-8000-000000000521';
  const fixture = sql('patched', ['-c', `
    INSERT INTO auth.users (id, email) VALUES ('${volunteer}', 'no-contact@example.invalid');
    INSERT INTO volunteer_roles (id, name, event_date, start_time, end_time, positions_total)
    VALUES ('${role}', 'Contact fixture', '2099-04-18', '08:00', '09:00', 2);
  `]);
  expect(fixture.status, fixture.stderr).toBe(0);
  const consent = '{"version":1,"is_minor":false,"signature_name":"Fixture Volunteer"}';
  function confirm(before = '') {
    return sql('patched', ['-qAtc', `BEGIN; ${before} SET LOCAL ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${volunteer}', true);
      SELECT confirm_volunteer_signup('${role}', NULL, '${consent}')->>'created'; COMMIT;`]);
  }
  const blank = confirm(`UPDATE profiles SET emergency_contact_name = ' ', emergency_contact_phone = '555-0100' WHERE id = '${volunteer}';`);
  expect(blank.stderr).toContain('Add an emergency contact before taking a shift');
  const missing = confirm();
  expect(missing.stderr).toContain('Add an emergency contact before taking a shift');
  const seats = sql('patched', ['-Atc', `SELECT count(*) FROM signups WHERE role_id = '${role}'`]);
  expect(seats.stdout.trim()).toBe('0');
  const saved = confirm(`UPDATE profiles SET emergency_contact_name = 'Fixture Contact', emergency_contact_phone = '555-0100' WHERE id = '${volunteer}';`);
  expect(saved.status, saved.stderr).toBe(0);
  expect(saved.stdout.trim().split('\n').at(-1)).toBe('true');
});

test('a volunteer cannot take a shift that is over, but an organizer can still record who helped', () => {
  const volunteer = '00000000-0000-4000-8000-000000000f11';
  const helper = '00000000-0000-4000-8000-000000000f12';
  const id = (n) => `00000000-0000-4000-8000-000000000f2${n}`;
  const today = "(now() AT TIME ZONE 'America/Los_Angeles')::date";
  const consent = '{"version":1,"is_minor":false,"signature_name":"Fixture Volunteer"}';
  const attempt = (label, shift) => `DO $$ BEGIN
      PERFORM public.confirm_volunteer_signup('${shift}', NULL, '${consent}');
      INSERT INTO outcome VALUES ('${label}', 'taken');
    EXCEPTION WHEN raise_exception THEN INSERT INTO outcome VALUES ('${label}', SQLERRM); END $$;`;
  const results = sql('patched', ['-qAtc', `BEGIN;
    INSERT INTO auth.users (id, email) VALUES ('${volunteer}', 'late@example.invalid'), ('${helper}', 'helped@example.invalid');
    UPDATE public.profiles SET emergency_contact_name = 'Fixture Contact', emergency_contact_phone = '555-0100' WHERE id = '${volunteer}';
    INSERT INTO public.volunteer_roles (id, name, event_date, completion_month, start_time, end_time, positions_total) VALUES
      ('${id(1)}', 'Yesterday', ${today} - 1, NULL, '08:00', '09:00', 2),
      ('${id(2)}', 'Runs past midnight', ${today}, NULL, '23:00', '01:00', 2),
      ('${id(3)}', 'No times today', ${today}, NULL, '00:00', '00:00', 2),
      ('${id(4)}', 'Last month', NULL, date_trunc('month', ${today}) - interval '1 month', '00:00', '00:00', 2),
      ('${id(5)}', 'This month', NULL, date_trunc('month', ${today}), '00:00', '00:00', 2),
      ('${id(6)}', 'Any time', NULL, NULL, '00:00', '00:00', 2),
      ('${id(7)}', 'Held before', ${today} + 1, NULL, '08:00', '09:00', 2);
    CREATE TEMP TABLE outcome (label text, result text);
    GRANT ALL ON outcome TO authenticated;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${volunteer}', true);
    ${attempt('yesterday', id(1))}
    ${attempt('past-midnight', id(2))}
    ${attempt('untimed-today', id(3))}
    ${attempt('last-month', id(4))}
    ${attempt('this-month', id(5))}
    ${attempt('any-time', id(6))}
    ${attempt('held', id(7))}
    RESET ROLE;
    UPDATE public.volunteer_roles SET event_date = ${today} - 1 WHERE id = '${id(7)}';
    SET LOCAL ROLE authenticated;
    SELECT 'held-again|' || (public.confirm_volunteer_signup('${id(7)}')->>'created');
    RESET ROLE;
    SELECT set_config('request.jwt.claim.sub', '', true);
    INSERT INTO public.signups (role_id, volunteer_id, status) VALUES ('${id(1)}', '${helper}', 'confirmed');
    SELECT 'recorded|' || count(*) FROM public.signups WHERE role_id = '${id(1)}';
    SELECT label || '|' || result FROM outcome;
    SELECT 'anon|' || has_function_privilege('anon', 'public.confirm_volunteer_signup(uuid,text,jsonb)', 'EXECUTE');
    ROLLBACK;`]);
  expect(results.status, results.stderr).toBe(0);
  const lines = results.stdout.trim().split('\n');
  for (const line of [
    'yesterday|This shift has already happened', 'last-month|This shift has already happened',
    'past-midnight|taken', 'untimed-today|taken', 'this-month|taken', 'any-time|taken', 'held|taken',
    'held-again|false', 'recorded|1', 'anon|false',
  ]) expect(lines).toContain(line);
});

test('a cancellation notice goes to the role leader with admin accounts blind-copied', () => {
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000411', 'cancel-admin@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000412', 'cancel-leader@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000413', 'cancel-volunteer@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '00000000-0000-4000-8000-000000000411';
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE id = '00000000-0000-4000-8000-000000000412';
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, leader_id) VALUES
      ('00000000-0000-4000-8000-000000000421', 'Cancel led fixture', '2027-04-17', 5, '00000000-0000-4000-8000-000000000412'),
      ('00000000-0000-4000-8000-000000000422', 'Cancel unled fixture', '2027-04-18', 5, NULL);
    INSERT INTO public.signups (id, volunteer_id, role_id, status) VALUES
      ('00000000-0000-4000-8000-000000000431', '00000000-0000-4000-8000-000000000413', '00000000-0000-4000-8000-000000000421', 'confirmed'),
      ('00000000-0000-4000-8000-000000000432', '00000000-0000-4000-8000-000000000413', '00000000-0000-4000-8000-000000000422', 'confirmed');
    UPDATE public.signups SET status = 'cancelled' WHERE volunteer_id = '00000000-0000-4000-8000-000000000413';
    WITH notice AS (SELECT public.claim_volunteer_mail('00000000-0000-4000-8000-000000000413', 'cancellation', '00000000-0000-4000-8000-000000000431') AS v)
    SELECT 'led|' || (v -> 'recipients')::text || '|' || (v -> 'blindCopies' ? 'cancel-admin@example.invalid')
      || '|' || (v -> 'blindCopies' ? 'cancel-leader@example.invalid') FROM notice;
    WITH notice AS (SELECT public.claim_volunteer_mail('00000000-0000-4000-8000-000000000413', 'cancellation', '00000000-0000-4000-8000-000000000432') AS v)
    SELECT 'unled|' || (v -> 'recipients')::text || '|' || (v -> 'blindCopies' ? 'cancel-admin@example.invalid') FROM notice;
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n')).toEqual(expect.arrayContaining([
    'led|["cancel-leader@example.invalid"]|true|false', 'unled|[]|true',
  ]));
});

test('public shift names require consent from the adult signup owner', () => {
  const fixture = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const [adult, minor, legacy, shift, secondShift, signup, minorSignup, legacySignup, secondSignup] =
    Array.from({ length: 9 }, (_, index) => fixture(501 + index));
  const names = `public.get_public_shift_names(ARRAY['${shift}', '${secondShift}']::uuid[])`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${adult}', 'adult@example.invalid', '{}'),
      ('${minor}', 'minor@example.invalid', '{}'),
      ('${legacy}', 'legacy@example.invalid', '{}');
    UPDATE public.profiles SET first_name = 'Jamie', last_name = 'Rivera' WHERE id = '${adult}';
    UPDATE public.profiles SET first_name = 'Avery', last_name = 'Ng' WHERE id <> '${adult}';
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total) VALUES
      ('${shift}', 'Name sharing fixture', '2098-04-18', 5),
      ('${secondShift}', 'Second shift fixture', '2098-04-18', 5);
    INSERT INTO public.waivers (volunteer_id, signature_name, waiver_text, declared_minor, age_assessment_date) VALUES
      ('${adult}', 'Adult fixture waiver', 'Fixture', false, CURRENT_DATE),
      ('${minor}', 'Minor fixture waiver', 'Fixture', true, CURRENT_DATE),
      ('${legacy}', 'Legacy fixture waiver', 'Fixture', NULL, NULL);
    INSERT INTO public.signups (id, volunteer_id, role_id) VALUES
      ('${signup}', '${adult}', '${shift}'),
      ('${minorSignup}', '${minor}', '${shift}'),
      ('${legacySignup}', '${legacy}', '${shift}'),
      ('${secondSignup}', '${adult}', '${secondShift}');

    SELECT 'private-table|' || has_table_privilege('anon', 'public.shift_name_shares', 'SELECT');
    SELECT 'private-view|' || has_table_privilege('anon', 'public.shift_name_sharing_candidates', 'SELECT');
    SELECT 'private-rpc|' || has_function_privilege('anon', 'public.get_my_shift_name_sharing()', 'EXECUTE')
      || '|' || has_function_privilege('anon', 'public.set_my_shift_name_sharing(uuid,boolean)', 'EXECUTE');
    SET LOCAL ROLE anon;
    SELECT 'default-hidden|' || count(*) FROM ${names};

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${minor}', true);
    SELECT 'minor-hidden|' || count(*) FROM public.get_my_shift_name_sharing();
    DO $$
    BEGIN
      PERFORM public.set_my_shift_name_sharing('${signup}', true);
      RAISE EXCEPTION 'Someone else can publish this signup';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END $$;
    DO $$
    BEGIN
      PERFORM public.set_my_shift_name_sharing('${minorSignup}', true);
      RAISE EXCEPTION 'A minor can publish their name';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END $$;
    SELECT set_config('request.jwt.claim.sub', '${legacy}', true);
    SELECT 'legacy-hidden|' || count(*) FROM public.get_my_shift_name_sharing();

    SELECT set_config('request.jwt.claim.sub', '${adult}', true);
    SELECT 'preview|' || display_name || '|' || shared FROM public.get_my_shift_name_sharing() WHERE signup_id = '${signup}';
    SELECT public.set_my_shift_name_sharing('${signup}', true);
    SET LOCAL ROLE anon;
    SELECT 'display|' || role_id || '|' || display_name FROM ${names};
    SELECT 'oversized|' || count(*) FROM public.get_public_shift_names(array_fill('${shift}'::uuid, ARRAY[101]));

    SET LOCAL ROLE authenticated;
    SELECT public.set_my_shift_name_sharing('${signup}', false);
    SET LOCAL ROLE anon;
    SELECT 'withdrawn|' || count(*) FROM ${names};
    SET LOCAL ROLE authenticated;
    SELECT public.set_my_shift_name_sharing('${signup}', true);
    RESET ROLE;
    SELECT set_config('request.jwt.claim.sub', '', true);
    UPDATE public.volunteer_roles SET event_date = '2001-01-01' WHERE id = '${shift}';
    SET LOCAL ROLE anon;
    SELECT 'past|' || count(*) FROM ${names};
    RESET ROLE;
    UPDATE public.volunteer_roles SET event_date = '2098-04-18' WHERE id = '${shift}';
    UPDATE public.volunteer_season SET active_year = 2099;
    SET LOCAL ROLE anon;
    SELECT 'archived|' || count(*) FROM ${names};
    RESET ROLE;
    UPDATE public.volunteer_season SET active_year = NULL;
    UPDATE public.signups SET status = 'cancelled' WHERE id = '${signup}';
    UPDATE public.signups SET status = 'confirmed' WHERE id = '${signup}';
    SET LOCAL ROLE anon;
    SELECT 'rebooked|' || count(*) FROM ${names};
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${adult}', true);
    SELECT public.set_my_shift_name_sharing('${signup}', true);
    RESET ROLE;
    INSERT INTO public.waivers (volunteer_id, signature_name, waiver_text, declared_minor, age_assessment_date, agreed_at)
      VALUES ('${adult}', 'Replacement fixture waiver', 'Fixture', true, CURRENT_DATE, now() + interval '1 second');
    SET LOCAL ROLE anon;
    SELECT 'replacement-waiver|' || count(*) FROM ${names};
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  const lines = results.stdout.trim().split('\n');
  expect(lines).toEqual(expect.arrayContaining([
    'private-table|false', 'private-view|false', 'private-rpc|false|false', 'default-hidden|0',
    'minor-hidden|0', 'legacy-hidden|0', 'preview|Jamie R.|false', `display|${shift}|Jamie R.`, 'oversized|0',
    'withdrawn|0', 'past|0', 'archived|0', 'rebooked|0', 'replacement-waiver|0',
  ]));
  expect(lines.filter((line) => line.startsWith('display|'))).toEqual([`display|${shift}|Jamie R.`]);
});

test('a shift leader is public and the roster is limited to that shift staff', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const [admin, robin, nia, jamie, sam, hidden, domainShift, directShift, hiddenShift, domain, signup] =
    ['601', '602', '603', '604', '605', '606', '611', '612', '613', '621', '631'].map(id);
  const asked = `ARRAY['${domainShift}', '${directShift}', '${hiddenShift}']::uuid[]`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'roster-admin@example.invalid', '{}'),
      ('${robin}', 'roster-robin@example.invalid', '{}'),
      ('${nia}', 'roster-nia@example.invalid', '{}'),
      ('${jamie}', 'roster-jamie@example.invalid', '{}'),
      ('${sam}', 'roster-sam@example.invalid', '{}'),
      ('${hidden}', 'roster-hidden@example.invalid', '{}');
    UPDATE public.profiles SET first_name = 'Robin', last_name = 'Cho', role = 'volunteer_leader' WHERE id = '${robin}';
    UPDATE public.profiles SET first_name = 'Nia', last_name = 'Cole', role = 'volunteer_leader' WHERE id = '${nia}';
    UPDATE public.profiles SET first_name = 'Jamie', last_name = 'Rivera' WHERE id = '${jamie}';
    UPDATE public.profiles SET first_name = 'Sam', last_name = 'Patel' WHERE id = '${sam}';
    UPDATE public.profiles SET first_name = 'pat@example.invalid', last_name = 'Hidden' WHERE id = '${hidden}';
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.volunteer_leader_domains (id, name, leader_id) VALUES
      ('${domain}', 'Roster fixture team', '${robin}');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, domain_id, leader_id) VALUES
      ('${domainShift}', 'Domain roster fixture', '2099-04-17', 2, '${domain}', '${sam}'),
      ('${directShift}', 'Direct roster fixture', '2099-04-17', 2, NULL, '${sam}'),
      ('${hiddenShift}', 'Hidden roster fixture', '2099-04-17', 2, NULL, '${hidden}');
    INSERT INTO public.signups (id, volunteer_id, role_id, status) VALUES
      ('${signup}', '${jamie}', '${domainShift}', 'confirmed');

    SELECT 'anon-leaders|' || has_function_privilege('anon', 'public.get_public_shift_leaders(uuid[])', 'EXECUTE');
    SELECT 'anon-roster|' || has_function_privilege('anon', 'public.get_staff_shift_roster(uuid[])', 'EXECUTE');
    SELECT 'auth-roster|' || has_function_privilege('authenticated', 'public.get_staff_shift_roster(uuid[])', 'EXECUTE');
    SET LOCAL ROLE anon;
    SELECT 'leader|' || role_id || '|' || display_name
      FROM public.get_public_shift_leaders(${asked});
    SELECT 'oversized|' || count(*) FROM public.get_public_shift_leaders(array_fill('${domainShift}'::uuid, ARRAY[101]));

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${jamie}', true);
    SELECT 'volunteer-roster|' || count(*) FROM public.get_staff_shift_roster(${asked});
    SELECT set_config('request.jwt.claim.sub', '${nia}', true);
    SELECT 'other-roster|' || count(*) FROM public.get_staff_shift_roster(${asked});
    SELECT set_config('request.jwt.claim.sub', '${robin}', true);
    SELECT 'domain-roster|' || display_name FROM public.get_staff_shift_roster(ARRAY['${domainShift}']::uuid[]);
    SELECT set_config('request.jwt.claim.sub', '${sam}', true);
    SELECT 'direct-roster|' || display_name FROM public.get_staff_shift_roster(ARRAY['${domainShift}']::uuid[]);
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    SELECT 'admin-roster|' || display_name FROM public.get_staff_shift_roster(ARRAY['${domainShift}']::uuid[]);
    RESET ROLE;
    UPDATE public.signups SET status = 'cancelled' WHERE id = '${signup}';
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    SELECT 'cancelled-roster|' || count(*) FROM public.get_staff_shift_roster(${asked});
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  const lines = results.stdout.trim().split('\n');
  expect(lines).toEqual(expect.arrayContaining([
    'anon-leaders|true', 'anon-roster|false', 'auth-roster|true',
    `leader|${domainShift}|Robin Cho`, `leader|${directShift}|Sam Patel`, 'oversized|0',
    'volunteer-roster|0', 'other-roster|0', 'domain-roster|Jamie Rivera',
    'direct-roster|Jamie Rivera', 'admin-roster|Jamie Rivera', 'cancelled-roster|0',
  ]));
  expect(lines.filter((line) => line.startsWith('leader|'))).toHaveLength(2);
  expect(lines.some((line) => line.includes('@'))).toBe(false);
});

test('every public table has row-level security and the summary run log is closed to app roles', () => {
  const results = sql('fresh', ['-qAtc', `
    SELECT 'unprotected|' || coalesce(string_agg(c.relname, ',' ORDER BY c.relname), '')
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity;
    SELECT 'summary-runs|' || has_table_privilege('anon', 'public.admin_daily_summary_runs', 'SELECT')
      || '|' || has_table_privilege('authenticated', 'public.admin_daily_summary_runs', 'DELETE');
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n')).toEqual(['unprotected|', 'summary-runs|false|false']);
});

test('delivery alerts report missed mail once a day and stay closed to app roles', () => {
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO public.email_digest_settings (id, admin_daily_volunteer_summary_enabled, nica_coach_daily_digest_enabled, shift_reminders_enabled)
    VALUES (1, true, true, false)
    ON CONFLICT (id) DO UPDATE SET admin_daily_volunteer_summary_enabled = true, nica_coach_daily_digest_enabled = true, shift_reminders_enabled = false;
    INSERT INTO public.nica_coaches (email, first_name, last_name, team_club_affiliation_id, email_end_date)
    SELECT 'coach-alert@example.invalid', 'Coach', 'Fixture', id, DATE '2026-12-31' FROM public.team_club_affiliations ORDER BY sort_order LIMIT 1;
    INSERT INTO public.kids_clinic_signups (parent_first_name, parent_last_name, parent_email, child_name, child_gender, child_age, waiver_version, waiver_consent, clinic_year, created_at)
    VALUES ('Pat', 'Parent', 'parent-alert@example.invalid', 'Kid Fixture', 'Prefer not to say', 8, 'fixture', true, 2027, TIMESTAMPTZ '2026-12-08 18:00:00+00');
    SELECT 'early|' || coalesce(string_agg(alert_key, ',' ORDER BY alert_key), '')
      FROM public.delivery_health_problems(TIMESTAMPTZ '2026-12-08 17:00:00+00');
    SELECT 'late|' || string_agg(alert_key, ',' ORDER BY alert_key)
      FROM public.delivery_health_problems(TIMESTAMPTZ '2026-12-08 19:00:00+00');
    SELECT 'first-claim|' || count(*) FROM public.claim_delivery_alerts(TIMESTAMPTZ '2026-12-08 19:00:00+00');
    SELECT 'second-claim|' || count(*) FROM public.claim_delivery_alerts(TIMESTAMPTZ '2026-12-08 20:00:00+00');
    SELECT public.release_delivery_alerts(ARRAY['daily-summary'], TIMESTAMPTZ '2026-12-08 20:00:00+00');
    SELECT 'after-release|' || string_agg(alert_key, ',') FROM public.claim_delivery_alerts(TIMESTAMPTZ '2026-12-08 21:00:00+00');
    INSERT INTO public.admin_daily_summary_runs (summary_date, status, sent_at) VALUES (DATE '2026-12-07', 'sent', TIMESTAMPTZ '2026-12-08 16:00:00+00');
    UPDATE public.kids_clinic_signups SET confirmation_email_sent_at = now() WHERE parent_email = 'parent-alert@example.invalid';
    SELECT 'fixed|' || string_agg(alert_key, ',' ORDER BY alert_key)
      FROM public.delivery_health_problems(TIMESTAMPTZ '2026-12-08 19:00:00+00');
    CREATE SCHEMA cron;
    CREATE TABLE cron.job (jobid bigint PRIMARY KEY, jobname text, active boolean);
    CREATE TABLE cron.job_run_details (jobid bigint, status text, start_time timestamptz);
    SELECT 'no-job|' || string_agg(alert_key, ',' ORDER BY alert_key)
      FROM public.delivery_health_problems(TIMESTAMPTZ '2026-12-08 19:00:00+00');
    INSERT INTO cron.job VALUES (1, 'daily-admin-summary-email', true);
    INSERT INTO cron.job_run_details VALUES (1, 'succeeded', now() - interval '2 hours'), (1, 'failed', now() - interval '1 hour');
    SELECT 'failed-run|' || string_agg(summary, ',') FROM public.delivery_health_problems(TIMESTAMPTZ '2026-12-08 19:00:00+00') WHERE alert_key LIKE 'scheduler-%';
    INSERT INTO cron.job_run_details VALUES (1, 'succeeded', now());
    SELECT 'healthy-job|' || count(*) FROM public.delivery_health_problems(TIMESTAMPTZ '2026-12-08 19:00:00+00') WHERE alert_key LIKE 'scheduler-%';
    SELECT 'grants|' || has_function_privilege('anon', 'public.claim_delivery_alerts(timestamptz)', 'EXECUTE')
      || '|' || has_function_privilege('authenticated', 'public.delivery_health_problems(timestamptz)', 'EXECUTE')
      || '|' || has_table_privilege('authenticated', 'public.delivery_alert_sends', 'SELECT');
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  const lines = results.stdout.trim().split('\n').filter(Boolean);
  expect(lines).toEqual([
    'early|',
    'late|clinic-confirmations,daily-summary,nica-digest',
    'first-claim|3',
    'second-claim|0',
    '',
    'after-release|daily-summary',
    'fixed|nica-digest',
    'no-job|nica-digest,scheduler-daily-admin-summary-email',
    'failed-run|The latest run of the daily-admin-summary-email scheduler job failed.',
    'healthy-job|0',
    'grants|false|false|false',
  ].filter(Boolean));
});

test('shift admin notes are readable and writable by administrators only', () => {
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000191', 'note-admin@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000192', 'note-leader@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000193', 'note-volunteer@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE email = 'note-admin@example.invalid';
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE email = 'note-leader@example.invalid';
    INSERT INTO public.volunteer_roles (id, name, positions_total) VALUES ('00000000-0000-4000-8000-000000000194', 'Note fixture', 1);
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000191', true);
    INSERT INTO public.volunteer_role_admin_notes (role_id, note) VALUES ('00000000-0000-4000-8000-000000000194', 'Worked with the fixture engineer');
    SELECT 'admin|' || count(*) FROM public.volunteer_role_admin_notes;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000192', true);
    SELECT 'leader|' || count(*) FROM public.volunteer_role_admin_notes;
    WITH changed AS (UPDATE public.volunteer_role_admin_notes SET note = 'changed' RETURNING 1) SELECT 'leader-update|' || count(*) FROM changed;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000193', true);
    SELECT 'volunteer|' || count(*) FROM public.volunteer_role_admin_notes;
    RESET ROLE;
    SELECT 'anon|' || has_table_privilege('anon', 'public.volunteer_role_admin_notes', 'SELECT');
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'admin|1', 'leader|0', 'leader-update|0', 'volunteer|0', 'anon|false',
  ]);
});

test('teammate shifts show only the signed-in volunteer’s team and opted-in adult names', () => {
  const fixture = (n) => `00000000-0000-4000-8000-000000000${n}`;
  const [viewer, teammate, privateMate, outsider, minor, shift, signup, otherTeam] =
    Array.from({ length: 8 }, (_, i) => fixture(601 + i));
  const result = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO public.team_club_affiliations (id, name) VALUES ('${otherTeam}', 'Fixture Other Team');
    INSERT INTO auth.users (id, email) VALUES
      ('${viewer}', 'team-viewer@example.invalid'),
      ('${teammate}', 'team-shared@example.invalid'),
      ('${privateMate}', 'team-private@example.invalid'),
      ('${outsider}', 'team-outside@example.invalid'),
      ('${minor}', 'team-minor@example.invalid');
    UPDATE public.profiles SET
      team_club_affiliation_id = (SELECT id FROM public.team_club_affiliations WHERE name = 'Berkeley Bicycle Club'),
      first_name = 'Fixture', last_name = 'Volunteer'
    WHERE id IN ('${viewer}', '${teammate}', '${privateMate}', '${outsider}', '${minor}');
    UPDATE public.profiles SET team_club_affiliation_id = '${otherTeam}' WHERE id = '${outsider}';
    INSERT INTO public.volunteer_roles (id, name, event_date, start_time, end_time, positions_total)
      VALUES ('${shift}', 'Finish line fixture', '2098-04-18', '08:00', '10:00', 6);
    INSERT INTO public.waivers (volunteer_id, signature_name, waiver_text, declared_minor, age_assessment_date)
      SELECT id, 'Fixture waiver', 'Fixture', id = '${minor}', CURRENT_DATE
      FROM public.profiles WHERE id IN ('${viewer}', '${teammate}', '${privateMate}', '${outsider}', '${minor}');
    INSERT INTO public.signups (id, volunteer_id, role_id)
      VALUES ('${signup}', '${teammate}', '${shift}');
    INSERT INTO public.signups (volunteer_id, role_id)
      SELECT id, '${shift}' FROM public.profiles WHERE id IN ('${viewer}', '${privateMate}', '${outsider}', '${minor}');
    INSERT INTO public.shift_name_shares (signup_id, waiver_id, display_name)
      SELECT s.id, w.id, CASE s.volunteer_id
        WHEN '${teammate}' THEN 'Jamie R.'
        WHEN '${outsider}' THEN 'Outside T.'
        WHEN '${minor}' THEN 'Minor T.'
        ELSE 'Viewer T.' END
      FROM public.signups s JOIN public.waivers w ON w.volunteer_id = s.volunteer_id
      WHERE s.role_id = '${shift}' AND s.volunteer_id <> '${privateMate}';

    SELECT 'anonymous|' || has_function_privilege('anon', 'public.get_my_teammate_shifts()', 'EXECUTE');
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${viewer}', true);
    SELECT 'visible|' || team_name || '|' || (shifts->0->>'name') || '|' || (shifts->0->>'start_time')
      || '|' || (shifts->0->'names')::text FROM public.get_my_teammate_shifts();

    SELECT set_config('request.jwt.claim.sub', '${teammate}', true);
    SELECT public.set_my_shift_name_sharing('${signup}', false);
    SELECT set_config('request.jwt.claim.sub', '${viewer}', true);
    SELECT 'withdrawn|' || jsonb_array_length(shifts) FROM public.get_my_teammate_shifts();
    RESET ROLE;

    UPDATE public.profiles SET team_club_affiliation_id = NULL WHERE id = '${viewer}';
    SET LOCAL ROLE authenticated;
    SELECT 'no-team|' || count(*) FROM public.get_my_teammate_shifts();
    RESET ROLE;

    UPDATE public.profiles SET team_club_affiliation_id =
      (SELECT id FROM public.team_club_affiliations WHERE name = 'N/A') WHERE id = '${viewer}';
    SET LOCAL ROLE authenticated;
    SELECT 'not-applicable|' || count(*) FROM public.get_my_teammate_shifts();
    ROLLBACK;
  `]);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout.trim().split('\n')).toEqual(expect.arrayContaining([
    'anonymous|false',
    'visible|Berkeley Bicycle Club|Finish line fixture|08:00:00|["Jamie R."]',
    'withdrawn|0',
    'no-team|0',
    'not-applicable|0',
  ]));
});

test('race meeting points are public to read and editable by leaders and administrators only', () => {
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000201', 'mp-admin@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000202', 'mp-leader@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000203', 'mp-volunteer@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE email = 'mp-admin@example.invalid';
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE email = 'mp-leader@example.invalid';
    SET LOCAL ROLE anon;
    SELECT 'anon-read|' || string_agg(race || '=' || place, ',' ORDER BY race) FROM public.race_meeting_points;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000203', true);
    WITH changed AS (UPDATE public.race_meeting_points SET address = 'volunteer edit' RETURNING 1) SELECT 'volunteer|' || count(*) FROM changed;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000202', true);
    WITH changed AS (UPDATE public.race_meeting_points SET address = '1 Hearst Ave' WHERE race = 'bsc' RETURNING 1) SELECT 'leader|' || count(*) FROM changed;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000201', true);
    WITH changed AS (UPDATE public.race_meeting_points SET place = 'Registration tent' WHERE race = 'bhrr' RETURNING 1) SELECT 'admin|' || count(*) FROM changed;
    RESET ROLE;
    SELECT 'grants|' || has_table_privilege('authenticated', 'public.race_meeting_points', 'INSERT')
      || '|' || has_table_privilege('authenticated', 'public.race_meeting_points', 'DELETE')
      || '|' || has_table_privilege('anon', 'public.race_meeting_points', 'UPDATE');
    SELECT 'after|' || string_agg(race || '=' || place || '/' || coalesce(address, ''), ',' ORDER BY race) FROM public.race_meeting_points;
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'anon-read|bhrr=Registration, Orinda BART parking lot,bsc=Registration, Ohlone Park at McGee',
    'volunteer|0',
    'leader|1',
    'admin|1',
    'grants|false|false|false',
    'after|bhrr=Registration tent/,bsc=Registration, Ohlone Park at McGee/1 Hearst Ave',
  ]);
});

test('adding events moves every existing shift, team and meeting point into Berkeley Omnium unchanged', () => {
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const eventsMigration = '20261210120000_add_events.sql';
  bootstrap('upgrade_events');
  for (const patch of baselinePatches) apply('upgrade_events', patch);
  for (const file of migrations.filter((file) => file < eventsMigration)) {
    apply('upgrade_events', `${migrationDirectory}/${file}`);
  }
  const seed = sql('upgrade_events', ['-c', `
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000a01', 'upgrade-leader@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000a02', 'upgrade-volunteer@example.invalid', '{}');
    INSERT INTO public.volunteer_leader_domains (id, name, leader_id) VALUES
      ('00000000-0000-4000-8000-000000000a11', 'Upgrade team', '00000000-0000-4000-8000-000000000a01');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, domain_id) VALUES
      ('00000000-0000-4000-8000-000000000a21', 'Upgrade shift', '2099-04-18', 2, '00000000-0000-4000-8000-000000000a11'),
      ('00000000-0000-4000-8000-000000000a22', 'Upgrade flexible shift', NULL, 1, NULL);
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES
      ('00000000-0000-4000-8000-000000000a02', '00000000-0000-4000-8000-000000000a21', 'confirmed');
  `]);
  expect(seed.status, seed.stderr).toBe(0);
  const snapshot = `SELECT
    (SELECT md5(string_agg(concat_ws('/', id, name, event_date, positions_total, domain_id, leader_id), ',' ORDER BY id)) FROM public.volunteer_roles),
    (SELECT md5(string_agg(concat_ws('/', id, name, leader_id), ',' ORDER BY id)) FROM public.volunteer_leader_domains),
    (SELECT md5(string_agg(concat_ws('/', id, volunteer_id, role_id, status), ',' ORDER BY id)) FROM public.signups),
    (SELECT md5(string_agg(concat_ws('/', race, place, address), ',' ORDER BY race)) FROM public.race_meeting_points)`;
  const before = sql('upgrade_events', ['-Atc', snapshot]);
  expect(before.status, before.stderr).toBe(0);

  apply('upgrade_events', `${migrationDirectory}/${eventsMigration}`);

  const after = sql('upgrade_events', ['-Atc', snapshot]);
  expect(after.stdout).toBe(before.stdout);
  const placed = sql('upgrade_events', ['-Atc', `SELECT
    (SELECT count(*) FROM public.volunteer_roles WHERE event_id <> '${omnium}'),
    (SELECT count(*) FROM public.volunteer_leader_domains WHERE event_id <> '${omnium}'),
    (SELECT count(*) FROM public.race_meeting_points WHERE event_id <> '${omnium}'),
    (SELECT count(*) FROM public.volunteer_roles),
    (SELECT string_agg(slug || '/' || status, ',') FROM public.events)`]);
  expect(placed.status, placed.stderr).toBe(0);
  expect(placed.stdout.trim()).toBe('0|0|0|2|berkeley-omnium/live');
});

test('an event owner manages only their own event, and everyone else keeps today’s access', () => {
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const [admin, owner, leader, volunteer, outsider, clubEvent, otherEvent, clubShift, omniumShift, clubTeam,
    clubSignup, omniumSignup] = ['b01', 'b02', 'b03', 'b04', 'b05', 'b11', 'b12', 'b21', 'b22', 'b31', 'b41', 'b42'].map(id);
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'ev-admin@example.invalid', '{}'),
      ('${owner}', 'ev-owner@example.invalid', '{}'),
      ('${leader}', 'ev-leader@example.invalid', '{}'),
      ('${volunteer}', 'ev-volunteer@example.invalid', '{}'),
      ('${outsider}', 'ev-outsider@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE id = '${leader}';
    -- Hosted Supabase grants these table privileges to authenticated; policies do the limiting.
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.volunteer_roles, public.volunteer_leader_domains, public.signups TO authenticated;
    INSERT INTO public.events (id, slug, name, status) VALUES
      ('${clubEvent}', 'club-crit', 'Club Crit', 'draft'),
      ('${otherEvent}', 'other-race', 'Other Race', 'draft');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}');
    INSERT INTO public.volunteer_leader_domains (id, name, event_id) VALUES ('${clubTeam}', 'Club team', '${clubEvent}');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, event_id, leader_id) VALUES
      ('${clubShift}', 'Club shift', '2099-05-01', 2, '${clubEvent}', '${leader}');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total) VALUES
      ('${omniumShift}', 'Omnium shift', '2099-04-18', 2);
    INSERT INTO public.signups (id, volunteer_id, role_id, status) VALUES
      ('${clubSignup}', '${volunteer}', '${clubShift}', 'confirmed'),
      ('${omniumSignup}', '${outsider}', '${omniumShift}', 'confirmed');

    SELECT 'default-event|' || (event_id = '${omnium}') FROM public.volunteer_roles WHERE id = '${omniumShift}';

    SET LOCAL ROLE anon;
    SELECT 'anon-events|' || string_agg(slug, ',' ORDER BY slug) FROM public.events;

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    SELECT 'owner-events|' || string_agg(slug, ',' ORDER BY slug) FROM public.events;
    SELECT 'owner-ownerships|' || count(*) FROM public.event_owners;
    WITH changed AS (UPDATE public.volunteer_roles SET positions_total = 3 WHERE id = '${clubShift}' RETURNING 1)
      SELECT 'owner-edit-own-shift|' || count(*) FROM changed;
    WITH changed AS (UPDATE public.volunteer_roles SET positions_total = 9 WHERE id = '${omniumShift}' RETURNING 1)
      SELECT 'owner-edit-omnium-shift|' || count(*) FROM changed;
    WITH changed AS (UPDATE public.volunteer_leader_domains SET name = 'Club team renamed' WHERE id = '${clubTeam}' RETURNING 1)
      SELECT 'owner-edit-own-team|' || count(*) FROM changed;
    WITH changed AS (UPDATE public.race_meeting_points SET address = 'owner edit' RETURNING 1)
      SELECT 'owner-edit-omnium-meeting-points|' || count(*) FROM changed;
    WITH added AS (INSERT INTO public.volunteer_roles (name, positions_total, event_id)
      VALUES ('Owner shift', 1, '${clubEvent}') RETURNING 1) SELECT 'owner-add-own-shift|' || count(*) FROM added;
    SELECT 'owner-signups|' || string_agg(id::text, ',' ORDER BY id) FROM public.signups;
    SELECT 'owner-profiles|' || string_agg(email, ',' ORDER BY email) FROM public.profiles;
    DO $$ BEGIN
      BEGIN INSERT INTO public.volunteer_roles (name, positions_total) VALUES ('Sneaky Omnium shift', 1); EXCEPTION WHEN insufficient_privilege THEN RETURN; END;
      RAISE EXCEPTION 'owner-add-omnium-shift was allowed';
    END $$;
    SELECT 'owner-add-omnium-shift|refused';
    DO $$ BEGIN
      BEGIN UPDATE public.volunteer_roles SET event_id = '${otherEvent}' WHERE id = '${clubShift}'; EXCEPTION WHEN insufficient_privilege THEN RETURN; END;
      RAISE EXCEPTION 'owner-move-shift was allowed';
    END $$;
    SELECT 'owner-move-shift|refused';
    DO $$ BEGIN
      BEGIN INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${otherEvent}', '${owner}'); EXCEPTION WHEN insufficient_privilege THEN RETURN; END;
      RAISE EXCEPTION 'owner-self-add was allowed';
    END $$;
    SELECT 'owner-self-add|refused';
    WITH changed AS (UPDATE public.events SET name = 'Renamed' RETURNING 1) SELECT 'owner-rename-event|' || count(*) FROM changed;

    SELECT set_config('request.jwt.claim.sub', '${outsider}', true);
    SELECT 'volunteer-events|' || string_agg(slug, ',' ORDER BY slug) FROM public.events;
    SELECT 'volunteer-signups|' || string_agg(id::text, ',' ORDER BY id) FROM public.signups;
    WITH changed AS (UPDATE public.volunteer_roles SET positions_total = 5 RETURNING 1) SELECT 'volunteer-edit|' || count(*) FROM changed;

    SELECT set_config('request.jwt.claim.sub', '${leader}', true);
    WITH changed AS (UPDATE public.volunteer_roles SET positions_total = 4 WHERE id = '${clubShift}' RETURNING 1)
      SELECT 'leader-edit-led-shift|' || count(*) FROM changed;

    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    SELECT 'admin-events|' || string_agg(slug, ',' ORDER BY slug) FROM public.events;
    WITH changed AS (UPDATE public.volunteer_roles SET positions_total = positions_total WHERE id IN ('${clubShift}', '${omniumShift}') RETURNING 1)
      SELECT 'admin-edit|' || count(*) FROM changed;
    SELECT 'admin-signups|' || count(*) FROM public.signups WHERE id IN ('${clubSignup}', '${omniumSignup}');
    RESET ROLE;
    SELECT 'grants|' || has_function_privilege('anon', 'public.is_event_owner(uuid)', 'EXECUTE')
      || '|' || has_function_privilege('anon', 'public.can_manage_event(uuid)', 'EXECUTE')
      || '|' || has_table_privilege('anon', 'public.event_owners', 'SELECT')
      || '|' || has_table_privilege('anon', 'public.events', 'INSERT');
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'default-event|true',
    'anon-events|berkeley-omnium',
    'owner-events|berkeley-omnium,club-crit',
    'owner-ownerships|1',
    'owner-edit-own-shift|1',
    'owner-edit-omnium-shift|0',
    'owner-edit-own-team|1',
    'owner-edit-omnium-meeting-points|0',
    'owner-add-own-shift|1',
    `owner-signups|${clubSignup}`,
    'owner-profiles|ev-leader@example.invalid,ev-owner@example.invalid,ev-volunteer@example.invalid',
    'owner-add-omnium-shift|refused',
    'owner-move-shift|refused',
    'owner-self-add|refused',
    'owner-rename-event|0',
    'volunteer-events|berkeley-omnium',
    `volunteer-signups|${omniumSignup}`,
    'volunteer-edit|0',
    'leader-edit-led-shift|1',
    'admin-events|berkeley-omnium,club-crit,other-race',
    'admin-edit|2',
    'admin-signups|2',
    'grants|false|false|false|false',
  ]);
});

test('a second event gets its own waiver and season without changing Berkeley Omnium', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const [owner, volunteer, clubEvent, clubShift, oldClubShift, omniumShift] =
    ['c01', 'c02', 'c11', 'c21', 'c22', 'c23'].map(id);
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.volunteer_roles, public.signups, public.waiver_settings, public.waivers TO authenticated;
    GRANT SELECT ON public.volunteer_roles TO anon;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${owner}', 'ws-owner@example.invalid', '{}'),
      ('${volunteer}', 'ws-volunteer@example.invalid', '{}'),
      ('00000000-0000-4000-8000-000000000c03', 'ws-admin@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE email = 'ws-admin@example.invalid';
    UPDATE public.volunteer_season SET active_year = 2099 WHERE id = 1;
    SELECT 'omnium-rows|' || (SELECT string_agg(id || '/' || (event_id = 'b0000000-0000-4000-8000-000000000001'), ',') FROM public.waiver_settings)
      || '|' || (SELECT string_agg(id || '/' || (event_id = 'b0000000-0000-4000-8000-000000000001'), ',') FROM public.volunteer_season);
    INSERT INTO public.events (id, slug, name, status) VALUES ('${clubEvent}', 'club-crit-ws', 'Club Crit', 'live');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}');
    INSERT INTO public.waiver_settings (event_id, waiver_text, version)
      SELECT '${clubEvent}', 'Club waiver', version FROM public.waiver_settings WHERE id = 1;
    INSERT INTO public.volunteer_season (event_id, active_year) VALUES ('${clubEvent}', 2098);
    SELECT 'new-ids|' || (SELECT id FROM public.waiver_settings WHERE event_id = '${clubEvent}')
      || '|' || (SELECT id FROM public.volunteer_season WHERE event_id = '${clubEvent}');
    SELECT 'app-waiver-read|' || count(*) || '|' || bool_and(event_id = 'b0000000-0000-4000-8000-000000000001')
      FROM public.waiver_settings WHERE id = 1;
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, event_id) VALUES
      ('${clubShift}', 'Club 2098 shift', '2098-06-01', 2, '${clubEvent}'),
      ('${oldClubShift}', 'Club 2097 shift', '2097-06-01', 2, '${clubEvent}');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total) VALUES
      ('${omniumShift}', 'Omnium 2098 shift', '2098-06-01', 2);

    SET LOCAL ROLE anon;
    SELECT 'anon-shifts|' || string_agg(name, ',' ORDER BY name) FROM public.volunteer_roles
      WHERE id IN ('${clubShift}', '${oldClubShift}', '${omniumShift}');
    RESET ROLE;

    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES ('${volunteer}', '${clubShift}', 'confirmed');
    SELECT 'club-current-signup|ok';
    DO $$ BEGIN
      BEGIN
        INSERT INTO public.signups (volunteer_id, role_id, status) VALUES ('${volunteer}', '${omniumShift}', 'confirmed');
      EXCEPTION WHEN raise_exception THEN RETURN; END;
      RAISE EXCEPTION 'Omnium archived signup was allowed';
    END $$;
    SELECT 'omnium-archived-signup|refused';

    INSERT INTO public.waivers (volunteer_id, signature_name, waiver_version, waiver_text, declared_minor, age_assessment_date, event_id)
      SELECT '${volunteer}', 'Wes Volunteer', version, 'Club waiver', false, '2000-01-01', '${clubEvent}'
      FROM public.waiver_settings WHERE id = 1;
    SELECT 'club-waiver-counts-for-omnium|' || public.has_applicable_waiver('${volunteer}', '2098-06-01');
    INSERT INTO public.waivers (volunteer_id, signature_name, waiver_version, waiver_text, declared_minor, age_assessment_date)
      SELECT '${volunteer}', 'Wes Volunteer', version, waiver_text, false, '2000-01-01'
      FROM public.waiver_settings WHERE id = 1;
    SELECT 'omnium-waiver-counts|' || public.has_applicable_waiver('${volunteer}', '2098-06-01');

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    WITH changed AS (UPDATE public.waiver_settings SET waiver_text = 'Club waiver v2' RETURNING event_id)
      SELECT 'owner-waiver-edit|' || count(*) || '|' || bool_and(event_id = '${clubEvent}') FROM changed;
    WITH changed AS (UPDATE public.volunteer_season SET active_year = 2097 RETURNING event_id)
      SELECT 'owner-season-edit|' || count(*) || '|' || bool_and(event_id = '${clubEvent}') FROM changed;
    SELECT 'owner-waivers|' || count(*) || '|' || bool_and(event_id = '${clubEvent}') FROM public.waivers;
    RESET ROLE;
    SELECT 'omnium-unchanged|' || (SELECT active_year FROM public.volunteer_season WHERE id = 1)
      || '|' || (SELECT waiver_text <> 'Club waiver v2' FROM public.waiver_settings WHERE id = 1);
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000c03', true);
    SELECT 'preview-counts-omnium-only|' || archived_shifts FROM public.preview_volunteer_season(2099);
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  const lines = results.stdout.trim().split('\n').filter((line) => line.includes('|'));
  expect(lines[0]).toBe('omnium-rows|1/true|1/true');
  expect(lines[1]).toBe('new-ids|2|2');
  expect(lines.slice(2)).toEqual([
    'app-waiver-read|1|true',
    'anon-shifts|Club 2098 shift',
    'club-current-signup|ok',
    'omnium-archived-signup|refused',
    'club-waiver-counts-for-omnium|false',
    'omnium-waiver-counts|true',
    'owner-waiver-edit|1|true',
    'owner-season-edit|1|true',
    'owner-waivers|1|true',
    'omnium-unchanged|2099|true',
    'preview-counts-omnium-only|1',
  ]);
});

test('per-event waiver and season settings keep existing waivers and settings in Berkeley Omnium', () => {
  const migration = '20261210130000_add_event_waiver_and_season.sql';
  bootstrap('upgrade_waivers');
  for (const patch of baselinePatches) apply('upgrade_waivers', patch);
  for (const file of migrations.filter((file) => file < migration)) apply('upgrade_waivers', `${migrationDirectory}/${file}`);
  const seed = sql('upgrade_waivers', ['-c', `
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('00000000-0000-4000-8000-000000000d01', 'upgrade-waiver@example.invalid', '{}');
    UPDATE public.volunteer_season SET active_year = 2027 WHERE id = 1;
    INSERT INTO public.waivers (volunteer_id, signature_name, waiver_version, waiver_text, declared_minor, age_assessment_date)
      SELECT '00000000-0000-4000-8000-000000000d01', 'Uma Upgrade', version, waiver_text, false, '2026-01-01'
      FROM public.waiver_settings WHERE id = 1;
  `]);
  expect(seed.status, seed.stderr).toBe(0);
  const snapshot = `SELECT
    (SELECT md5(string_agg(concat_ws('/', id, waiver_text, version), ',' ORDER BY id)) FROM public.waiver_settings),
    (SELECT md5(string_agg(concat_ws('/', id, active_year), ',' ORDER BY id)) FROM public.volunteer_season),
    (SELECT md5(string_agg(concat_ws('/', id, volunteer_id, waiver_version, agreed_at), ',' ORDER BY id)) FROM public.waivers),
    public.has_applicable_waiver('00000000-0000-4000-8000-000000000d01', '2027-05-01')`;
  const before = sql('upgrade_waivers', ['-Atc', snapshot]);
  expect(before.status, before.stderr).toBe(0);
  apply('upgrade_waivers', `${migrationDirectory}/${migration}`);
  const after = sql('upgrade_waivers', ['-Atc', snapshot]);
  expect(after.stdout).toBe(before.stdout);
  expect(before.stdout.trim().endsWith('|t')).toBe(true);
  const placed = sql('upgrade_waivers', ['-Atc', `SELECT
    (SELECT count(*) FROM public.waivers WHERE event_id <> 'b0000000-0000-4000-8000-000000000001'),
    (SELECT string_agg(id || '/' || (event_id = 'b0000000-0000-4000-8000-000000000001'), ',') FROM public.waiver_settings),
    (SELECT string_agg(id || '/' || (event_id = 'b0000000-0000-4000-8000-000000000001'), ',') FROM public.volunteer_season)`]);
  expect(placed.stdout.trim()).toBe('0|1/true|1/true');
});

test('another event’s shifts never block, receive or inflate Berkeley Omnium’s season copy and team count', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const [admin, me, teammate, clubEvent, clubShift] = ['f01', 'f02', 'f03', 'f11', 'f21'].map(id);
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'sc-admin@example.invalid', '{}'),
      ('${me}', 'sc-me@example.invalid', '{}'),
      ('${teammate}', 'sc-teammate@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    UPDATE public.profiles SET team_club_affiliation_id = (SELECT id FROM public.team_club_affiliations ORDER BY sort_order LIMIT 1)
      WHERE id IN ('${me}', '${teammate}');
    UPDATE public.volunteer_season SET active_year = NULL WHERE id = 1;
    INSERT INTO public.events (id, slug, name) VALUES ('${clubEvent}', 'scope-club', 'Scope Club');
    INSERT INTO public.volunteer_roles (id, name, event_date, start_time, positions_total, event_id) VALUES
      ('${clubShift}', 'Scope marshal', '2097-06-01', '08:00', 2, '${clubEvent}');
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES ('${teammate}', '${clubShift}', 'confirmed');

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${me}', true);
    SELECT 'team-count|' || coalesce((SELECT volunteer_count FROM public.get_my_team_volunteer_count()), 0);
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    SELECT 'copied|' || public.copy_volunteer_shifts(
      '[{"name":"Scope marshal","event_date":"2097-06-01","start_time":"08:00:00","positions_total":2,"event_id":"${clubEvent}"}]'::jsonb);
    RESET ROLE;
    SELECT 'copy-event|' || string_agg((event_id = 'b0000000-0000-4000-8000-000000000001')::text, ',' ORDER BY event_id)
      FROM public.volunteer_roles WHERE name = 'Scope marshal';
    INSERT INTO public.signups (volunteer_id, role_id, status)
      SELECT '${teammate}', id, 'confirmed' FROM public.volunteer_roles
      WHERE name = 'Scope marshal' AND event_id = 'b0000000-0000-4000-8000-000000000001';
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${me}', true);
    SELECT 'team-count-after-omnium-signup|' || (SELECT volunteer_count FROM public.get_my_team_volunteer_count());
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'team-count|0',
    'copied|1',
    'copy-event|false,true',
    'team-count-after-omnium-signup|1',
  ]);
});

test('a new event starts from a copy of Berkeley Omnium without changing it, and stays private as a draft', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, stranger, leader, clubEvent, liveEvent, team, oldShift, newShift] =
    ['e01', 'e02', 'e03', 'e04', 'e11', 'e12', 'e21', 'e31', 'e32'].map(id);
  const omniumRows = `(SELECT md5(string_agg(t::text, ',' ORDER BY t.id)) FROM public.volunteer_roles t WHERE t.event_id = '${omnium}')
    || (SELECT md5(string_agg(t::text, ',' ORDER BY t.id)) FROM public.volunteer_leader_domains t WHERE t.event_id = '${omnium}')`;
  const refused = (label, call) => `
    DO $$ BEGIN
      PERFORM ${call};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN NULL; END $$;
    SELECT '${label}|refused';`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT ON public.events, public.volunteer_roles, public.volunteer_leader_domains TO anon, authenticated;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'tc-admin@example.invalid', '{}'),
      ('${owner}', 'tc-owner@example.invalid', '{}'),
      ('${stranger}', 'tc-stranger@example.invalid', '{}'),
      ('${leader}', 'tc-leader@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    UPDATE public.volunteer_season SET active_year = 2097 WHERE id = 1;
    INSERT INTO public.volunteer_leader_domains (id, name, description, leader_id) VALUES
      ('${team}', 'Template course team', 'Course marshals', '${leader}');
    INSERT INTO public.volunteer_roles (id, name, event_date, start_time, positions_total, domain_id, leader_id, location) VALUES
      ('${oldShift}', 'Last season marshal', '2096-06-01', '08:00', 2, '${team}', '${leader}', 'Old line'),
      ('${newShift}', 'This season marshal', '2097-06-01', '08:00', 3, '${team}', '${leader}', 'Start line');
    INSERT INTO public.events (id, slug, name) VALUES ('${clubEvent}', 'template-club', 'Template Club');
    INSERT INTO public.events (id, slug, name, status) VALUES ('${liveEvent}', 'live-club', 'Live Club', 'live');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}');
    CREATE TEMP TABLE before_copy AS SELECT ${omniumRows} AS fingerprint;
    GRANT SELECT ON before_copy TO authenticated;

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${stranger}', true);
    ${refused('stranger', `public.copy_event_template('${clubEvent}')`)}
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    ${refused('omnium-target', `public.copy_event_template('${omnium}')`)}
    ${refused('live-target', `public.copy_event_template('${liveEvent}')`)}
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    SELECT 'copied|' || (copy->>'shifts') || '|'
      || ((copy->>'teams')::int = (SELECT count(*) FROM public.volunteer_leader_domains WHERE event_id = '${omnium}'))
      FROM (SELECT public.copy_event_template('${clubEvent}') AS copy) copied;
    ${refused('second-copy', `public.copy_event_template('${clubEvent}')`)}
    RESET ROLE;

    SELECT 'shift|' || r.name || '|' || r.positions_total || '|' || r.location || '|' || coalesce(r.leader_id::text, 'no leader')
      || '|' || (d.event_id = '${clubEvent}' AND d.id <> '${team}') || '|' || coalesce(d.leader_id::text, 'no leader')
      || '|' || (r.created_by = '${owner}')
      FROM public.volunteer_roles r JOIN public.volunteer_leader_domains d ON d.id = r.domain_id
      WHERE r.event_id = '${clubEvent}';
    SELECT 'omnium-unchanged|' || ((SELECT fingerprint FROM before_copy) = ${omniumRows});

    SET LOCAL ROLE anon;
    SELECT 'anon-shifts|' || string_agg(name, ',' ORDER BY name) FROM public.volunteer_roles WHERE name LIKE '%season marshal';
    SELECT 'anon-teams|' || count(*) FROM public.volunteer_leader_domains WHERE event_id = '${clubEvent}';
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'stranger|refused',
    'omnium-target|refused',
    'live-target|refused',
    'copied|1|true',
    'second-copy|refused',
    'shift|This season marshal|3|Start line|no leader|true|no leader|true',
    'omnium-unchanged|true',
    'anon-shifts|This season marshal',
    'anon-teams|0',
  ]);
});

test('an event owner writes their own event’s waiver, and Berkeley Omnium’s waiver is never changed', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, otherOwner, clubEvent, otherEvent] = ['d01', 'd02', 'd03', 'd11', 'd12'].map(id);
  const refused = (label, call) => `
    DO $$ BEGIN
      PERFORM ${call};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN NULL; END $$;
    SELECT '${label}|refused';`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'ew-admin@example.invalid', '{}'),
      ('${owner}', 'ew-owner@example.invalid', '{}'),
      ('${otherOwner}', 'ew-other@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.events (id, slug, name) VALUES ('${clubEvent}', 'waiver-club', 'Waiver Club'), ('${otherEvent}', 'other-club', 'Other Club');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}'), ('${otherEvent}', '${otherOwner}');
    CREATE TEMP TABLE omnium_before AS SELECT waiver_text, version FROM public.waiver_settings WHERE event_id = '${omnium}';

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    SELECT 'first|' || public.save_event_waiver('${clubEvent}', '  Club waiver v1  ');
    SELECT 'same-text|' || public.save_event_waiver('${clubEvent}', 'Club waiver v1');
    SELECT 'changed|' || public.save_event_waiver('${clubEvent}', 'Club waiver v2');
    ${refused('other-event', `public.save_event_waiver('${otherEvent}', 'Not mine')`)}
    ${refused('omnium-by-owner', `public.save_event_waiver('${omnium}', 'Hijack')`)}
    ${refused('blank', `public.save_event_waiver('${clubEvent}', '   ')`)}
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    ${refused('omnium-by-admin', `public.save_event_waiver('${omnium}', 'Replace')`)}
    SELECT 'admin|' || public.save_event_waiver('${otherEvent}', 'Other waiver');
    RESET ROLE;

    SELECT 'club-row|' || waiver_text || '|' || version || '|' || (id > 1) FROM public.waiver_settings WHERE event_id = '${clubEvent}';
    SELECT 'omnium-unchanged|' || (SELECT (o.waiver_text, o.version) = (w.waiver_text, w.version)
      FROM omnium_before o, public.waiver_settings w WHERE w.event_id = '${omnium}');
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'first|1',
    'same-text|1',
    'changed|2',
    'other-event|refused',
    'omnium-by-owner|refused',
    'blank|refused',
    'omnium-by-admin|refused',
    'admin|1',
    'club-row|Club waiver v2|2|true',
    'omnium-unchanged|true',
  ]);
});

test('an event owner cancels a signup on their own event, draft or live, and on no other', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const [owner, volunteer, draftEvent, liveEvent, otherEvent, draftShift, liveShift, otherShift, s1, s2, s3] =
    ['c01', 'c02', 'c11', 'c12', 'c13', 'c21', 'c22', 'c23', 'c31', 'c32', 'c33'].map(id);
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT, UPDATE ON public.signups TO authenticated;
    GRANT SELECT ON public.volunteer_roles, public.volunteer_leader_domains TO authenticated;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${owner}', 'oc-owner@example.invalid', '{}'), ('${volunteer}', 'oc-volunteer@example.invalid', '{}');
    INSERT INTO public.events (id, slug, name, status) VALUES
      ('${draftEvent}', 'oc-draft', 'Draft Club', 'draft'), ('${liveEvent}', 'oc-live', 'Live Club', 'live'), ('${otherEvent}', 'oc-other', 'Other Club', 'live');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${draftEvent}', '${owner}'), ('${liveEvent}', '${owner}');
    INSERT INTO public.volunteer_roles (id, name, event_id, positions_total, event_date) VALUES
      ('${draftShift}', 'Draft marshal', '${draftEvent}', 2, '2027-06-05'),
      ('${liveShift}', 'Live marshal', '${liveEvent}', 2, '2027-06-05'),
      ('${otherShift}', 'Other marshal', '${otherEvent}', 2, '2027-06-05');
    INSERT INTO public.signups (id, volunteer_id, role_id, status) VALUES
      ('${s1}', '${volunteer}', '${draftShift}', 'confirmed'),
      ('${s2}', '${volunteer}', '${liveShift}', 'confirmed'),
      ('${s3}', '${volunteer}', '${otherShift}', 'confirmed');

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    WITH changed AS (UPDATE public.signups SET status = 'cancelled' WHERE id IN ('${s1}', '${s2}', '${s3}') RETURNING id)
      SELECT 'owner-cancelled|' || count(*) FROM changed;
    RESET ROLE;
    SELECT 'statuses|' || string_agg(status, ',' ORDER BY id) FROM public.signups WHERE id IN ('${s1}', '${s2}', '${s3}');
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'owner-cancelled|2',
    'statuses|cancelled,cancelled,confirmed',
  ]);
});

test('replies to an event’s email go to its owner unless the owner chooses another address', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, otherOwner, clubEvent, otherEvent] = ['e01', 'e02', 'e03', 'e11', 'e12'].map(id);
  const refused = (label, call) => `
    DO $$ BEGIN
      PERFORM ${call};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN NULL; END $$;
    SELECT '${label}|refused';`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'rt-admin@example.invalid', '{}'),
      ('${owner}', 'rt-owner@example.invalid', '{}'),
      ('${otherOwner}', 'rt-other@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.events (id, slug, name) VALUES ('${clubEvent}', 'reply-club', 'Reply Club'), ('${otherEvent}', 'reply-other', 'Reply Other');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}'), ('${otherEvent}', '${otherOwner}');

    SELECT 'default|' || public.event_reply_to('${clubEvent}');
    SELECT 'omnium|' || coalesce(public.event_reply_to('${omnium}'), 'none');

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    SELECT 'saved|' || public.save_event_reply_to('${clubEvent}', '  volunteers@club.example  ');
    SELECT 'owner-reads|' || reply_to_email FROM public.event_mail_settings;
    ${refused('other-event', `public.save_event_reply_to('${otherEvent}', 'a@club.example')`)}
    ${refused('omnium-by-owner', `public.save_event_reply_to('${omnium}', 'a@club.example')`)}
    ${refused('two-addresses', `public.save_event_reply_to('${clubEvent}', 'a@club.example, b@club.example')`)}
    ${refused('header-break', `public.save_event_reply_to('${clubEvent}', E'a@club.example\\r\\nBcc: x@y.z')`)}
    ${refused('not-an-email', `public.save_event_reply_to('${clubEvent}', 'club')`)}
    ${refused('no-direct-read', `public.event_reply_to('${clubEvent}')`)}
    SELECT set_config('request.jwt.claim.sub', '${otherOwner}', true);
    SELECT 'other-owner-reads|' || count(*) FROM public.event_mail_settings WHERE event_id = '${clubEvent}';
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    ${refused('omnium-by-admin', `public.save_event_reply_to('${omnium}', 'a@club.example')`)}
    RESET ROLE;

    SELECT 'chosen|' || public.event_reply_to('${clubEvent}');
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    SELECT 'cleared|' || coalesce(public.save_event_reply_to('${clubEvent}', '  '), 'null');
    RESET ROLE;
    SELECT 'back-to-owner|' || public.event_reply_to('${clubEvent}');
    SET LOCAL ROLE anon;
    ${refused('anon-save', `public.save_event_reply_to('${clubEvent}', 'a@club.example')`)}
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'default|rt-owner@example.invalid',
    'omnium|none',
    'saved|volunteers@club.example',
    'owner-reads|volunteers@club.example',
    'other-event|refused',
    'omnium-by-owner|refused',
    'two-addresses|refused',
    'header-break|refused',
    'not-an-email|refused',
    'no-direct-read|refused',
    'other-owner-reads|0',
    'omnium-by-admin|refused',
    'chosen|volunteers@club.example',
    'cleared|null',
    'back-to-owner|rt-owner@example.invalid',
    'anon-save|refused',
  ]);
});

test('an event owner publishes their event once it has a waiver, and takes it back to draft', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, otherOwner, clubEvent, otherEvent] = ['f01', 'f02', 'f03', 'f11', 'f12'].map(id);
  const refused = (label, call) => `
    DO $$ BEGIN
      PERFORM ${call};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN NULL; END $$;
    SELECT '${label}|refused';`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'pub-admin@example.invalid', '{}'),
      ('${owner}', 'pub-owner@example.invalid', '{}'),
      ('${otherOwner}', 'pub-other@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.events (id, slug, name) VALUES ('${clubEvent}', 'pub-club', 'Pub Club'), ('${otherEvent}', 'pub-other', 'Pub Other');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}'), ('${otherEvent}', '${otherOwner}');

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    ${refused('no-waiver', `public.set_event_status('${clubEvent}', 'live')`)}
    SELECT 'still|' || status FROM public.events WHERE id = '${clubEvent}';
    SELECT 'waiver|' || public.save_event_waiver('${clubEvent}', 'I accept the risks.');
    SELECT 'published|' || public.set_event_status('${clubEvent}', 'live');
    SELECT 'again|' || public.set_event_status('${clubEvent}', 'live');
    ${refused('other-event', `public.set_event_status('${otherEvent}', 'draft')`)}
    ${refused('omnium-by-owner', `public.set_event_status('${omnium}', 'draft')`)}
    ${refused('bad-status', `public.set_event_status('${clubEvent}', 'archived')`)}
    WITH changed AS (UPDATE public.events SET status = 'draft' WHERE id = '${clubEvent}' RETURNING 1)
    SELECT 'direct-update|' || count(*) FROM changed;
    RESET ROLE;
    SET LOCAL ROLE anon;
    SELECT 'visitor-sees|' || count(*) FROM public.events WHERE id = '${clubEvent}';
    ${refused('anon', `public.set_event_status('${clubEvent}', 'draft')`)}
    RESET ROLE;

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    SELECT 'unpublished|' || public.set_event_status('${clubEvent}', 'draft');
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    ${refused('omnium-by-admin', `public.set_event_status('${omnium}', 'draft')`)}
    SELECT 'admin-publishes|' || public.set_event_status('${clubEvent}', 'live');
    RESET ROLE;
    SELECT 'omnium|' || status FROM public.events WHERE id = '${omnium}';
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'no-waiver|refused',
    'still|draft',
    'waiver|1',
    'published|live',
    'again|live',
    'other-event|refused',
    'omnium-by-owner|refused',
    'bad-status|refused',
    'direct-update|0',
    'visitor-sees|1',
    'anon|refused',
    'unpublished|draft',
    'omnium-by-admin|refused',
    'admin-publishes|live',
    'omnium|live',
  ]);
});

test('an event’s owner moves only their event’s shifts to a new race day, and a repeat can’t move them twice', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, otherOwner, clubEvent, otherEvent] = ['d71', 'd72', 'd73', 'd81', 'd82'].map(id);
  const refused = (label, call) => `
    DO $$ BEGIN
      PERFORM ${call};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN NULL; END $$;
    SELECT '${label}|refused';`;
  const dates = (event) => `SELECT 'dates|' || string_agg(name || '=' || coalesce(event_date, completion_month)::text, ',' ORDER BY name)
    FROM public.volunteer_roles WHERE event_id = '${event}';`;
  const move = (from, to, event = clubEvent) => `public.move_event_shifts('${event}', ${from}, ${to})`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT ON public.volunteer_roles, public.volunteer_leader_domains TO authenticated;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'move-admin@example.invalid', '{}'),
      ('${owner}', 'move-owner@example.invalid', '{}'),
      ('${otherOwner}', 'move-other@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.events (id, slug, name) VALUES ('${clubEvent}', 'move-club', 'Move Club'), ('${otherEvent}', 'move-other', 'Move Other');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}'), ('${otherEvent}', '${otherOwner}');
    INSERT INTO public.volunteer_roles (name, event_date, completion_month, start_time, end_time, positions_total, event_id) VALUES
      ('a setup', '2027-04-16', NULL, '08:00', '10:00', 1, '${clubEvent}'),
      ('b race', '2027-04-17', NULL, '08:00', '10:00', 1, '${clubEvent}'),
      ('c teardown', '2027-04-30', NULL, '08:00', '10:00', 1, '${clubEvent}'),
      ('d posters', NULL, '2027-03-01', NULL, NULL, 1, '${clubEvent}'),
      ('e anytime', NULL, NULL, NULL, NULL, 1, '${clubEvent}'),
      ('a other', '2027-04-17', NULL, '08:00', '10:00', 1, '${otherEvent}'),
      ('move-omnium', '2027-04-17', NULL, '08:00', '10:00', 1, '${omnium}');

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    ${refused('other-event', move("'2027-04-17'", "'2027-05-01'", otherEvent))}
    ${refused('omnium-by-owner', move("'2027-04-17'", "'2027-05-01'", omnium))}
    ${refused('no-date', move("'2027-04-17'", 'NULL'))}
    ${refused('endless-date', move("'2027-04-17'", "'infinity'"))}
    ${refused('check-other', `public.mark_event_shifts_checked('${otherEvent}')`)}
    SELECT 'same-day|' || ${move("'2027-04-17'", "'2027-04-17'")};
    ${dates(clubEvent)}
    SELECT 'moved|' || ${move("'2027-04-17'", "'2028-05-06'")};
    ${refused('repeat', move("'2027-04-17'", "'2028-05-06'"))}
    ${dates(clubEvent)}
    SELECT 'back|' || ${move("'2028-05-06'", "'2027-04-17'")};
    ${dates(clubEvent)}
    SELECT 'checked|' || (public.mark_event_shifts_checked('${clubEvent}') IS NOT NULL);
    DO $$ BEGIN
      UPDATE public.events SET race_day = '2030-01-01' WHERE id = '${clubEvent}';
      RAISE EXCEPTION 'direct update was allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    ${refused('omnium-by-admin', move("'2027-04-17'", "'2027-05-01'", omnium))}
    SELECT 'admin|' || ${move("'2027-04-17'", "'2027-04-24'")};
    RESET ROLE;
    SET LOCAL ROLE anon;
    ${refused('anon', move("'2027-04-24'", "'2027-05-01'"))}
    ${refused('anon-check', `public.mark_event_shifts_checked('${clubEvent}')`)}
    RESET ROLE;
    SELECT 'race-day|' || race_day FROM public.events WHERE id = '${clubEvent}';
    ${dates(otherEvent)}
    SELECT 'omnium|' || event_date FROM public.volunteer_roles WHERE name = 'move-omnium';
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  const start = 'dates|a setup=2027-04-16,b race=2027-04-17,c teardown=2027-04-30,d posters=2027-03-01';
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'other-event|refused',
    'omnium-by-owner|refused',
    'no-date|refused',
    'endless-date|refused',
    'check-other|refused',
    'same-day|0',
    start,
    'moved|4',
    'repeat|refused',
    'dates|a setup=2028-05-05,b race=2028-05-06,c teardown=2028-05-19,d posters=2028-04-01',
    'back|4',
    start,
    'checked|true',
    'omnium-by-admin|refused',
    'admin|3',
    'anon|refused',
    'anon-check|refused',
    'race-day|2027-04-24',
    'dates|a other=2027-04-17',
    'omnium|2027-04-17',
  ]);
});

test('an event’s owner runs it again once it is over, and its web address follows when signups open', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, coOwner, otherOwner, volunteer, clubEvent, soonEvent, team, shift] =
    ['e71', 'e72', 'e73', 'e74', 'e75', 'e81', 'e82', 'e91', 'e92'].map(id);
  const refused = (label, call) => `
    DO $$ BEGIN
      PERFORM ${call};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN NULL; END $$;
    SELECT '${label}|refused';`;
  const repeat = (event = clubEvent, name = "'Club Crit 2098'", day = "'2098-04-19'") => `public.repeat_event('${event}', ${name}, ${day})`;
  const next = `(SELECT id FROM public.events WHERE repeat_of = '${clubEvent}')`;
  const shifts = (event) => `string_agg(name || '=' || coalesce(event_date, completion_month)::text, ',' ORDER BY name)
    FROM public.volunteer_roles WHERE event_id = ${event}`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT ON public.volunteer_roles, public.volunteer_leader_domains TO authenticated;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'repeat-admin@example.invalid', '{}'), ('${owner}', 'repeat-owner@example.invalid', '{}'),
      ('${coOwner}', 'repeat-co@example.invalid', '{}'), ('${otherOwner}', 'repeat-other@example.invalid', '{}'),
      ('${volunteer}', 'repeat-vol@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.events (id, slug, name, status, race_day, domain, domain_status, domain_dns) VALUES
      ('${clubEvent}', 'club-crit-2020', 'Club Crit 2020', 'live', '2020-04-18', 'crit.club.example', 'connected', '[{"type":"CNAME"}]'),
      ('${soonEvent}', 'club-crit-2098', 'Soon', 'draft', '2020-04-18', NULL, 'none', '[]');
    INSERT INTO public.event_owners (event_id, profile_id, created_at) VALUES
      ('${clubEvent}', '${owner}', '2020-01-01'), ('${clubEvent}', '${coOwner}', '2020-01-02'), ('${soonEvent}', '${otherOwner}', now());
    INSERT INTO public.event_mail_settings (event_id, reply_to_email) VALUES ('${clubEvent}', 'help@club.example');
    INSERT INTO public.waiver_settings (event_id, waiver_text, version) VALUES ('${clubEvent}', 'Club waiver', 4);
    INSERT INTO public.volunteer_leader_domains (id, name, event_id, leader_id) VALUES ('${team}', 'Course', '${clubEvent}', '${coOwner}');
    INSERT INTO public.volunteer_roles (id, name, event_date, completion_month, start_time, end_time, positions_total, event_id, domain_id, leader_id) VALUES
      ('${shift}', 'b race', '2020-04-18', NULL, '08:00', '10:00', 3, '${clubEvent}', '${team}', '${coOwner}'),
      (gen_random_uuid(), 'a setup', '2020-04-17', NULL, '08:00', '10:00', 1, '${clubEvent}', NULL, NULL),
      (gen_random_uuid(), 'c posters', NULL, '2020-03-01', NULL, NULL, 1, '${clubEvent}', NULL, NULL),
      (gen_random_uuid(), 'd anytime', NULL, NULL, NULL, NULL, 1, '${clubEvent}', NULL, NULL),
      (gen_random_uuid(), 'teardown', '2098-01-01', NULL, '08:00', '10:00', 1, '${soonEvent}', NULL, NULL);
    ALTER TABLE public.signups DISABLE TRIGGER USER;
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES ('${volunteer}', '${shift}', 'confirmed');
    ALTER TABLE public.signups ENABLE TRIGGER USER;

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${otherOwner}', true);
    ${refused('other-event', repeat())}
    ${refused('not-over', repeat(soonEvent))}
    SELECT set_config('request.jwt.claim.sub', '${volunteer}', true);
    ${refused('volunteer', repeat())}
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    ${refused('no-name', repeat(clubEvent, "'  '"))}
    ${refused('no-day', repeat(clubEvent, "'Next'", 'NULL'))}
    ${refused('past-day', repeat(clubEvent, "'Next'", "'2021-04-18'"))}
    ${refused('endless-day', repeat(clubEvent, "'Next'", "'infinity'"))}
    SELECT 'made|' || (${repeat()} IS NOT NULL);
    ${refused('twice', repeat())}
    DO $$ BEGIN
      UPDATE public.events SET repeat_of = NULL WHERE repeat_of = '${clubEvent}';
      RAISE EXCEPTION 'direct update was allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    ${refused('omnium', repeat(omnium))}
    RESET ROLE;
    SET LOCAL ROLE anon;
    ${refused('anon', repeat())}
    RESET ROLE;

    SELECT 'event|' || name || ',' || status || ',' || race_day || ',' || (slug ~ '^club-crit-2098-[0-9a-f]{8}$') || ',' || coalesce(domain, 'no address') || ',' || (shifts_checked_at IS NULL)
      FROM public.events WHERE id = ${next};
    SELECT 'owners|' || string_agg(profile_id::text, ',' ORDER BY created_at) FROM public.event_owners WHERE event_id = ${next};
    SELECT 'mail|' || reply_to_email FROM public.event_mail_settings WHERE event_id = ${next};
    SELECT 'waiver|' || waiver_text || ',' || version FROM public.waiver_settings WHERE event_id = ${next};
    SELECT 'shifts|' || ${shifts(next)};
    SELECT 'teams|' || string_agg(t.name || ':' || r.name, ',') FROM public.volunteer_leader_domains t
      JOIN public.volunteer_roles r ON r.domain_id = t.id WHERE t.event_id = ${next} AND t.id <> '${team}' AND r.event_id = ${next};
    SELECT 'leaders|' || (SELECT count(*) FROM public.volunteer_roles WHERE event_id = ${next} AND leader_id IS NOT NULL)
      + (SELECT count(*) FROM public.volunteer_leader_domains WHERE event_id = ${next} AND leader_id IS NOT NULL);
    SELECT 'signups|' || count(*) FROM public.signups s JOIN public.volunteer_roles r ON r.id = s.role_id WHERE r.event_id = ${next};

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    SELECT 'opened|' || public.set_event_status(${next}, 'live');
    SELECT 'closed|' || public.set_event_status(${next}, 'draft');
    RESET ROLE;
    SELECT 'address|' || domain || ',' || domain_status || ',' || domain_dns::text FROM public.events WHERE id = ${next};
    SELECT 'last-year|' || status || ',' || coalesce(domain, 'no address') || ',' || domain_status FROM public.events WHERE id = '${clubEvent}';
    SELECT 'last-year-shifts|' || ${shifts(`'${clubEvent}'`)};
    SELECT 'last-year-signups|' || count(*) FROM public.signups WHERE role_id = '${shift}' AND status = 'confirmed';
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'other-event|refused', 'not-over|refused', 'volunteer|refused', 'no-name|refused', 'no-day|refused', 'past-day|refused', 'endless-day|refused',
    'made|true', 'twice|refused', 'omnium|refused', 'anon|refused',
    'event|Club Crit 2098,draft,2098-04-19,true,no address,true',
    `owners|${owner},${coOwner}`,
    'mail|help@club.example',
    'waiver|Club waiver,1',
    'shifts|a setup=2098-04-18,b race=2098-04-19,c posters=2098-03-01',
    'teams|Course:b race',
    'leaders|0',
    'signups|0',
    'opened|live',
    'closed|draft',
    'address|crit.club.example,connected,[{"type": "CNAME"}]',
    'last-year|live,no address,none',
    'last-year-shifts|a setup=2020-04-17,b race=2020-04-18,c posters=2020-03-01',
    'last-year-signups|1',
  ]);
});

test('an administrator deletes only a draft event that nobody has signed up for', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, volunteer, draft, live, addressed, cancelled, signed, cancelledShift] =
    ['f71', 'f72', 'f73', 'f81', 'f82', 'f83', 'f84', 'f85', 'f91'].map(id);
  const refused = (label, event, hint = '') => `
    DO $$ DECLARE h text; BEGIN
      PERFORM public.delete_draft_event('${event}');
      RAISE EXCEPTION '${label} was deleted';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN
      GET STACKED DIAGNOSTICS h = PG_EXCEPTION_HINT;
      IF h <> '${hint}' THEN RAISE EXCEPTION '${label} gave hint %', h; END IF;
    END $$;
    SELECT '${label}|refused';`;
  const others = `md5((SELECT string_agg(e::text, '' ORDER BY id) FROM public.events e WHERE id <> '${draft}')
    || (SELECT coalesce(string_agg(r::text, '' ORDER BY id), '') FROM public.volunteer_roles r WHERE event_id <> '${draft}'))`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('${admin}', 'delete-admin@example.invalid', '{}'),
      ('${owner}', 'delete-owner@example.invalid', '{}'), ('${volunteer}', 'delete-vol@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.events (id, slug, name, status, domain, domain_status) VALUES
      ('${draft}', 'practice', 'Practice', 'draft', NULL, 'none'), ('${live}', 'live-club', 'Live', 'live', NULL, 'none'),
      ('${addressed}', 'addressed', 'Addressed', 'draft', 'addressed.example', 'pending'),
      ('${cancelled}', 'cancelled', 'Cancelled', 'draft', NULL, 'none'), ('${signed}', 'signed', 'Signed', 'draft', NULL, 'none');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${draft}', '${owner}');
    INSERT INTO public.event_mail_settings (event_id, reply_to_email) VALUES ('${draft}', 'help@club.example');
    INSERT INTO public.waiver_settings (event_id, waiver_text, version) VALUES ('${draft}', 'Club waiver', 1);
    INSERT INTO public.volunteer_leader_domains (id, name, event_id) VALUES ('${draft}', 'Course', '${draft}');
    INSERT INTO public.volunteer_roles (id, name, event_date, start_time, end_time, positions_total, event_id, domain_id) VALUES
      (gen_random_uuid(), 'marshal', '2098-04-18', '08:00', '10:00', 3, '${draft}', '${draft}'),
      ('${cancelledShift}', 'marshal', '2098-04-18', '08:00', '10:00', 3, '${cancelled}', NULL);
    ALTER TABLE public.signups DISABLE TRIGGER USER;
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES ('${volunteer}', '${cancelledShift}', 'cancelled');
    ALTER TABLE public.signups ENABLE TRIGGER USER;
    ALTER TABLE public.waivers DISABLE TRIGGER USER;
    INSERT INTO public.waivers (volunteer_id, event_id, signature_name, waiver_text) VALUES ('${volunteer}', '${signed}', 'Test Volunteer', 'x');
    ALTER TABLE public.waivers ENABLE TRIGGER USER;
    CREATE TEMP TABLE before_delete AS SELECT ${others} AS hash;

    SET LOCAL ROLE anon;
    ${refused('anon', draft)}
    RESET ROLE;
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    ${refused('owner', draft)}
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    ${refused('omnium', omnium)}
    ${refused('live', live, 'not_draft')}
    ${refused('address', addressed, 'has_domain')}
    ${refused('cancelled-signup', cancelled, 'has_volunteers')}
    ${refused('signed-waiver', signed, 'has_volunteers')}
    SELECT public.delete_draft_event('${draft}');
    RESET ROLE;
    SELECT 'left|' || (SELECT count(*) FROM public.events WHERE id = '${draft}') + (SELECT count(*) FROM public.volunteer_roles WHERE event_id = '${draft}')
      + (SELECT count(*) FROM public.volunteer_leader_domains WHERE event_id = '${draft}') + (SELECT count(*) FROM public.event_owners WHERE event_id = '${draft}')
      + (SELECT count(*) FROM public.waiver_settings WHERE event_id = '${draft}') + (SELECT count(*) FROM public.event_mail_settings WHERE event_id = '${draft}');
    SELECT 'others-unchanged|' || (hash = ${others}) FROM before_delete;
    SELECT 'owner-account|' || count(*) FROM public.profiles WHERE id = '${owner}';
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'anon|refused', 'owner|refused', 'omnium|refused', 'live|refused', 'address|refused', 'cancelled-signup|refused', 'signed-waiver|refused',
    'left|0', 'others-unchanged|true', 'owner-account|1',
  ]);
});

test('only the people running a shift check its volunteers in, from the day of the shift', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const [admin, owner, shiftLeader, teamLeader, stranger, vol, vol2, club, otherClub, team, today, later, undated, elsewhere, here, gone, early, flexible, other] =
    ['c01', 'c02', 'c03', 'c04', 'c05', 'c06', 'c07', 'c11', 'c12', 'c13', 'c21', 'c22', 'c23', 'c24', 'c31', 'c32', 'c33', 'c34', 'c35'].map(id);
  const as = (person) => `RESET ROLE; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${person}', true);`;
  const refused = (label, signup, hint = '') => `
    DO $$ DECLARE h text; BEGIN
      PERFORM public.set_shift_check_in('${signup}', true);
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value THEN
      GET STACKED DIAGNOSTICS h = PG_EXCEPTION_HINT;
      IF h <> '${hint}' THEN RAISE EXCEPTION '${label} gave hint %', h; END IF;
    END $$;
    SELECT '${label}|refused';`;
  const denied = (label, statement) => `
    DO $$ BEGIN
      ${statement};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END $$;
    SELECT '${label}|denied';`;
  const seen = (label, event = club) => `SELECT '${label}|' || count(*) FROM public.get_shift_check_ins('${event}', (now() AT TIME ZONE 'America/Los_Angeles')::date);`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ${[admin, owner, shiftLeader, teamLeader, stranger, vol, vol2]
      .map((person) => `('${person}', 'checkin-${person.slice(-3)}@example.invalid', '{}')`).join(', ')};
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.events (id, slug, name, status) VALUES ('${club}', 'checkin-club', 'Club', 'live'), ('${otherClub}', 'checkin-other', 'Other', 'live');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${club}', '${owner}');
    INSERT INTO public.volunteer_leader_domains (id, name, event_id, leader_id) VALUES ('${team}', 'Course', '${club}', '${teamLeader}');
    INSERT INTO public.volunteer_roles (id, name, event_date, start_time, end_time, positions_total, event_id, domain_id, leader_id) VALUES
      ('${today}', 'marshal', (now() AT TIME ZONE 'America/Los_Angeles')::date, '08:00', '10:00', 5, '${club}', '${team}', '${shiftLeader}'),
      ('${later}', 'marshal', (now() AT TIME ZONE 'America/Los_Angeles')::date + 1, '08:00', '10:00', 5, '${club}', '${team}', NULL),
      ('${undated}', 'marshal', NULL, '00:00', '00:00', 5, '${club}', NULL, NULL),
      ('${elsewhere}', 'marshal', (now() AT TIME ZONE 'America/Los_Angeles')::date, '08:00', '10:00', 5, '${otherClub}', NULL, NULL);
    ALTER TABLE public.signups DISABLE TRIGGER USER;
    INSERT INTO public.signups (id, volunteer_id, role_id, status) VALUES
      ('${here}', '${vol}', '${today}', 'confirmed'), ('${gone}', '${vol2}', '${today}', 'cancelled'),
      ('${early}', '${vol}', '${later}', 'confirmed'), ('${flexible}', '${vol}', '${undated}', 'confirmed'), ('${other}', '${vol}', '${elsewhere}', 'confirmed');
    ALTER TABLE public.signups ENABLE TRIGGER USER;
    CREATE TEMP TABLE signups_before AS SELECT md5(string_agg(s::text, '' ORDER BY id)) AS hash FROM public.signups s;
    GRANT SELECT ON signups_before TO authenticated;

    SET LOCAL ROLE anon;
    ${denied('anon-set', `PERFORM public.set_shift_check_in('${here}', true)`)}
    ${denied('anon-read', `PERFORM public.get_shift_check_ins('${club}', current_date)`)}
    ${as(vol)}
    ${refused('the-volunteer', here)}
    ${denied('volunteer-insert', `INSERT INTO public.shift_check_ins (signup_id) VALUES ('${here}')`)}
    ${denied('volunteer-select', 'PERFORM 1 FROM public.shift_check_ins')}
    ${as(stranger)}
    ${refused('stranger', here)}
    ${refused('unknown-signup', id('fff'))}

    ${as(shiftLeader)}
    SELECT 'shift-leader|' || (public.set_shift_check_in('${here}', true) IS NOT NULL);
    ${refused('shift-leader-other-shift', early)}
    ${refused('cancelled', gone, 'not_confirmed')}
    ${seen('shift-leader-sees')}
    ${as(teamLeader)}
    SELECT 'keeps-first-time|' || (public.set_shift_check_in('${here}', true) = (SELECT checked_in_at FROM public.get_shift_check_ins('${club}', (now() AT TIME ZONE 'America/Los_Angeles')::date)));
    ${refused('tomorrow', early, 'not_today')}
    SELECT 'undo|' || coalesce(public.set_shift_check_in('${here}', false)::text, 'cleared');
    ${seen('after-undo')}
    ${as(owner)}
    SELECT 'owner|' || (public.set_shift_check_in('${here}', true) IS NOT NULL);
    ${refused('undated', flexible, 'not_today')}
    ${refused('owner-other-event', other)}
    ${seen('owner-sees')}
    ${as(admin)}
    SELECT 'admin|' || (public.set_shift_check_in('${other}', true) IS NOT NULL);
    ${seen('admin-sees-other', otherClub)}
    ${as(owner)}
    ${seen('owner-sees-other', otherClub)}
    ${as(stranger)}
    ${seen('stranger-sees')}
    ${as(vol)}
    ${seen('volunteer-sees')}
    RESET ROLE;
    SELECT 'marked-by|' || (checked_in_by = '${owner}') FROM public.shift_check_ins WHERE signup_id = '${here}';
    SELECT 'signups-unchanged|' || (hash = (SELECT md5(string_agg(s::text, '' ORDER BY id)) FROM public.signups s)) FROM signups_before;
    ALTER TABLE public.signups DISABLE TRIGGER USER;
    UPDATE public.signups SET status = 'cancelled' WHERE id = '${here}';
    ${as(owner)}
    ${seen('cancelled-later')}
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'anon-set|denied', 'anon-read|denied', 'the-volunteer|refused', 'volunteer-insert|denied', 'volunteer-select|denied', 'stranger|refused', 'unknown-signup|refused',
    'shift-leader|true', 'shift-leader-other-shift|refused', 'cancelled|refused', 'shift-leader-sees|1',
    'keeps-first-time|true', 'tomorrow|refused', 'undo|cleared', 'after-undo|0',
    'owner|true', 'undated|refused', 'owner-other-event|refused', 'owner-sees|1', 'admin|true', 'admin-sees-other|1',
    'owner-sees-other|0', 'stranger-sees|0', 'volunteer-sees|0', 'marked-by|true', 'signups-unchanged|true', 'cancelled-later|0',
  ]);
});

test('an event’s owners email only that event’s confirmed volunteers, at most 10 times a day', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, otherOwner, vol1, vol2, vol3, clubEvent, otherEvent, shiftA, shiftB, otherShift, emptyShift] =
    ['a71', 'a72', 'a73', 'a74', 'a75', 'a76', 'a81', 'a82', 'a91', 'a92', 'a93', 'a94'].map(id);
  const draft = (n) => `00000000-0000-4000-8000-00000000b${String(n).padStart(3, '0')}`;
  const refused = (label, call) => `
    DO $$ BEGIN
      PERFORM ${call};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN insufficient_privilege OR invalid_parameter_value OR raise_exception THEN NULL; END $$;
    SELECT '${label}|refused';`;
  const claim = (sender, event, role, n) => `public.claim_event_mail('${sender}', '${event}', ${role ? `'${role}'` : 'NULL'}, '${draft(n)}', 'Fixture subject')`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT ON public.volunteer_roles, public.volunteer_leader_domains TO authenticated;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'mail-admin@example.invalid', '{}'),
      ('${owner}', 'mail-owner@example.invalid', '{}'),
      ('${otherOwner}', 'mail-other@example.invalid', '{}'),
      ('${vol1}', 'Vol1@example.invalid', '{}'),
      ('${vol2}', 'vol2@example.invalid', '{}'),
      ('${vol3}', 'vol3@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    INSERT INTO public.events (id, slug, name, status) VALUES ('${clubEvent}', 'mail-club', 'Mail Club', 'live'), ('${otherEvent}', 'mail-other', 'Mail Other', 'live');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}'), ('${otherEvent}', '${otherOwner}');
    INSERT INTO public.volunteer_roles (id, name, event_id, positions_total, event_date, start_time, end_time) VALUES
      ('${shiftA}', 'Shift A', '${clubEvent}', 5, '2099-06-01', '08:00', '10:00'),
      ('${shiftB}', 'Shift B', '${clubEvent}', 5, '2099-06-01', '10:00', '12:00'),
      ('${otherShift}', 'Other shift', '${otherEvent}', 5, '2099-06-01', '08:00', '10:00'),
      ('${emptyShift}', 'Empty shift', '${clubEvent}', 5, '2099-06-01', '12:00', '14:00');
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES
      ('${vol1}', '${shiftA}', 'confirmed'), ('${vol1}', '${shiftB}', 'confirmed'),
      ('${vol2}', '${shiftB}', 'cancelled'), ('${vol2}', '${emptyShift}', 'cancelled'), ('${vol3}', '${otherShift}', 'confirmed');

    SET LOCAL ROLE service_role;
    SELECT 'all|' || ((${claim(owner, clubEvent, null, 1)})->>'recipients');
    SELECT 'repeat|' || ((${claim(owner, clubEvent, null, 1)})->>'repeat') || '|' || ((${claim(owner, clubEvent, null, 1)})->>'delivered') || '|' || ((${claim(owner, clubEvent, null, 1)})->>'recipients');
    SELECT 'one-shift|' || ((${claim(admin, clubEvent, shiftA, 2)})->>'recipients');
    ${refused('other-owner', claim(otherOwner, clubEvent, null, 3))}
    ${refused('stranger', claim(vol1, clubEvent, null, 4))}
    ${refused('omnium', claim(admin, omnium, null, 5))}
    ${refused('other-event-shift', claim(owner, clubEvent, otherShift, 6))}
    ${refused('nobody-left', claim(owner, clubEvent, emptyShift, 7))}
    RESET ROLE;
    SELECT 'rows|' || count(*) || '|' || sum(recipient_count) FROM public.event_mail_sends;
    SET LOCAL ROLE service_role;
    ${Array.from({ length: 8 }, (_, i) => `SELECT 'n${i}|' || ((${claim(owner, clubEvent, null, 10 + i)})->>'repeat');`).join('\n    ')}
    ${refused('eleventh', claim(owner, clubEvent, null, 30))}
    RESET ROLE;
    UPDATE public.event_mail_sends SET delivered_at = now() WHERE draft_id = '${draft(1)}';
    SET LOCAL ROLE service_role;
    SELECT 'repeat-after-limit|' || ((${claim(owner, clubEvent, null, 1)})->>'repeat') || '|' || ((${claim(owner, clubEvent, null, 1)})->>'delivered');
    RESET ROLE;
    -- A send that reached no one stops counting; a failed attempt that was later delivered still counts.
    UPDATE public.event_mail_sends SET failed_at = now() WHERE draft_id IN ('${draft(1)}', '${draft(10)}');
    SET LOCAL ROLE service_role;
    SELECT 'after-failed-send|' || ((${claim(owner, clubEvent, null, 32)})->>'repeat');
    ${refused('limit-again', claim(owner, clubEvent, null, 33))}
    ${refused('failed-retry-at-limit', claim(owner, clubEvent, null, 10))}
    RESET ROLE;
    UPDATE public.event_mail_sends SET failed_at = now() WHERE draft_id = '${draft(32)}';
    SET LOCAL ROLE service_role;
    SELECT 'failed-retry-with-room|' || ((${claim(owner, clubEvent, null, 10)})->>'repeat');
    SELECT 'other-event-free|' || ((${claim(otherOwner, otherEvent, null, 31)})->>'recipients');
    RESET ROLE;

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    ${refused('authenticated-call', claim(owner, clubEvent, null, 40))}
    DO $$ BEGIN PERFORM 1 FROM public.event_mail_sends; RAISE EXCEPTION 'read was allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
    SELECT 'authenticated-read|refused';
    RESET ROLE;
    SET LOCAL ROLE anon;
    ${refused('anon-call', claim(owner, clubEvent, null, 41))}
    RESET ROLE;
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'all|["vol1@example.invalid"]',
    'repeat|true|false|["vol1@example.invalid"]',
    'one-shift|["vol1@example.invalid"]',
    'other-owner|refused',
    'stranger|refused',
    'omnium|refused',
    'other-event-shift|refused',
    'nobody-left|refused',
    'rows|2|2',
    ...Array.from({ length: 8 }, (_, i) => `n${i}|false`),
    'eleventh|refused',
    'repeat-after-limit|true|true',
    'after-failed-send|false',
    'limit-again|refused',
    'failed-retry-at-limit|refused',
    'failed-retry-with-room|true',
    'other-event-free|["vol3@example.invalid"]',
    'authenticated-call|refused',
    'authenticated-read|refused',
    'anon-call|refused',
  ]);
});

test('a club event’s leaders see only the volunteers on what they lead, and only administrators choose them', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [admin, owner, otherOwner, shiftLeader, teamLeader, omniumLeader, vol1, vol2, vol3, vol4, omniumVol, stranger] =
    ['b71', 'b72', 'b73', 'b74', 'b75', 'b76', 'b77', 'b78', 'b79', 'b7a', 'b7b', 'b7c'].map(id);
  const [clubEvent, otherEvent, team, shiftA, shiftB, otherShift, omniumShift, newShift, omniumLedShift] =
    ['b81', 'b82', 'b83', 'b91', 'b92', 'b93', 'b94', 'b95', 'b96'].map(id);
  const omniumTeam = id('b84');
  const all = [vol1, vol2, vol3, vol4, omniumVol].map((v) => `'${v}'`).join(', ');
  const names = { [vol1]: 'vol1', [vol2]: 'vol2', [vol3]: 'vol3', [vol4]: 'vol4', [omniumVol]: 'omniumVol' };
  const label = `CASE p.id ${Object.entries(names).map(([k, v]) => `WHEN '${k}' THEN '${v}'`).join(' ')} END`;
  const as = (who) => `SELECT set_config('request.jwt.claim.sub', '${who}', true);`;
  const sees = (tag, who) => `
    ${as(who)}
    SELECT '${tag}-profiles|' || coalesce(string_agg(${label}, ',' ORDER BY ${label}), '') FROM public.profiles p WHERE p.id IN (${all});
    SELECT '${tag}-contacts|' || coalesce(string_agg(${label}, ',' ORDER BY ${label}), '')
      FROM public.get_volunteer_emergency_contacts(ARRAY[${all}]::uuid[]) c JOIN public.profiles p ON p.id = c.profile_id;`;
  const refused = (tag, statement) => `
    DO $$ BEGIN
      ${statement};
      RAISE EXCEPTION '${tag} was allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
    SELECT '${tag}|refused';`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.volunteer_roles, public.volunteer_leader_domains, public.signups TO authenticated;
    -- Staging and production have this newer version of the site-wide leader policy, which lets a
    -- team leader choose a leader for a shift in their team; the local schema has an older one.
    DROP POLICY "Volunteer leaders can update their assigned roles" ON public.volunteer_roles;
    CREATE POLICY "Volunteer leaders can update their assigned roles" ON public.volunteer_roles FOR UPDATE TO authenticated
      USING (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'volunteer_leader')
        AND (leader_id = auth.uid() OR domain_id IN (SELECT id FROM public.volunteer_leader_domains WHERE leader_id = auth.uid())))
      WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE profiles.id = auth.uid() AND profiles.role = 'volunteer_leader')
        AND (leader_id = auth.uid() OR domain_id IN (SELECT id FROM public.volunteer_leader_domains WHERE leader_id = auth.uid())));
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${admin}', 'lead-admin@example.invalid', '{}'), ('${owner}', 'lead-owner@example.invalid', '{}'),
      ('${otherOwner}', 'lead-other@example.invalid', '{}'), ('${shiftLeader}', 'lead-shift@example.invalid', '{}'),
      ('${teamLeader}', 'lead-team@example.invalid', '{}'), ('${omniumLeader}', 'lead-omnium@example.invalid', '{}'),
      ('${vol1}', 'lead-vol1@example.invalid', '{}'), ('${vol2}', 'lead-vol2@example.invalid', '{}'),
      ('${vol3}', 'lead-vol3@example.invalid', '{}'), ('${vol4}', 'lead-vol4@example.invalid', '{}'),
      ('${omniumVol}', 'lead-omniumvol@example.invalid', '{}'), ('${stranger}', 'lead-stranger@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE id = '${omniumLeader}';
    UPDATE public.profiles SET emergency_contact_name = 'Contact', emergency_contact_phone = '510-555-0100'
      WHERE id IN (${all});
    INSERT INTO public.events (id, slug, name, status) VALUES
      ('${clubEvent}', 'lead-club', 'Lead Club', 'live'), ('${otherEvent}', 'lead-other', 'Lead Other', 'live');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${clubEvent}', '${owner}'), ('${otherEvent}', '${otherOwner}');
    INSERT INTO public.volunteer_leader_domains (id, name, event_id, leader_id) VALUES
      ('${team}', 'Lead team', '${clubEvent}', '${teamLeader}'), ('${omniumTeam}', 'Omnium lead team', '${omnium}', '${omniumLeader}');
    INSERT INTO public.volunteer_roles (id, name, event_id, domain_id, leader_id, positions_total, event_date, start_time, end_time) VALUES
      ('${shiftA}', 'Shift A', '${clubEvent}', NULL, '${shiftLeader}', 5, '2099-06-01', '08:00', '10:00'),
      ('${shiftB}', 'Shift B', '${clubEvent}', '${team}', NULL, 5, '2099-06-01', '10:00', '12:00'),
      ('${otherShift}', 'Other shift', '${otherEvent}', NULL, '${shiftLeader}', 5, '2099-06-01', '08:00', '10:00'),
      ('${omniumShift}', 'Omnium shift', '${omnium}', NULL, '${shiftLeader}', 5, '2099-06-01', '08:00', '10:00'),
      ('${omniumLedShift}', 'Omnium team shift', '${omnium}', '${omniumTeam}', NULL, 5, '2099-06-01', '10:00', '12:00');
    INSERT INTO public.signups (volunteer_id, role_id, status) VALUES
      ('${vol1}', '${shiftA}', 'confirmed'), ('${vol3}', '${shiftA}', 'cancelled'),
      ('${vol2}', '${shiftB}', 'confirmed'), ('${vol4}', '${otherShift}', 'cancelled'),
      ('${omniumVol}', '${omniumShift}', 'confirmed');

    SET LOCAL ROLE authenticated;
    ${sees('shift-leader', shiftLeader)}
    ${sees('team-leader', teamLeader)}
    ${sees('owner', owner)}
    ${sees('other-owner', otherOwner)}
    ${sees('stranger', stranger)}

    ${as(owner)}
    ${refused('owner-sets-shift-leader', `UPDATE public.volunteer_roles SET leader_id = '${stranger}' WHERE id = '${shiftA}'`)}
    ${refused('owner-clears-shift-leader', `UPDATE public.volunteer_roles SET leader_id = NULL WHERE id = '${shiftA}'`)}
    ${refused('owner-sets-team-leader', `UPDATE public.volunteer_leader_domains SET leader_id = '${stranger}' WHERE id = '${team}'`)}
    ${refused('owner-adds-led-shift', `INSERT INTO public.volunteer_roles (id, name, event_id, leader_id, positions_total) VALUES ('${newShift}', 'New', '${clubEvent}', '${stranger}', 1)`)}
    UPDATE public.volunteer_roles SET name = 'Shift A renamed' WHERE id = '${shiftA}';
    INSERT INTO public.volunteer_roles (id, name, event_id, positions_total) VALUES ('${newShift}', 'New', '${clubEvent}', 1);
    SELECT 'owner-edits|' || (SELECT name FROM public.volunteer_roles WHERE id = '${shiftA}') || '|' || (SELECT count(*) FROM public.volunteer_roles WHERE id = '${newShift}');
    SELECT 'stranger-hidden|' || NOT public.profile_visible_to_current_volunteer('${stranger}');

    ${as(omniumLeader)}
    -- On Berkeley Omnium, a site-wide team leader still chooses a leader for a shift in their team, as today.
    UPDATE public.volunteer_roles SET leader_id = '${shiftLeader}' WHERE id = '${omniumLedShift}';

    ${as(admin)}
    UPDATE public.volunteer_roles SET leader_id = '${vol1}' WHERE id = '${newShift}';
    SELECT 'admin-sets|' || (SELECT leader_id = '${vol1}' FROM public.volunteer_roles WHERE id = '${newShift}');
    RESET ROLE;

    SELECT 'omnium-unchanged|' || coalesce((SELECT leader_id = '${shiftLeader}' FROM public.volunteer_roles WHERE id = '${omniumLedShift}')::text, 'missing');
    -- Server code (the service role, or a function run as the database owner) still can.
    UPDATE public.volunteer_leader_domains SET leader_id = '${stranger}' WHERE id = '${team}';
    SELECT 'server-sets|' || (SELECT leader_id = '${stranger}' FROM public.volunteer_leader_domains WHERE id = '${team}');
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    // A shift leader sees the confirmed volunteer on the club shift they lead, not a cancelled one,
    // not another event's, and not Berkeley Omnium's (whose access is unchanged).
    'shift-leader-profiles|vol1',
    'shift-leader-contacts|vol1',
    'team-leader-profiles|vol2',
    'team-leader-contacts|vol2',
    // Owners already see everyone who signed up; now they also get confirmed volunteers' emergency contacts.
    'owner-profiles|vol1,vol2,vol3',
    'owner-contacts|vol1,vol2',
    'other-owner-profiles|vol4',
    'other-owner-contacts|',
    'stranger-profiles|',
    'stranger-contacts|',
    'owner-sets-shift-leader|refused',
    'owner-clears-shift-leader|refused',
    'owner-sets-team-leader|refused',
    'owner-adds-led-shift|refused',
    'owner-edits|Shift A renamed|1',
    'stranger-hidden|true',
    'admin-sets|true',
    'omnium-unchanged|true',
    'server-sets|true',
  ]);
});

test('a leader moves only free roles onto and off their own Berkeley Omnium team', () => {
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const [leader, otherLeader, volunteer, formerLeader, clubEvent] = ['c01', 'c02', 'c03', 'c04', 'c05'].map(id);
  const [team, otherTeam, clubTeam, formerTeam] = ['c11', 'c12', 'c13', 'c14'].map(id);
  const [free, onOther, ledByOther, ledByMe, past, club, undated] = ['c21', 'c22', 'c23', 'c24', 'c25', 'c26', 'c27'].map(id);
  const as = (who) => `SELECT set_config('request.jwt.claim.sub', '${who}', true);`;
  const move = (shift, toTeam, onTeam) => `SELECT public.set_my_team_role('${shift}', '${toTeam}', ${onTeam});`;
  const refused = (tag, shift, toTeam, onTeam, code) => `
    DO $$ BEGIN
      PERFORM public.set_my_team_role('${shift}', '${toTeam}', ${onTeam});
      RAISE EXCEPTION '${tag} was allowed' USING ERRCODE = 'XX000';
    EXCEPTION WHEN SQLSTATE '${code}' THEN NULL; END $$;
    SELECT '${tag}|refused';`;
  const teamOf = (tag, shift) => `SELECT '${tag}|' || coalesce((SELECT domain_id::text FROM public.volunteer_roles WHERE id = '${shift}'), 'none');`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT ON public.volunteer_roles, public.volunteer_leader_domains TO authenticated;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${leader}', 'move-leader@example.invalid', '{}'), ('${otherLeader}', 'move-other@example.invalid', '{}'),
      ('${volunteer}', 'move-volunteer@example.invalid', '{}'), ('${formerLeader}', 'move-former@example.invalid', '{}');
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE id IN ('${leader}', '${otherLeader}');
    UPDATE public.volunteer_season SET active_year = 2098 WHERE id = 1;
    INSERT INTO public.events (id, slug, name, status) VALUES ('${clubEvent}', 'move-club', 'Move Club', 'live');
    INSERT INTO public.volunteer_leader_domains (id, name, event_id, leader_id) VALUES
      ('${team}', 'Move team', '${omnium}', '${leader}'), ('${otherTeam}', 'Move other team', '${omnium}', '${otherLeader}'),
      ('${clubTeam}', 'Move club team', '${clubEvent}', '${leader}'), ('${formerTeam}', 'Move former team', '${omnium}', '${formerLeader}');
    INSERT INTO public.volunteer_roles (id, name, event_id, domain_id, leader_id, positions_total, event_date) VALUES
      ('${free}', 'Free', '${omnium}', NULL, NULL, 1, '2098-06-01'),
      ('${onOther}', 'On other team', '${omnium}', '${otherTeam}', NULL, 1, '2098-06-01'),
      ('${ledByOther}', 'Led by other', '${omnium}', NULL, '${otherLeader}', 1, '2098-06-01'),
      ('${ledByMe}', 'Led by me', '${omnium}', NULL, '${leader}', 1, '2098-06-01'),
      ('${past}', 'Past', '${omnium}', NULL, NULL, 1, '2097-12-31'),
      ('${club}', 'Club', '${clubEvent}', NULL, NULL, 1, '2098-06-01'),
      ('${undated}', 'Undated', '${omnium}', NULL, NULL, 1, NULL);

    SET LOCAL ROLE authenticated;
    ${as(leader)}
    ${move(free, team, true)}
    ${move(free, team, true)}
    ${teamOf('added', free)}
    ${move(ledByMe, team, true)}
    ${teamOf('added-own', ledByMe)}
    ${move(undated, team, true)}
    ${teamOf('added-undated', undated)}
    ${refused('takes-from-team', onOther, team, true, 'P0001')}
    ${refused('takes-from-leader', ledByOther, team, true, 'P0001')}
    ${refused('takes-past-season', past, team, true, 'P0001')}
    ${refused('takes-club-shift', club, team, true, 'P0001')}
    ${refused('adds-to-other-team', free, otherTeam, true, '42501')}
    ${refused('removes-from-other-team', onOther, otherTeam, false, '42501')}
    ${refused('uses-club-team', club, clubTeam, true, '42501')}
    ${move(onOther, team, false)}
    ${teamOf('other-team-kept', onOther)}
    ${move(free, team, false)}
    ${teamOf('removed', free)}
    ${as(formerLeader)}
    ${refused('no-longer-a-leader', free, formerTeam, true, '42501')}
    ${as(volunteer)}
    ${refused('volunteer', free, team, true, '42501')}
    RESET ROLE;
    SET LOCAL ROLE anon;
    ${refused('anonymous', free, team, true, '42501')}
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    `added|${team}`, `added-own|${team}`, `added-undated|${team}`,
    'takes-from-team|refused', 'takes-from-leader|refused', 'takes-past-season|refused', 'takes-club-shift|refused',
    'adds-to-other-team|refused', 'removes-from-other-team|refused', 'uses-club-team|refused',
    `other-team-kept|${otherTeam}`, 'removed|none',
    'no-longer-a-leader|refused', 'volunteer|refused', 'anonymous|refused',
  ]);
});

test('only the domain function writes an event’s domain, and domains stay unique and well-formed', () => {
  const admin = '00000000-0000-4000-8000-000000000c01';
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const refused = (label, statement, codes = 'insufficient_privilege') => `
    DO $$ BEGIN
      ${statement};
      RAISE EXCEPTION '${label} was allowed';
    EXCEPTION WHEN ${codes} THEN NULL; END $$;
    SELECT '${label}|refused';`;
  const results = sql('fresh', ['-qAtc', `
    BEGIN;
    GRANT SELECT ON public.events TO authenticated;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ('${admin}', 'dm-admin@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    SELECT 'omnium|' || domain_status || '|' || domain_dns::text || '|' || (domain IS NULL) FROM public.events WHERE id = '${omnium}';
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    INSERT INTO public.events (slug, name) VALUES ('domain-club', 'Domain Club');
    SELECT 'admin-insert|ok';
    ${refused('admin-insert-domain', `INSERT INTO public.events (slug, name, domain, domain_status) VALUES ('sneaky', 'Sneaky', 'sneaky.example', 'connected')`)}
    ${refused('admin-update-domain', `UPDATE public.events SET domain = 'sneaky.example', domain_status = 'connected' WHERE slug = 'domain-club'`)}
    UPDATE public.events SET name = 'Domain Club 2027' WHERE slug = 'domain-club';
    SELECT 'admin-rename|' || name FROM public.events WHERE slug = 'domain-club';
    RESET ROLE;
    UPDATE public.events SET domain = 'volunteer.club.example', domain_status = 'pending' WHERE slug = 'domain-club';
    SELECT 'service-write|ok';
    ${refused('duplicate-domain', `UPDATE public.events SET domain = 'volunteer.club.example', domain_status = 'pending' WHERE id = '${omnium}'`, 'unique_violation')}
    ${refused('uppercase-domain', `UPDATE public.events SET domain = 'Club.Example' WHERE slug = 'domain-club'`, 'check_violation')}
    ${refused('domain-without-status', `UPDATE public.events SET domain_status = 'none' WHERE slug = 'domain-club'`, 'check_violation')}
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'omnium|none|[]|true',
    'admin-insert|ok',
    'admin-insert-domain|refused',
    'admin-update-domain|refused',
    'admin-rename|Domain Club 2027',
    'service-write|ok',
    'duplicate-domain|refused',
    'uppercase-domain|refused',
    'domain-without-status|refused',
  ]);
});

test("a volunteer signs the waiver of the shift's event", { timeout: 180000 }, () => {
  bootstrap('event_waiver');
  for (const patch of baselinePatches) apply('event_waiver', patch);
  for (const file of migrations) apply('event_waiver', `${migrationDirectory}/${file}`);
  const club = '00000000-0000-4000-8000-000000000e21';
  const draft = '00000000-0000-4000-8000-000000000e22';
  const signer = '00000000-0000-4000-8000-000000000e11';
  const omniumSigner = '00000000-0000-4000-8000-000000000e12';
  const clubShift = '00000000-0000-4000-8000-000000000e31';
  const omniumShift = '00000000-0000-4000-8000-000000000e32';
  const draftShift = '00000000-0000-4000-8000-000000000e33';
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const results = sql('event_waiver', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users (id, email) VALUES
      ('${signer}', 'event-waiver@example.invalid'),
      ('${omniumSigner}', 'omnium-waiver@example.invalid');
    UPDATE public.profiles
      SET emergency_contact_name = 'Pat Contact', emergency_contact_phone = '555-0100'
      WHERE id IN ('${signer}', '${omniumSigner}');
    INSERT INTO public.events (id, slug, name, status) VALUES
      ('${club}', 'event-waiver-club', 'Club Crit', 'live'),
      ('${draft}', 'event-waiver-draft', 'Draft Crit', 'draft');
    INSERT INTO public.waiver_settings (event_id, waiver_text, version) VALUES
      ('${club}', 'Club Crit waiver', 4),
      ('${draft}', 'Draft Crit waiver', 4);
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, event_id) VALUES
      ('${clubShift}', 'Club marshal', CURRENT_DATE, 2, '${club}'),
      ('${omniumShift}', 'Omnium marshal', CURRENT_DATE, 2, '${omnium}'),
      ('${draftShift}', 'Draft marshal', CURRENT_DATE, 2, '${draft}');
    GRANT SELECT ON public.waiver_settings, public.waivers TO authenticated;

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${signer}', true);
    SELECT sign_event_waiver(
      (SELECT jsonb_build_object('version', version::text, 'is_minor', false, 'signature_name', 'Club Signer')
       FROM public.waiver_settings WHERE event_id = '${club}'),
      '${club}');
    SELECT 'club-row|' || event_id || '|' || waiver_version || '|' || waiver_text
      FROM public.waivers WHERE volunteer_id = '${signer}';
    RESET ROLE;
    SELECT 'omnium-open|' || public.has_applicable_waiver('${signer}', CURRENT_DATE);
    SELECT 'club-covered|' || public.has_applicable_waiver('${signer}', CURRENT_DATE, '${club}');
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${signer}', true);
    SELECT 'status|' || public.event_waiver_is_current('${club}')
      || '|' || public.volunteer_waiver_is_current()
      || '|' || public.volunteer_waiver_is_current('${clubShift}');
    DO $$ BEGIN
      BEGIN
        PERFORM public.sign_event_waiver('{"version":"1","is_minor":false,"signature_name":"Nope"}'::jsonb, '${club}'::uuid);
      EXCEPTION WHEN raise_exception THEN RETURN; END;
      RAISE EXCEPTION 'An old waiver version was accepted';
    END $$;
    SELECT 'wrong-version|refused';
    SELECT 'still-one|' || count(*) FROM public.waivers WHERE volunteer_id = '${signer}';
    DO $$ BEGIN
      BEGIN
        PERFORM public.sign_event_waiver('{"version":"4","is_minor":false,"signature_name":"Draft"}'::jsonb, '${draft}'::uuid);
      EXCEPTION WHEN raise_exception THEN RETURN; END;
      RAISE EXCEPTION 'A draft event waiver was accepted';
    END $$;
    SELECT 'draft|refused';
    RESET ROLE;
    INSERT INTO public.waivers (
      volunteer_id, signature_name, waiver_version, waiver_text, declared_minor, age_assessment_date, event_id
    ) VALUES (
      '${signer}', 'Draft Signer', 4, 'Draft Crit waiver', false, CURRENT_DATE, '${draft}'
    );
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${signer}', true);
    DO $$ BEGIN
      BEGIN
        PERFORM public.confirm_volunteer_signup('${draftShift}');
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM = 'Volunteer role not found' THEN RETURN; END IF;
        RAISE;
      END;
      RAISE EXCEPTION 'A draft event signup was accepted';
    END $$;
    SELECT 'draft-signup|refused';
    SELECT 'confirm-club|' || (public.confirm_volunteer_signup('${clubShift}')->>'created');

    SELECT set_config('request.jwt.claim.sub', '${omniumSigner}', true);
    SELECT public.sign_volunteer_waiver(
      (SELECT jsonb_build_object('version', version::text, 'is_minor', false, 'signature_name', 'Omnium Signer')
       FROM public.waiver_settings WHERE id = 1));
    SELECT 'omnium-row|' || (event_id = '${omnium}')
      FROM public.waivers WHERE volunteer_id = '${omniumSigner}';
    DO $$ BEGIN
      BEGIN
        PERFORM public.confirm_volunteer_signup('${clubShift}');
      EXCEPTION WHEN raise_exception THEN RETURN; END;
      RAISE EXCEPTION 'An Omnium waiver confirmed a club shift';
    END $$;
    SELECT 'club-needs-its-waiver|refused';
    SELECT 'confirm-omnium|' || (public.confirm_volunteer_signup('${omniumShift}')->>'created');
    RESET ROLE;
    SELECT 'grants|'
      || has_function_privilege('anon', 'public.sign_event_waiver(jsonb,uuid)', 'EXECUTE')
      || '|' || has_function_privilege('authenticated', 'public.record_volunteer_waiver(uuid,date,jsonb,uuid)', 'EXECUTE')
      || '|' || has_function_privilege('authenticated', 'public.sign_event_waiver(jsonb,uuid)', 'EXECUTE')
      || '|' || has_function_privilege('authenticated', 'public.event_waiver_is_current(uuid)', 'EXECUTE')
      || '|' || has_function_privilege('anon', 'public.has_applicable_waiver(uuid,date,uuid)', 'EXECUTE');
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    `club-row|${club}|4|Club Crit waiver`,
    'omnium-open|false',
    'club-covered|true',
    'status|true|false|true',
    'wrong-version|refused',
    'still-one|1',
    'draft|refused',
    'draft-signup|refused',
    'confirm-club|true',
    'omnium-row|true',
    'club-needs-its-waiver|refused',
    'confirm-omnium|true',
    'grants|false|false|true|true|false',
  ]);
});

test('a signed-in volunteer sees shifts of live events only', { timeout: 180000 }, async () => {
  bootstrap('live_shifts');
  for (const patch of baselinePatches) apply('live_shifts', patch);
  for (const file of migrations) apply('live_shifts', `${migrationDirectory}/${file}`);
  const id = (suffix) => `00000000-0000-4000-8000-000000000${suffix}`;
  const [volunteer, holder, owner, admin, leader, teamLeader, liveEvent, draftEvent, otherEvent,
    liveShift, draftShift, otherShift, teamShift, omniumShift, team, held, liveSignup, cancelled, assigned] =
    ['f01', 'f02', 'f03', 'f04', 'f05', 'f06', 'f11', 'f12', 'f13', 'f21', 'f22', 'f23', 'f24', 'f25', 'f31', 'f41', 'f42', 'f43', 'f44'].map(id);
  const omnium = 'b0000000-0000-4000-8000-000000000001';
  const shifts = [liveShift, draftShift, otherShift, teamShift, omniumShift].map((value) => `'${value}'`).join(', ');
  const refused = (label, statement) => `
    DO $$ BEGIN
      BEGIN
        ${statement};
      EXCEPTION WHEN insufficient_privilege THEN RETURN; END;
      RAISE EXCEPTION '${label} was allowed';
    END $$;
    SELECT '${label}|refused';`;
  const names = (label) => `SELECT '${label}|' || coalesce(string_agg(name, ',' ORDER BY name), '')
    FROM public.volunteer_roles WHERE id IN (${shifts});`;
  const results = sql('live_shifts', ['-qAtc', `
    BEGIN;
    GRANT SELECT, UPDATE ON public.volunteer_roles TO authenticated;
    GRANT SELECT ON public.volunteer_roles TO anon;
    GRANT SELECT ON public.volunteer_leader_domains TO authenticated;
    GRANT SELECT, INSERT, UPDATE ON public.signups TO authenticated;
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
      ('${volunteer}', 'ls-volunteer@example.invalid', '{}'),
      ('${holder}', 'ls-holder@example.invalid', '{}'),
      ('${owner}', 'ls-owner@example.invalid', '{}'),
      ('${admin}', 'ls-admin@example.invalid', '{}'),
      ('${leader}', 'ls-leader@example.invalid', '{}'),
      ('${teamLeader}', 'ls-team@example.invalid', '{}');
    UPDATE public.profiles SET role = 'admin' WHERE id = '${admin}';
    UPDATE public.profiles SET role = 'volunteer_leader' WHERE id IN ('${leader}', '${teamLeader}');
    INSERT INTO public.events (id, slug, name, status) VALUES
      ('${liveEvent}', 'live-shifts-club', 'Live Club', 'live'),
      ('${draftEvent}', 'live-shifts-draft', 'Draft Club', 'draft'),
      ('${otherEvent}', 'live-shifts-other', 'Other Draft', 'draft');
    INSERT INTO public.event_owners (event_id, profile_id) VALUES ('${draftEvent}', '${owner}');
    INSERT INTO public.volunteer_leader_domains (id, name, event_id, leader_id)
      VALUES ('${team}', 'Draft team', '${draftEvent}', '${teamLeader}');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, event_id) VALUES
      ('${liveShift}', 'Club marshal', CURRENT_DATE, 2, '${liveEvent}'),
      ('${otherShift}', 'Other draft', CURRENT_DATE, 2, '${otherEvent}'),
      ('${omniumShift}', 'Omnium marshal', CURRENT_DATE, 2, '${omnium}');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, event_id, leader_id) VALUES
      ('${draftShift}', 'Draft marshal', CURRENT_DATE, 2, '${draftEvent}', '${leader}');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, event_id, domain_id) VALUES
      ('${teamShift}', 'Team draft', CURRENT_DATE, 2, '${draftEvent}', '${team}');
    INSERT INTO public.waiver_settings (event_id, waiver_text, version) VALUES
      ('${liveEvent}', 'Live waiver', 1),
      ('${draftEvent}', 'Draft waiver', 1);
    INSERT INTO public.waivers (
      volunteer_id, signature_name, waiver_version, waiver_text, declared_minor, age_assessment_date, event_id
    ) VALUES
      ('${volunteer}', 'Live Signer', 1, 'Live waiver', false, CURRENT_DATE, '${liveEvent}'),
      ('${volunteer}', 'Draft Signer', 1, 'Draft waiver', false, CURRENT_DATE, '${draftEvent}');
    INSERT INTO public.signups (id, volunteer_id, role_id, status) VALUES
      ('${held}', '${holder}', '${draftShift}', 'confirmed');

    SET LOCAL ROLE anon;
    ${names('anon')}

    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${volunteer}', true);
    ${names('volunteer')}
    ${refused('draft-insert', `INSERT INTO public.signups (volunteer_id, role_id, status) VALUES ('${volunteer}', '${draftShift}', 'confirmed')`)}
    INSERT INTO public.signups (id, volunteer_id, role_id, status)
      VALUES ('${liveSignup}', '${volunteer}', '${liveShift}', 'confirmed');
    SELECT 'live-insert|confirmed';
    ${refused('move-onto-draft', `UPDATE public.signups SET role_id = '${draftShift}' WHERE id = '${liveSignup}'`)}
    RESET ROLE;

    INSERT INTO public.signups (id, volunteer_id, role_id, status)
      VALUES ('${cancelled}', '${volunteer}', '${draftShift}', 'cancelled');
    SET LOCAL ROLE authenticated;
    SELECT set_config('request.jwt.claim.sub', '${volunteer}', true);
    ${names('cancelled-hidden')}
    ${refused('cancelled-confirm', `UPDATE public.signups SET status = 'confirmed' WHERE id = '${cancelled}'`)}

    SELECT set_config('request.jwt.claim.sub', '${holder}', true);
    ${names('holder')}
    WITH changed AS (UPDATE public.signups SET phone = '555-0199' WHERE id = '${held}' RETURNING phone)
      SELECT 'holder-phone|' || phone FROM changed;

    SELECT set_config('request.jwt.claim.sub', '${owner}', true);
    ${names('owner')}
    INSERT INTO public.signups (id, volunteer_id, role_id, status)
      VALUES ('${assigned}', '${volunteer}', '${teamShift}', 'confirmed');
    SELECT 'owner-assign|ok';

    SELECT set_config('request.jwt.claim.sub', '${admin}', true);
    ${names('admin')}

    SELECT set_config('request.jwt.claim.sub', '${leader}', true);
    ${names('leader')}
    WITH changed AS (UPDATE public.volunteer_roles SET positions_total = 4 WHERE id = '${draftShift}' RETURNING 1)
      SELECT 'leader-edit|' || count(*) FROM changed;

    SELECT set_config('request.jwt.claim.sub', '${teamLeader}', true);
    ${names('team-leader')}
    RESET ROLE;
    SELECT 'grants|'
      || has_function_privilege('anon', 'public.current_volunteer_holds_shift(uuid)', 'EXECUTE')
      || '|' || has_function_privilege('authenticated', 'public.current_volunteer_holds_shift(uuid)', 'EXECUTE')
      || '|' || has_function_privilege('anon', 'public.current_volunteer_already_confirmed(uuid,uuid)', 'EXECUTE')
      || '|' || has_function_privilege('authenticated', 'public.current_volunteer_already_confirmed(uuid,uuid)', 'EXECUTE')
      || '|' || has_function_privilege('anon', 'public.shift_event_is_live(uuid)', 'EXECUTE')
      || '|' || has_function_privilege('authenticated', 'public.shift_event_is_live(uuid)', 'EXECUTE')
      || '|' || has_function_privilege('anon', 'public.lock_new_signup_event()', 'EXECUTE')
      || '|' || has_function_privilege('authenticated', 'public.lock_new_signup_event()', 'EXECUTE');
    ROLLBACK;
  `]);
  expect(results.status, results.stderr).toBe(0);
  expect(results.stdout.trim().split('\n').filter((line) => line.includes('|'))).toEqual([
    'anon|Club marshal,Omnium marshal',
    'volunteer|Club marshal,Omnium marshal',
    'draft-insert|refused',
    'live-insert|confirmed',
    'move-onto-draft|refused',
    'cancelled-hidden|Club marshal,Omnium marshal',
    'cancelled-confirm|refused',
    'holder|Club marshal,Draft marshal,Omnium marshal',
    'holder-phone|555-0199',
    'owner|Club marshal,Draft marshal,Omnium marshal,Team draft',
    'owner-assign|ok',
    'admin|Club marshal,Draft marshal,Omnium marshal,Other draft,Team draft',
    'leader|Club marshal,Draft marshal,Omnium marshal',
    'leader-edit|1',
    'team-leader|Club marshal,Omnium marshal,Team draft',
    'grants|false|true|false|true|false|false|false|false',
  ]);

  const lockEvent = id('f51');
  const lockShift = id('f52');
  const seeded = sql('live_shifts', ['-c', `
    INSERT INTO public.events (id, slug, name, status) VALUES ('${lockEvent}', 'lock-shifts', 'Lock Club', 'live');
    INSERT INTO public.volunteer_roles (id, name, event_date, positions_total, event_id)
      VALUES ('${lockShift}', 'Lock marshal', CURRENT_DATE, 1, '${lockEvent}');
  `]);
  expect(seeded.status, seeded.stderr).toBe(0);
  const lockSession = spawn('docker', ['exec', '-i', name, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'live_shifts'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let heldOutput = '';
  lockSession.stdout.on('data', (chunk) => { heldOutput += chunk; });
  lockSession.stderr.on('data', (chunk) => { heldOutput += chunk; });
  lockSession.stdin.write(`BEGIN;\nSELECT public.shift_event_is_live('${lockShift}');\nSELECT pg_sleep(20);\nROLLBACK;\n`);
  lockSession.stdin.end();
  let locked = false;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const look = sql('live_shifts', ['-Atc', `SELECT EXISTS (
      SELECT 1 FROM pg_locks
      WHERE relation = 'public.events'::regclass AND mode = 'RowShareLock' AND granted)`]);
    if (look.stdout.trim() === 't') {
      locked = true;
      break;
    }
    await setTimeout(200);
  }
  expect(locked, heldOutput).toBe(true);
  const blocked = sql('live_shifts', ['-c', `SET lock_timeout = '3s'; UPDATE public.events SET status = 'draft' WHERE id = '${lockEvent}';`]);
  expect(blocked.status, blocked.stderr).not.toBe(0);
  expect(blocked.stderr).toContain('lock timeout');
  sql('live_shifts', ['-c', `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
    WHERE pid <> pg_backend_pid() AND query LIKE '%pg_sleep%'`]);
  lockSession.kill('SIGTERM');
  let released = null;
  for (let attempt = 0; attempt < 25; attempt += 1) {
    released = sql('live_shifts', ['-c', `SET lock_timeout = '1s'; UPDATE public.events SET status = 'draft' WHERE id = '${lockEvent}';`]);
    if (released.status === 0) break;
    await setTimeout(200);
  }
  expect(released.status, released.stderr).toBe(0);
});

test('only administrators get aggregate outcomes and copied shifts lose endorsements', () => {
  const admin = randomUUID(), person = randomUUID(), shift = randomUUID();
  const result = sql('fresh', ['-qAtc', `
    BEGIN;
    INSERT INTO auth.users(id,email) VALUES ('${admin}','outcomes-admin@example.invalid'), ('${person}','outcomes-test@example.invalid');
    UPDATE profiles SET role='admin' WHERE id='${admin}';
    INSERT INTO volunteer_roles(id,name,event_date,start_time,end_time,positions_total,critical_positions_required,first_time_friendly)
      VALUES ('${shift}','Example','2085-06-22','08:00','10:00',4,3,true);
    INSERT INTO volunteer_roles(name,event_date,start_time,end_time,positions_total,reviewed_shift_id,first_time_friendly)
      VALUES ('Copied','2084-06-22','08:00','10:00',4,'${shift}',true);
    SELECT first_time_friendly FROM volunteer_roles WHERE name='Copied' AND event_date='2084-06-22';
    INSERT INTO signups(role_id,volunteer_id) SELECT id,'${person}' FROM volunteer_roles WHERE id='${shift}' OR (name='Copied' AND event_date='2084-06-22');
    INSERT INTO setup_receipts VALUES (gen_random_uuid(),'2085-06-22 12:00+00');
    SELECT has_function_privilege('anon','public.volunteer_outcomes(date,date)','EXECUTE'),
      has_table_privilege('authenticated','public.setup_receipts','SELECT');
    SET LOCAL ROLE authenticated;
    SET LOCAL request.jwt.claim.sub = '${person}';
    DO $$ BEGIN
      PERFORM volunteer_outcomes('2085-06-22','2085-06-22');
      RAISE EXCEPTION 'unexpected access';
    EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
    SET LOCAL request.jwt.claim.sub = '${admin}';
    SELECT volunteer_outcomes('2085-06-22','2085-06-22');
    ROLLBACK;
  `]);
  expect(result.status, result.stderr).toBe(0);
  const lines = result.stdout.trim().split('\n');
  expect(lines.slice(0,2)).toEqual(['f','f|f']);
  expect(JSON.parse(lines[2])).toMatchObject({spots:4,confirmed:1,critical:2,required:3,people:1,returning:1,inquiries:1});
  expect(lines[2]).not.toContain(person);
});
