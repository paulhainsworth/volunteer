# Database migrations

See the [SQL layout](../README.md) for bootstrap prerequisites, historical patches, and operational scripts.

Run migrations against your Supabase database so the app schema is up to date.

The [admin management retirement migration](20261118001300_retire_admin_affiliation_and_nica_management.sql) removes client access to creating affiliations and managing NICA beneficiaries. It preserves existing affiliation rows and historical mappings. If the management UI is deployed, roll out the restored frontend before applying this migration so admins do not see controls they can no longer use. Deploy the restored coach digest to return its reporting to the original team list.

**Populated clinic tables require two steps.** Apply [the clinic year column](20261218000000_add_clinic_year.sql) first. Follow the [clinic rollout](../../docs/operations.md#roll-out-clinic-registration-by-year) to verify existing years before applying [the reservation change](20261218000100_scope_clinic_registrations_by_year.sql). Empty tables need no intervention.

[Shift guidance and outcomes](20270106100000_shift_guidance_and_outcomes.sql) adds public shift guidance, clears copied endorsements, restricts setup receipts and adds an admin report. Apply it before deploying the updated inquiry function or frontend. See the [rollout checks](../../docs/operations.md#shift-guidance-and-outcomes).

## Option A: Supabase Dashboard (SQL Editor)

1. Open your project in [Supabase Dashboard](https://supabase.com/dashboard) → **SQL Editor**.
2. Paste and run the contents of the migration file(s) you need (e.g. `20260125000000_add_waiver_parent_columns.sql`).

## Option B: Supabase CLI

From the project root:

```bash
supabase db push
```

or, if you use migration history:

```bash
supabase migration up
```

## Required migration: parent/guardian columns on `waivers`

If you see **"Could not find the 'parent_guardian_email' column of 'waivers'"** when a minor signs the waiver, run the migration that adds parent consent columns:

**File:** `20260125000000_add_waiver_parent_columns.sql`

You can copy its contents into the SQL Editor and run it once per project (e.g. local, staging, production).

## Shift reminders

**File:** `20261130000000_add_shift_reminders.sql`

Adds the `shift_reminders_enabled` switch to `email_digest_settings`, the `shift_reminder_sends` ledger, and the service-role functions `claim_shift_reminders` and `release_shift_reminder`. Deploy `send-shift-reminders` and schedule it afterwards. See [shift reminder rollout](../../docs/operations.md#shift-reminder-rollout).

## Shift hand-offs

**File:** `20261130000100_add_shift_handoffs.sql`

Adds `shift_handoffs` with `create_shift_handoff`, `cancel_shift_handoff`, `get_shift_handoff`, and `accept_shift_handoff`, and extends `claim_volunteer_mail` with the hand-off notices. Apply it after `20261130000000_add_shift_reminders.sql` and redeploy `send-email`. See [shift hand-off rollout](../../docs/operations.md#shift-hand-off-rollout).

## Season copy

**File:** `20261207000000_add_copy_volunteer_shifts.sql`

Adds `copy_volunteer_shifts(jsonb)`, which administrators call from **Users → Season rollover** to copy a past season's shifts. It inserts all rows in one transaction under an advisory lock, skips shifts that already exist with the same name, date or month, and start time, and sets `id`, `created_by`, and timestamps on the server. Apply it before deploying the frontend that calls it. See [season rollover](../../docs/operations.md#start-a-new-volunteer-roster-year).

## Events

**File:** `20261210120000_add_events.sql`

Adds `events` (with Berkeley Omnium as the first, live event) and `event_owners`, and an `event_id` on `volunteer_roles`, `volunteer_leader_domains` and `race_meeting_points`. Existing rows and any insert without an event go to Berkeley Omnium, so current screens and functions are unchanged. Owners get new permissive policies limited to their own events; no existing policy changes. Only administrators can create events or add owners. It needs no function redeploy or frontend change.

## Per-event waiver and season

**File:** `20261210130000_add_event_waiver_and_season.sql`

Gives `waiver_settings` and `volunteer_season` one row per event (Berkeley Omnium keeps `id = 1`; new rows number from 2) and adds `event_id` to `waivers`. The public shift list, the archived-shift guard and shift reminders use the season of each shift's own event; the season preview counts Berkeley Omnium shifts; `has_applicable_waiver` counts only waivers signed for Berkeley Omnium. Owners may update their own event's waiver and season and read waivers signed for it. Apply it before deploying the frontend that filters embedded waivers by `event_id`.

## Berkeley Omnium season copy and team count

**File:** `20261211090000_scope_omnium_season_copy_and_team_count.sql`

`copy_volunteer_shifts` always copies into Berkeley Omnium and only treats Berkeley Omnium shifts as already existing; `get_my_team_volunteer_count` counts Berkeley Omnium signups only. Apply it before any other event has shifts.

## Event template copy

**File:** `20261211100000_add_event_template_copy.sql`

Adds `copy_event_template(uuid)`, which an administrator or the event's owner calls to give an empty draft event a copy of Berkeley Omnium's teams and current-season shifts. Copies get new ids, no leaders, and shifts point at the copied teams; Berkeley Omnium rows are only read. It refuses Berkeley Omnium itself, live events and events that already have shifts or teams. Team names become unique per event instead of across all events. Visitors who are not signed in see shifts and teams of live events only, so a draft stays private. Apply it before deploying the frontend that calls it.

## Event waiver editor

**File:** `20261211110000_add_save_event_waiver.sql`

Adds `save_event_waiver(uuid, text)`, which an administrator or the event's owner calls from the event page to set the event's own waiver text. The first save creates the event's `waiver_settings` row at version 1; each changed text raises the version, and saving the same text keeps it. It refuses Berkeley Omnium's waiver, blank text and text over 50,000 characters. Apply it before deploying the frontend that calls it.

## Event site waiver

**File:** `20261211140000_sign_event_waiver.sql`

A volunteer on another event's site signs that event's waiver. `sign_event_waiver(jsonb, uuid)` records the signature against a live event's current `waiver_settings` row, and `event_waiver_is_current(uuid)` reports whether that signature is current. Confirming a shift checks and records the shift's own event. Signing and confirming lock the event row and refuse an event that is not live. A signup for an event that is not live returns the same error as a missing shift. Berkeley Omnium still uses `sign_volunteer_waiver(jsonb)` and waiver settings id 1. A signature for one event does not satisfy another. Apply it before deploying the event-site waiver page.

## Live event shift listings

**File:** `20261211150000_live_event_shift_listings.sql`

A signed-in volunteer is offered shifts of live events only. Anonymous visitors already had that limit. Owners, administrators, a shift's leader, that shift's team leader, and a volunteer who has a confirmed signup on the shift still see a draft. A cancelled signup does not. A volunteer cannot insert a new confirmed signup, or newly confirm one, on an event that is not live, and cannot move a confirmed seat onto a draft. That new confirmation locks the event row, so it cannot pass a status change. Volunteers cannot call that lock themselves. An already confirmed signup can still be updated, and owners and administrators can still assign people on a draft. Apply it before deploying the shift list that hides signup until the event is live and reads that status again each time the list loads. A failed read hides signup until a later read shows the event is live.

## Club event hand-off waiver

**File:** `20261228100000_handoff_event_waiver.sql`

Replaces `accept_shift_handoff` so it checks the waiver of the shift's own event instead of Berkeley Omnium's, and `get_shift_handoff` so it returns `eventId`. Grants are unchanged. Apply it before deploying the frontend that uses `eventId`; the older frontend keeps working with it.

## Owner email failed sends

**File:** `20261229100000_event_mail_failed_sends.sql`

Adds `failed_at` to `event_mail_sends` and replaces `claim_event_mail` so a send that reached no one (`failed_at` set and never delivered) no longer counts toward an event's 10 messages in 24 hours. A send still going out, one that reached someone, and one delivered on a retry all still count. Retrying a send that reached no one is checked against the limit again. Grants are unchanged. Apply it before deploying the `send-event-email` that writes `failed_at`; the current function keeps working with it.

## Leaders cannot edit profiles

**File:** `20261230100000_leaders_cannot_edit_profiles.sql`

Drops the policy "Users, admins, or leaders can update profiles", which let any volunteer leader change a profile. Only production had it; elsewhere this does nothing. Volunteers still edit their own profile and administrators edit any. Deploy the frontend first: the older My Roles page saves a leader's name and email edits to the profile, and without the policy it would report them saved when they weren't.

## Leaders choose team roles

**File:** `20261230110000_leaders_choose_team_roles.sql`

Adds `set_my_team_role(role, team, on team)`, which lets a signed-in leader add a role to, or remove it from, a Berkeley Omnium team they lead. They can add only a role in the current season with no team and no other leader. The table policies are unchanged; they refuse both moves when a leader updates the table directly. Applied to staging and production on 2026-12-25, before the My Roles page that calls it.

## Profile updated_at

**File:** `20261231100000_profiles_updated_at.sql`

Adds `profiles.updated_at` and the trigger that keeps it current. Production has both from a manual script, so the migration changes nothing there; staging and new databases lack them, and `create-leader` fails for a person who already has an account without the column. Existing profiles get the time the migration runs.

## Event setup progress

**File:** `20270101100000_event_setup_progress.sql`

Adds `events.race_day` and `events.shifts_checked_at`, both empty for existing events, and two functions for an event's owners and administrators. `move_event_shifts(event, from, to)` moves every dated shift by the days between the two race days, moves month-only shifts by whole months, records the new race day, and refuses a repeat of the same move. `mark_event_shifts_checked(event)` records that the owner looked through the shifts. Both refuse Berkeley Omnium. Direct updates of the columns stay blocked by the column grants. Apply it before the frontend that reads the columns.

## Run an event again

**File:** `20270102100000_repeat_event.sql`

Adds `events.repeat_of`, empty for existing events and unique, and `repeat_event(event, name, race_day)` for an event's owners and administrators. Once the event is over, it creates a draft event with copies of the teams, shifts, waiver text (as version 1), owners and reply address, with dates moved to the new race day and no leaders. It refuses Berkeley Omnium, an event that isn't over, a race day that isn't in the future, and a second repeat. It also replaces `set_event_status`: opening signups on a repeated event that has no domain moves the old event's connected domain to it. Apply it before the frontend, because the event page can't load without `repeat_of`.

## Delete a draft event

**File:** `20270103100000_delete_draft_event.sql`

Adds `delete_draft_event(event)` for administrators. It deletes a draft event with its shifts, teams, owners, waiver text and reply address. It refuses Berkeley Omnium, a live event, an event with a web address, and an event with any signup (cancelled ones too) or signed waiver. It changes no existing data. Apply it before the frontend that shows the button.

## Race-day check-in

**File:** `20270104100000_shift_check_ins.sql`

Adds `shift_check_ins`, one row per confirmed signup marked as arrived, with the time and who marked it. App roles can't read or write the table. `get_shift_check_ins(event, date)` and `set_shift_check_in(signup, here)` work for administrators, the event's owners, the shift's leader and its team's leader. Check-in opens on the day of the shift (Pacific time), marking someone twice keeps the first time, and deleting a signup deletes its check-in. It changes no existing data. Apply it before the frontend that shows the page.

## Close finished shifts

**File:** `20270105100000_close_finished_shifts.sql`

Replaces `confirm_volunteer_signup` so a volunteer can't sign up for a shift that is over. The cutoff matches shift hand-offs: a timed shift closes at its end time, one with no times or that runs past midnight closes with its day (Pacific time), and a month-long job closes with its month. A seat already held is returned as before. Administrators, event owners and leaders can still add someone afterwards. It changes no existing data and keeps the function's grants. It works with the frontend before or after it.

## Event domains

**File:** `20261211120000_add_event_domains.sql`

Adds `domain`, `domain_status` (`none`, `pending` or `connected`), `domain_dns` (the DNS records the owner must set) and `domain_checked_at` to `events`. Domains are unique, lowercase hostnames, and a domain always has a status. Signed-in users may insert only `id`, `slug`, `name` and `status` and update only `slug`, `name`, `status` and `updated_at`, so only the `manage-event-domain` function (service role) writes the domain columns. Berkeley Omnium gets the defaults. Apply it before deploying `manage-event-domain`.
