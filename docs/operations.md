# Volunteer hub operations

Use the [production readiness roadmap](../PRODUCTION_READINESS_ROADMAP.md) for release gates. Use synthetic records and approved test recipients for rehearsals.

## Start a new volunteer roster year

To reuse last year's shifts, first open **Users → More → Start a new season**, enter the year in **Copy shifts from**, and select **Load shifts**. Each event day defaults to the same weekday about a year later, such as Saturday, June 13, 2026 to Saturday, June 12, 2027. Change any date if the event moves. Month-only shifts keep their month. Review the count and list, confirm, and select **Copy**. The shifts are created together in one locked database transaction, with the same domain, leader, times, location, and spots, and without signups. A shift already present in the new year with the same name, date, and start time is skipped, so copying twice, or two admins copying at once, adds nothing. Admin notes on shifts are not copied; add them again on the new shifts if they still apply.

Then start the new roster. On the same page, enter the first active roster year, and select **Preview rollover**. Review the shift, volunteer, and staff counts. Confirm and start the new roster when you are ready. For 2027, shifts scheduled before January 1, 2027 move to history. Fully undated shifts stay available and can be scheduled separately.

Volunteers with only prior confirmed shifts move to **Users → Past seasons** and are excluded from the default mailing lists. A confirmed active-season signup brings them back. Admins and volunteer leaders keep their roles and team assignments. Accounts, signups, and waivers stay on file. The roster year and the year in website messages are set independently.

From the admin **Dashboard**, select a shift under **Fill these first**, or open a day and select one there. The Shifts page expands and focuses that shift so you can review assignments or add a volunteer.

In **Users**, choose a shift from the **Any shift** menu to find everyone with a confirmed signup for it, including people from past seasons. Turn on **Past seasons** to list only those people. Open a person to see their upcoming and past shifts, assign or remove one, change their access, or send a waiver reminder. **More → Export shift roster** downloads the matched shift when one is chosen.

**Users → NICA teams** shows each team's progress toward 10 volunteer spots, its coaches, and its roster PDF. Add or edit coaches there, and turn their daily email on or off.

## Update website messages for the next Omnium

Sign in as an administrator and open **Communications → Edit website messages**. Set the event year, edit the welcome and thank-you copy, and select **Publish messages**. Use `{year}` in a message to insert the saved event year. Clear the Volunteer shifts banner or homepage thank-you to hide it. The Opportunities banner appears to signed-out visitors when open critical shifts match their filters.

Publishing changes the website copy. The event year also names the event in sign-in, welcome, daily summary and NICA digest emails, the NICA PDF export and the waiver reminder template, such as "2027 Berkeley Omnium"; with no year set they say "Berkeley Omnium". The fundraising figures on the homepage describe the 2026 event. Add the published race weekend to `raceDatesByYear` in [raceDays.js](../src/lib/raceDays.js) when preparing a new season, and mirror the dates in `raceByDate` in [meeting-point.ts](../supabase/functions/_shared/meeting-point.ts) for emails, then redeploy `send-email` and `send-shift-reminders`; a test fails until the two match. Leaders and admins set each race day's meeting place and street address under **Race-day meeting points** on their dashboards; shift pages, calendar files and volunteer emails use it right away. Three other places carry the year and race dates as fixed text: the crawler summary and the race events in the structured data (`application/ld+json`) in [index.html](../index.html), the kids clinic date and its structured-data event in [kids.html](../kids.html) and [KidsClinic.svelte](../src/routes/KidsClinic.svelte), and the kids clinic confirmation email in [submit-kids-clinic-signup](../supabase/functions/submit-kids-clinic-signup/index.ts), which needs a function deploy. The staff contacts directory at `/contacts` stays open until the end of the last race day, set in [contactsAvailability.js](../src/lib/contactsAvailability.js) and [route-boot.js](../public/route-boot.js); move both to the new race weekend. Until a season's dates are added, the shift list works them out from shifts whose name or team says BHRR or BSC (see `deriveRaceDatesByYear` in the same file), and each shift card names its race on its own line. Update shift schedules and automated email copy separately.

## Roll out clinic registration by year

Done on staging and production on December 25, 2026; all existing registrations were for the 2026 clinic. Keep these steps for a fresh environment. Verify the event year of each existing registration before enabling year-specific retries. A family may have registered for the 2027 clinic in 2026, so the submission date alone cannot establish the event year.

1. Apply [the nullable year column](../supabase/migrations/20261218000000_add_clinic_year.sql) separately. The existing function continues to accept registrations.
2. Match each registration ID to the clinic year using verified event records. Update only `clinic_year` on those rows. Leave uncertain years empty until the organizer can resolve them.
3. Check for new or unresolved rows with `SELECT count(*) FROM public.kids_clinic_signups WHERE clinic_year IS NULL`. Once the count reaches zero, apply [the year-specific reservation function](../supabase/migrations/20261218000100_scope_clinic_registrations_by_year.sql) in one transaction. If a new row arrives without a year, verify it and retry the migration.
4. Deploy `submit-kids-clinic-signup`. The previous handler omits the year, so the database treats its requests as 2027 during the transition. On an isolated test environment, verify that a returning family gets a new registration and that a retry keeps the same ID and sends no second email.

For the next clinic, update `CLINIC_YEAR` in the handler along with the event date and confirmation details. Review the database fallback for older callers. Changing the volunteer roster year does not change the clinic year.

## Add a team or club to the volunteer list

Volunteers pick a team or club when they sign up, from `team_club_affiliations`. There is no admin screen for this list. Add a team with a migration like [the Grizzly Peak and San Jose migration](../supabase/migrations/20261207120000_add_grizzly_peak_and_san_jose_clubs.sql): it inserts the names and renumbers `sort_order` so Berkeley Bicycle Club and Cal Cycling stay first and the rest follow alphabetically. Apply it to staging, then production, with `supabase db push`.

## Sign-in mail rollout

Apply the [auth mail rate limit migration](../supabase/migrations/20261118000600_limit_auth_email_requests.sql) before deploying the two sign-in mail functions. The default mail destination is `https://volunteer.berkeleyomnium.com`. For a separately approved environment, set `AUTH_MAIL_ALLOWED_ORIGINS` to the comma-separated origins approved for that Supabase environment and mirror those destinations in Supabase Auth redirect settings. A live event whose domain is connected is also accepted at `https://` that hostname (root, or `signup_role` on a public sign-in link) without adding it to `AUTH_MAIL_ALLOWED_ORIGINS`. Connecting the domain already adds it to the Supabase Auth redirect list. A sign-in or welcome link is sent there only while Vercel still reports the hostname verified and pointed at this project. Pointing it somewhere else stops new links. Disconnecting the domain removes it from the Auth redirect list. Production should use HTTPS origins. The organizer waiver link also needs the approved root URL with `?post_login=waiver`. Deploy both functions together. The limit allows three requests per recipient and 120 per channel per 15-minute window. Rehearse public login, self-signup welcome mail, and organizer invitations.

## Race-day workflow checks

| Role | Rehearsal |
| --- | --- |
| Organizer | Import a representative roles CSV, review the public list and fill counts, assign a leader to a team, and verify the intended notification arrives. See the [CSV format](../CSV_FORMAT.md) and [team guide](../DOMAINS_USAGE_GUIDE.md). |
| Volunteer | Open the volunteer list, request a magic link, and sign up with an emergency contact and the waiver on the signup form. Check that the confirmation offers a calendar file for a dated shift. Open My shifts, reload, and cancel a test assignment. Check both roster and capacity after cancellation. |
| Returning volunteer | Open a shift while signed out and request a sign-in link using a test account with a saved profile. Follow the email link, check that the same shift opens with the saved phone number, and confirm the signup. |
| Administrator who leads a team | Publish the updated `create-leader` function and frontend together. On staging, assign a test administrator to a team, verify its shifts under Shifts I lead, and reopen the admin dashboard. |
| Change a team's leader | Applied and deployed on 2026-12-25: `20261231100000_profiles_updated_at.sql` and `create-leader` on staging and then production, then the frontend from main f7b61b9, which also carried the rebuilt admin dashboard. A rolled-back trial on each and the live change left every other profile field the same. A signed-out call gets 401. Signed in on staging, **Assign leader** worked for a test volunteer with an account and for a new person. **Change leader** gave a test volunteer leader access, sent the invitation, kept their phone number and opened Shifts I lead for them. The live Shifts page was checked signed out only. After a later change to `create-leader`, repeat the staging check on a throwaway team. |
| Leaders choose team roles | Applied and deployed on 2026-12-25: `20261230110000_leaders_choose_team_roles.sql` on staging and then production, then the frontend from main 1adeade. A rolled-back trial on each, acting as a team's leader, added and removed a role, was refused a team they don't lead and a role on another team, and left roles, teams, signups and profiles unchanged. A signed-out call gets 401. The same day on staging, a signed-in test leader added a role without a team under **Shifts I lead → Your team**, saw it in their shifts after a reload, and removed it; the test account, team and role were then deleted. |
| Event owner invites | Deploy `add-event-owner` with the frontend. On staging, create a draft test event under **Events**, add a test account as its owner without the invitation, check the owner appears, then remove it. |
| Event template copy | Apply `20261211100000_add_event_template_copy.sql` before the frontend. On staging, create a draft test event with the copy option ticked, check its shift and team counts match Berkeley Omnium's current season, check the public shift list count is unchanged, then delete the test event's shifts, teams and event. |
| Event waiver editor | Apply `20261211110000_add_save_event_waiver.sql` before the frontend. On staging, open a draft test event from **Events → Manage**, save a waiver twice with different text, check the version rises to 2, and check Berkeley Omnium's event page shows its waiver as read-only. |
| Event publish | Applied to staging and production on 2026-12-25. Apply `20261225100000_set_event_status.sql` before the frontend. On staging, open a draft test event without a waiver and check **Open signups** is disabled; finish the race day, shifts and waiver steps, open signups, check the badge says Signups open and a signed-out visitor sees the event's shifts, then close signups. Berkeley Omnium's page has no Setup tab. |
| Club event leaders (database) | Applied to staging and production on 2026-12-25, with the frontend deployed the same day. The steps were: apply `20261227100000_club_event_leaders.sql` with a rolled-back trial and before-and-after fingerprints on staging, then production, then deploy the frontend the same day so the club privacy notice (which now says owners and leaders see emergency contacts) matches. Before applying, count club-event shifts and teams that already have a leader; each gains access to its confirmed volunteers. After applying, check that an owner's direct `leader_id` update on a club shift is refused. |
| Club event leaders (assignment) | Deployed on 2026-12-25: `set-event-leader` on staging and production (401 without a session on both), then the frontend. The steps were: deploy `set-event-leader` to staging, check it answers 401 without a session, then deploy it to production, then deploy the frontend so the Leaders section and the updated club privacy notice go live together. No migration. Still to do: on staging, name a test account as a throwaway club event's shift leader and remove it again. |
| Club event leaders (Leading page) | Deployed on 2026-12-25 (frontend only; the live Leading chunk was checked). No migration or function. Still to do: check that `/leading` loads for a signed-in volunteer and says they lead nothing. |
| Club event leaders (invitation email) | Deployed on 2026-12-25: `set-event-leader` on staging and production (401 without a session on both), then the frontend. The steps were: deploy `set-event-leader` to staging and check it answers 401 without a session, then to production, then deploy the frontend. No migration. It uses the existing `RESEND_API_KEY` secret. Still to do: on staging, name a test address you control as a throwaway club event's shift leader with the invitation ticked, check the email, then remove the leader. |
| Owner emergency contacts on the event page | Deployed on 2026-12-25 from main cc2f32d (frontend only; the live ManageEvent chunk was checked). No migration or function. Still to do: open a club event's page as its owner and check a confirmed volunteer's emergency contact shows. |
| Leaders edit only the shift phone number | Applied and deployed on 2026-12-25: the frontend first, then `20261230100000_leaders_cannot_edit_profiles.sql` on staging and production after a rolled-back trial on each. The order matters: applied first, it would have made the older Shifts I lead page report name and email edits as saved when they weren't. It drops one policy that only production had. On staging, a signed-in test leader changed a volunteer's phone number from Shifts I lead; the shift's signup had it and the profile was unchanged. |
| Owner email failed sends | Applied and deployed on 2026-12-25. A rolled-back trial on staging and then production, using a throwaway club event, refused an eleventh send, allowed a new send once one was marked failed, refused the next, and refused retrying the failed draft at the limit; events, signups, profiles and sends fingerprints were unchanged, and `claim_event_mail` kept its grants. `send-event-email` answers 401 without a session on both. The steps were: apply `20261229100000_event_mail_failed_sends.sql` with a rolled-back trial and before-and-after fingerprints on staging, then production, then deploy `send-event-email` to staging and production (401 without a session). The current function works with the migration. No frontend change. |
| Event page tabs and race day | Applied and deployed on 2026-12-25: `20270101100000_event_setup_progress.sql` on staging, then production, then the frontend, because the event page can't load without `race_day` and `shifts_checked_at`. A rolled-back trial on each, using a throwaway club event, moved its two shifts, refused a repeat, Berkeley Omnium, a direct write and a visitor, and left every other shift alone. Event, shift, signup and waiver data were unchanged. The live page was then checked with made-up data. A real owner's move on a hosted database is still to be checked. |
| Run an event again | Applied and deployed on 2026-12-26: `20270102100000_repeat_event.sql` on staging, then production, then the frontend, because the event page can't load without `repeat_of`. A rolled-back trial on each, using a throwaway finished event, copied its team, shifts and waiver with moved dates, moved its address when signups opened, refused a stranger, Berkeley Omnium, a second repeat and a direct write, and left every other shift alone. Event, shift, team, signup and waiver data were unchanged. The live page was then checked with made-up data. On 2026-12-26 a signed-in test owner ran it on staging through the hosted API: another account was refused, the copy had its shifts, team and waiver, a second repeat was refused, and the address moved when signups opened. The test data was then deleted. |
| Delete a draft event | Applied and deployed on 2026-12-26: `20270103100000_delete_draft_event.sql` on staging, then production, then the frontend. A rolled-back trial on each, using a throwaway draft, deleted it with its shifts, teams, owner and waiver, and refused an owner, Berkeley Omnium, an event with signups open and one with a cancelled signup. Event, shift, team, signup and waiver data were unchanged. The live page was then checked with made-up data, and the API refused a signed-out caller. |
| Race-day list and check-in | Migration `20270104100000_shift_check_ins.sql` applied to staging and then production on 2026-12-26, before the frontend. A rolled-back trial on each, using a throwaway event, let its leader, owner and an administrator check a volunteer in and out, kept the first arrival time, and refused the volunteer, a stranger, another shift and a shift dated tomorrow. Event, shift, team, signup and profile data were unchanged. Still to do on staging: as a test leader with a shift dated today, tick a confirmed volunteer off, reload, check the time is kept, and undo it. Check that a volunteer's own account and a signed-out call are refused, then delete the test shift. |
| Close finished shifts | Applied and deployed on 2026-12-26: `20270105100000_close_finished_shifts.sql` on staging, then production, then the frontend. A rolled-back trial on each, using a throwaway event, refused yesterday's shift and took tomorrow's. Only the function changed; event, shift, team, signup, waiver and profile data did not, and its grants are the same. The API refuses a signed-out signup. |
| Event owner email | Applied and deployed to staging and production on 2026-12-25 (migration, then `send-event-email`, then the frontend). Still to do: on staging, sign in as a test event's owner with one confirmed test signup on a test address you control, send a message to one shift, check it arrives from "<event> Volunteers" with the event's Reply-To and the recipient only in BCC, and check `event_mail_sends` has one delivered row. Don't send to real volunteers to test. Berkeley Omnium's page has no email section. |
| Event shifts and teams | Frontend only. On staging, open a draft test event from **Events → Manage**, add a team and a shift in it, edit the shift, delete both, and check Berkeley Omnium's event page links to Roles and Teams with no editor. |
| Event domains | Apply `20261211120000_add_event_domains.sql`, set the `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` and `AUTH_MANAGEMENT_TOKEN` (a Supabase personal access token; Supabase refuses secret names starting with `SUPABASE_`) secrets, then deploy `manage-event-domain`. Connecting adds the domain to the Vercel project; a check marks it connected once Vercel has verified it and its DNS points at Vercel, and only then adds `https://<domain>/**` to Supabase Auth's redirect list. Disconnecting removes both. The function never edits other redirect entries. To rehearse without a real domain, call it with `check` on a test event; to undo by hand, remove the domain in Vercel → Project → Domains and the entry in Supabase → Auth → URL Configuration. |
| Event volunteer roster | Frontend only. On staging, sign in as a test event's owner, check the Volunteers section lists only confirmed signups for that event, and open the downloaded CSV. |
| Volunteer leader | Open Shifts I lead, verify the expected roster, and exercise an approved test assignment. Confirm that records outside the leader’s scope are inaccessible. |
| Clinic and NICA organizer | Submit a clinic fixture with guardian consent, check registration and delivery status, and generate a team roster PDF. Confirm the intended NICA digest configuration with its owner. |

For the volunteer sequence, run the [offline phone rehearsal](../TEST_PLAN.md#offline-race-day-rehearsal) before testing the hosted release.

The browser uses hash routes such as `/#/volunteer`, `/#/auth/login`, `/#/my-signups`, and `/#/kids`. Review the route table for exact paths. Keep volunteer and guardian information out of screenshots and issue reports. See [App.svelte](../src/App.svelte) and the [test plan](../TEST_PLAN.md).

## Release verification

Automatic Vercel Git deployments are paused for `main` and preview branches in [vercel.json](../vercel.json). Resume production auto-deploy after the required Supabase migrations and Edge Functions are ready for the frontend rollout.

1. Identify the exact commit and the Vercel and Supabase targets. The frontend build, database migrations, Edge Functions, and scheduled jobs have separate deployment paths.
2. Run `npm test` and `npm run test:release` locally. The latter builds the production bundle and exercises the browser flows with synthetic data in a local preview. Review test results and expected failures before promoting the release.
3. For database or function changes, record the migration baseline, affected functions and policy changes, and recovery plan. Apply and verify them in an approved test environment first.
4. Confirm the intended Auth redirects, mail and Slack settings, and active scheduler. Record configuration names and deployment versions in the release notes. Keep credential values in the designated secret store.
5. After promotion, verify the approved release targets with an authorized smoke check and record the outcome. Use the previous frontend deployment for frontend recovery. For database and function changes, follow the separately reviewed recovery plan.

Apply the [team count migration](../supabase/migrations/20261208000000_add_my_team_volunteer_count.sql) before promoting the shift list that shows it. Without it, the greeting still loads and only the team line is missing.

Apply the [optional assent migration](../supabase/migrations/20261118000200_allow_optional_minor_assent.sql) before promoting its frontend. The updated role form can submit a blank minor signature when guardian consent is complete.

Coordinate the [shared waiver migration](../supabase/migrations/20261118000300_enforce_shared_volunteer_waiver_policy.sql) and frontend promotion in one release window. The old standalone form requires direct writes that the migration removes. Rehearse adult and minor waiver renewal with fixture accounts, including an account with a waiver that predates the new age declaration. Older records remain in the database for reference.

For the [profile role migration](../supabase/migrations/20261118000400_protect_profile_role_writes.sql), release the updated leader creation function and role-management frontend with the migration. Verify named admin access and rehearse a leader invitation on staging.

Apply the [authenticated profile read migration](../supabase/migrations/20261118000800_scope_authenticated_profile_reads.sql) after the frontend switches to server-owned volunteer notifications. Legacy cancellation emails depend on client-side administrator profile reads. Verify own-profile editing and contact with an assigned leader during staging smoke checks.

After the existing profile-read rollout, apply [the authorized emergency-contact read migration](../supabase/migrations/20261118000900_add_authorized_emergency_contact_reads.sql) before promoting the frontend that uses it. Apply [the direct-read restriction](../supabase/migrations/20261118001000_restrict_direct_emergency_contact_reads.sql) after the new frontend is live. Rehearse own-profile editing, administrator roster access, and the leader roster’s emergency-contact action, then verify another volunteer cannot read those fields.

See [Vercel rewrites](../vercel.json), [Supabase function configuration](../supabase/config.toml), [migrations](../supabase/migrations/README.md), and the [codebase map](../CODEBASE_MAP.md#configuration).

## Security rollout checkpoints

1. Confirm the approved Supabase target and record the [read-only baseline report](database-bootstrap.md#hosted-setup-and-upgrades). Reconcile the deployed migration ledger and verify named administrator access before changing accounts or database policy.
2. Rehearse the pending migrations through `20261118000700` on staging. If it still uses older standalone waiver writes, coordinate migration `20261118000300` with the frontend cutover. Confirm the baseline report shows the typed mail claim and UUID-returning waiver function before deploying the matching Edge Functions.
3. Deploy the affected Edge Functions and verify the approved sign-in callback and email delivery with synthetic accounts. Promote the matching frontend in the coordinated release window. Rehearse staff mail, signup and guardian confirmations, and cancellation notices.
4. Apply `20261118000800` after the new cancellation flow is live. Verify staff directory access, role changes, own-profile edits, and access to an assigned leader. Clear any temporary email compatibility override and compare the final baseline.
5. Verify alert routing from an independent scheduler. Resume automatic Vercel deployment after the hosted release is confirmed.

The disposable [database rehearsal](../tests/database/migrations.spec.js) verifies schema checkpoints and preservation of a legacy signup and waiver. Run it with `npm test -- tests/database/migrations.spec.js`.

## Public shift name rollout

Apply the [name-sharing migration](../supabase/migrations/20261208010000_add_shift_name_sharing.sql) before deploying the frontend. Existing signups start private. An adult can share their first name and last initial for an individual confirmed upcoming shift. After deploying to a test environment, opt in from a synthetic adult signup, check the signed-out shift card and details, and remove the name from My shifts. Verify that a synthetic minor signup offers no sharing control and that cancelling a shared shift removes its name.

## Organizer inquiries

Share `/for-clubs#/for-clubs?setup=1` to open the request form directly. Back and Forward preserve entries on the club page. Reload, leaving the page, discarding the draft or successful delivery clears them. The link contains no entries. When updating the public snapshot, count a shift as fully staffed only when all its spots are taken. Keep the dashboard example and its spot counts separate. The club reviews requests by email. Organizers with a deadline can contact the club before applying. Publish a specific response window only when the club confirms one.

Release the [shared estimate parser](../supabase/functions/_shared/staffingEstimate.ts) with the handler before the frontend. In a local preview with stubbed delivery, try `20–40`, `20 - 40` and `1,000`. Check that the message contains `20-40` or `1000`. Reversed ranges must stay in the form without sending a request.

On December 29, 2026, Vercel promoted local release snapshot `4f39c1c7e71315990a1f837fb9060336ac33c9a0` to `dpl_t93KutrYcKDNvRVQJph32WmUYTFN`. For frontend rollback, use `dpl_HbzpgTfSXmqTfyv4urKsmCmsmPAf`. We added one function, `request-event-setup`. Staging version 3 and production version 2 matched the release files after the temporary delivery check was removed. No migrations, policies, auth settings or scheduled jobs changed. For rollback, restore the previous frontend before retiring the new function.

The offline run passed 450 browser and database checks and 113 Edge Function tests. In the production preview, 318 checks passed directly. The 13 failures used a development-only hostname override. Both affected files passed all 23 checks on the same bundle with synthetic club origins routed to the local preview. The [standard release tests](../tests/README.md) now use those synthetic origins directly. The live form showed success and Resend reported delivery to the club mail server. We intercepted the Google tag in the live browser check and verified the consented action queue without sending test analytics.

Deploy with `supabase functions deploy request-event-setup` before releasing the club form. It uses the existing Resend secret and verified sender. Only the production volunteer origin can submit from a browser. The recipient is fixed to the club mailbox. The function limits bursts to ten attempts per minute per warm worker. Check gateway rate limits before rollout because separate workers do not share that counter.

When an inquiry asks for reminders, follow up with the organizer. The optional `reminders` field adds a sentence to the email. It does not schedule messages. Older forms can omit the field.

Use `deno test tests/edge/request-event-setup.test.ts` for isolated delivery checks. A successful response means Resend accepted the email. Check the provider for delivery before treating the request as received. The form reuses the same delivery key for unchanged retries. Email remains available if the function fails.

## Shift guidance and outcomes

Review the complete commitment before promising a short shift. The local finder recognizes existing instructions about work the night before, overnight truck parking and the Friday purchase with a Saturday handoff. It cannot infer every extra duty from free text. If those instructions change, check the warning and the duration results again. For the staging truck, reconcile the Saturday time fields with the description before removing the request to confirm arrival. For remote roles, enter a duration in **Estimated hours (optional)** in the shift editor after the lead confirms it. Use 1.5 for 90 minutes. Leave the field blank while the estimate is pending. The finder excludes those shifts from time-limited results and offers a way to remove the time limit. Visitors see a link to ask the club how long the work takes.

Sunday marshal shifts show “Scheduled” hours and an unconfirmed estimate while the stored estimate differs from the published start and end. Ask the marshal lead for the total commitment, including any briefing or cleanup. If the published hours are wrong, change the start and end in the shift editor. The editor shows **Estimated hours** only for remote shifts, so an administrator with database access must correct or clear `estimate_duration_hours` on a marshal shift. The label disappears once the two agree or the estimate is cleared. If the total is longer than the shift, describe the extra work in the shift’s requirements. The label stays while the values differ, even after the lead confirms the total. Before correcting an estimate, confirm which value is right.

The road race marshal card uses the East Lot name from the published registration address. Confirm with the club that marshals check in there. If they meet elsewhere, update the race-day meeting point from a dashboard. The registration card keeps the East Lot.

For the April 17, 2027 road race, full-race follow cars stay with the field. SAG drivers pick up stranded riders. Keep both jobs restricted. For shifts with pending hours, meeting points or leaders, enter confirmed details in the shift editor before reviewing beginner eligibility. Leave unknown hours blank. Only use the midnight pair for confirmed flexible remote work.

On December 29, 2026, we deployed [release 95c4981](https://github.com/paulhainsworth/volunteer/commit/95c49811f051c7ac361f78bcd68df585a13f0872) to Vercel deployment `dpl_DVqUHfs9W2WuVpwnQowKqHYUfALY`. The previous frontend was `dpl_96EDQQSNJzv5ib4QmKwkX1mPVuuP`. Staging and production passed the migration, report access and inquiry validation checks. Production kept all 167 shifts and 255 signup records.

The public site passed desktop navigation, mobile form validation, independent affiliation, finder fallback and dashboard preview checks. No shift had beginner approval. The live inquiry used a blank date and a staffing range. The production function (version 5) recorded one receipt and the club inbox received the matching email. That test counts as one inquiry in the report. We stopped before creating a volunteer signup or signing a waiver.

Roll out the [database migration](../supabase/migrations/20270106100000_shift_guidance_and_outcomes.sql) first, then the updated `request-event-setup` function, then the frontend. Verify the target project at each step. Test on staging first. To roll back, restore the previous frontend before the function. Leave the additional columns and table in place.

1. In the shift editor, check the public title, duties, meeting point, date, hours, capacity and leader. Describe equipment, training, driving, age limits and physical demands. Enter “None” only if there are no requirements. Confirm suitability only when a first-time volunteer can do the work. A copied shift needs a fresh review. For flexible remote work, set the location to `Remote`, enter `00:00` in both time fields and keep the work date. Check that the finder shows “Flexible” and lists the shift for any start time. Blank hours still need review.
2. Check the homepage shortcut on a phone. An open, complete road race course marshal shift appears before the filters, labeled “Open shift” unless it is approved for beginners. Once it fills, the first complete, open beginner match appears. If there is none, the homepage can show an ordinary opening without endorsing it. Check the date and meeting point before opening signup.
3. In the admin dashboard, open **Volunteer and organizer outcomes**. Select equivalent race weeks, up to 366 days each. The report counts current assignments on dated Omnium shifts. Returning volunteers have a confirmed shift before the start of the selected calendar year. Volunteers can hold several assignments. Reconfirmed assignments no longer count as cancelled.
4. Setup receipts begin with this rollout. They count provider acceptances by Pacific date. The service writes a random request ID and timestamp using the server’s service role. Retries reuse the ID. If the write fails, the function logs a generic warning and the count may be low. Check provider records before resending. Published events show current status across other clubs. These totals cannot establish a visitor conversion rate.

## Volunteer analytics rollout

The December 29 release adds the club page and six actions after consent. Verify `find_shifts`, `signup_started`, `signup_link_requested`, `preview_opened`, `inquiry_started` and `inquiry_sent` with the tag stub and then in a controlled release. Keep Enhanced Measurement off. Compare these counts with confirmed roster totals, critical openings and published events separately. Private verification, waiver and staff pages stay outside GA4. These counts cannot identify an individual visitor’s completed signup.


GA4 stream `G-ZYDWGPB1SB` is on in production (since 2026-12-09): the Vercel production environment sets `VITE_VOLUNTEER_ANALYTICS=true`. To turn it off, remove the variable and redeploy (`vercel env rm` needs `--confirm-name`). A first rollout that day was reverted because the stream still had Enhanced Measurement on; it is now off. The Google tag still sends one extra first `page_view` titled "Berkeley Omnium Volunteer Hub" beside the app's "Volunteer Hub" page view. With it on, the site can load the Google tag after opt-in for anonymous visits to the home and shift-browse pages on `https://volunteer.berkeleyomnium.com`. The app sends fixed page URLs and titles without visitor URLs, referrers, or signup details. It stores the visitor’s choice in this browser. Analytics settings lets visitors withdraw consent. Withdrawal deletes the two GA cookies on this host and its parent domains, then reloads the page so the Google tag stops running. [Google consent mode](https://developers.google.com/tag-platform/security/concepts/consent-mode) · [Google policy on personally identifiable information](https://support.google.com/analytics/answer/6366371)

Before enabling the production build:

1. In GA4, confirm the measurement ID belongs to this site. Turn off Enhanced Measurement on the stream, including form interactions and history-based page views. Verify Google Signals, advertising personalization, and advertising destinations are off. Confirm the [privacy notice](../src/routes/Privacy.svelte) at `/privacy` still matches these settings, including the data retention period and review how the operator will document and retain consent where required. [Enhanced Measurement](https://support.google.com/analytics/answer/9216061) · [Google EU user consent policy](https://www.google.com/about/company/user-consent-policy/)
2. Run the [offline analytics checks](../TEST_PLAN.md#volunteer-analytics). In an isolated browser after deployment, inspect the Network panel and cookies before consent, after refusal, after opt-in, and after withdrawal. Verify that the loaded tag sends only intended data, including while navigating into sign-in, signup, and clinic routes. Any `scroll` event, or a `page_view` titled "Berkeley Omnium Volunteer Hub" instead of "Volunteer Hub", means Enhanced Measurement is still on. Use synthetic URLs and inputs.
3. Confirm the intended page views in the property and verify Global Privacy Control blocks the tag. If the live check fails, remove the enable flag and rebuild.

## Triage by symptom

| Symptom | First checks |
| --- | --- |
| Sign-in email fails or the callback goes to the wrong place | Confirm the frontend origin, Supabase Auth redirect configuration, and magic-link function status. Use redacted logs and timestamps. See [the login route](../src/routes/auth/Login.svelte) and [magic-link function](../supabase/functions/send-magic-link/index.ts). |
| Public counts differ from the roster | Confirm both views use the intended project and event. Check confirmed versus cancelled signups and the public fill-count RPC. See [the roles store](../src/lib/stores/roles.js). |
| A clinic registration appears saved but email is missing | Check the saved registration and delivery outcome separately before retrying. See [the clinic page](../src/routes/KidsClinic.svelte) and [clinic function](../supabase/functions/submit-kids-clinic-signup/index.ts). |
| Expected digest or Slack alert is missing | Check whether the appropriate digest setting is enabled, which scheduler is active, and the latest function status. Review the [GitHub NICA schedule](../.github/workflows/nica-coach-digest-cron.yml) and [admin summary cron source](../scripts/sql/SETUP_DAILY_ADMIN_SUMMARY_CRON.sql). |

When escalating, include the environment, release commit, affected flow, timestamp with time zone, and a redacted description of the observed outcome.

Check that `AUTH_MAIL_ALLOWED_ORIGINS` in the Edge Functions includes the intended frontend origin and that Supabase Auth allows the full callback URL. A live event with a connected domain does not need an entry in that setting. New links to it are sent only while Vercel still reports the hostname pointed at this project. Open that frontend before rehearsing sign-in. A successful email request or generated link can still point to a deployment that no longer serves the app.

## Notification monitoring

Under **Before race day** on the admin dashboard, select **Send reminder** to open Communications with the eligible recipients selected. Choose everyone in that group or pick one person by name or email. Select **Use waiver reminder template**, review the recipient count and message, then send and confirm. The template includes a personal sign-in link that opens the waiver. Current valid waivers and cancelled signups are excluded. A waiver counts as valid when it covers the event date of every upcoming confirmed shift, the same rule the database uses at signup. Shifts that already happened are checked against today.

Run the NICA status check from an authenticated terminal or a scheduler separate from GitHub Actions. It needs GitHub read access and uses workflow metadata to check when the last scheduled run started and whether the digest request step passed.

```sh
python3 scripts/check-nica-schedule.py --monitor paulhainsworth/volunteer
```

Route a nonzero exit to the repository maintainer. The check reports missing history, runs more than 30 hours old, and completed runs whose digest request step failed or was skipped. A recent pending run reports its status. A successful request step can include an intentional no-send outside the delivery window. The GitHub workflow runs at 15:05 and 16:05 UTC so one of those is 8:05 a.m. Pacific in each daylight-saving season. Use the workflow's redacted delivery counts to confirm sends.

### Identify the active schedulers

Before changing the NICA schedule, connect to the approved Supabase database with a database role that can see all pg_cron jobs. Run the read-only [scheduler inventory](../scripts/sql/CHECK_NOTIFICATION_SCHEDULERS.sql) in the authenticated `psql` session.

```sql
\i scripts/sql/CHECK_NOTIFICATION_SCHEDULERS.sql
```

The report shows installed and active job counts for the NICA digest, daily admin summary, and shift reminders. It reports the last start and success and failure counts from the past 48 hours when run history is available. If a job has no row in the history section, it has no visible runs in that window. A successful database job can mean that it queued an HTTP request. Confirm the digest result from the redacted delivery counts, and use the GitHub metadata check above to verify the other scheduler.

If you select database cron for NICA, confirm `pg_cron`, `pg_net`, and Supabase Vault are available before running the [alternate setup](../scripts/sql/SETUP_NICA_COACH_DIGEST_CRON.sql). The setup checks for exactly one nonblank Vault entry for the project URL and one for the service-role key before registering the job. Re-run the inventory after registration to verify that one database job is active.

The NICA digest, daily admin summary, and shift reminders require the project’s configured `SUPABASE_SERVICE_ROLE_KEY` in the Authorization Bearer header. Before deploying these functions, confirm that each active scheduler uses the matching key. During rollout, verify an authorized run with test recipients and confirm that a request with no credentials returns HTTP 401.

On staging, the legacy `service_role` key from `supabase projects api-keys` no longer matches the key the functions hold, so an authorized run there returns HTTP 401 (checked 2026-12-25). Production's still matches. Until staging's key is sorted out, run the function locally against staging data with mail delivery captured.

**Open question (2026-12-22).** Scheduled runs since 2026-12-12 get HTTP 401 from `send-nica-coach-digest`. The Actions secret `SUPABASE_SERVICE_ROLE_KEY` was last updated on 2026-04-11, and the function accepts only an exact match with the key configured on the project. Owner: repository maintainer. Why it matters: the digest does not send, and changing the schedule does not repair that rejection. Provisional assumption: setting the Actions secret to the project's current service-role key clears the 401. What can proceed: the twice-daily schedule and the 30-hour freshness check. What stays blocked: delivery, until that secret matches. Do not put the key in the repository or in a chat. Revisit when the digest request step of a scheduled run succeeds.

### Run the monitor locally on macOS

Sign in to the GitHub CLI on the Mac, then install the LaunchAgent from the repository root. Use the same install command to update it. The check runs at login and every 15 minutes while the Mac is awake.

```sh
python3 scripts/setup-nica-monitor-local.py install
python3 scripts/setup-nica-monitor-local.py status
python3 scripts/setup-nica-monitor-local.py stop
```

Run `status` to confirm the Mac monitor is still checking GitHub. The command exits successfully when launchd has loaded the monitor and the last check is at most 30 minutes old. Read the printed `OK` or `ALERT` for the result of that check, including any GitHub schedule delay or digest request failure.

[The local runner](../scripts/run-nica-monitor-local.sh) saves the latest check and alert under `~/Library/Application Support/Volunteer Hub/NICA Monitor`. It requests a desktop notification when a schedule delay, digest request failure, or GitHub metadata problem first appears. Repeated checks of the same problem stay quiet until that problem clears. Stopping and updating the monitor preserve the records. The first check after upgrading from an older version can repeat an existing alert.

Assign delivery follow-up to the event's communications owner. Check NICA workflow delivery counts and the admin summary job history.

Run `python3 scripts/check-clinic-confirmations.py` with a `psql` connection configured for the approved database. The [read-only report](../scripts/sql/CHECK_CLINIC_CONFIRMATION_DELIVERY.sql) counts registrations in the last 24 hours and gives the most recent five minutes for delivery to finish. The check exits 0 when every registration in that window has a recorded confirmation, 1 when any confirmation is unrecorded, or 2 when counts cannot be verified. Route nonzero results to the communications owner. Correlate unrecorded confirmations with the function's redacted delivery errors before resending.

## Delivery alerts

An hourly check emails the operator when hosted mail goes missing. It reports a daily admin summary or NICA digest not sent by 10 a.m. Pacific, kids clinic registrations without a confirmation email after 30 minutes, and a missing, paused or failing scheduler job for any scheduled email that is switched on in Communications. Each problem is emailed once per Pacific day while it lasts. Messages carry counts and dates only, never volunteer addresses or links.

To roll it out, apply migration `20261208170000`, set the `ALERT_EMAIL` secret on the Supabase project (comma-separated addresses; keep them out of the repository), deploy `send-delivery-alerts`, then run [SETUP_DELIVERY_ALERT_CRON.sql](../scripts/sql/SETUP_DELIVERY_ALERT_CRON.sql). To confirm delivery, call the function with `{"test": true}` using the service role; it emails what is open now without marking anything as reported. The check runs on the same pg_cron as the jobs it watches, so a stop of pg_cron itself also stops the alerts; the [NICA status check](#notification-monitoring) covers the GitHub-scheduled digest separately.

## Shift reminder rollout

Apply the [shift reminder migration](../supabase/migrations/20261130000000_add_shift_reminders.sql), deploy `send-shift-reminders` with the `RESEND_API_KEY` secret, then run [SETUP_SHIFT_REMINDER_CRON.sql](../scripts/sql/SETUP_SHIFT_REMINDER_CRON.sql). The job reuses the Vault secrets from the daily admin summary. The function sends from 9:00 a.m. Pacific to volunteers whose dated shift is 7 days or 1 day away, claims reminders in batches of 25 and records each one in `shift_reminder_sends`. A provider outage or rate limit releases the claim so a later run that day retries it. A rejected address keeps its claim, so it is not retried. Reminders are matched to the exact day, so a day with no successful run is not made up later. Check the function logs if the job was down. Flexible, month-only, cancelled, and archived-season shifts get no reminder. Admins can turn reminders off in Communications. To rehearse, sign up a test account for a shift dated seven days out and call the function with `{"force": true}` using the service role.

## Shift hand-off rollout

Apply the [shift hand-off migration](../supabase/migrations/20261130000100_add_shift_handoffs.sql) after the shift reminder migration. It adds `shift_handoffs`, the create, cancel, look-up, and accept functions, and the `handoff_invite` and `handoff_accepted` branches of `claim_volunteer_mail`. Redeploy `send-email` for the new templates, then promote the frontend with the `/handoff/:id` route. Acceptance cancels the giver's signup and confirms the recipient in one transaction, and requires the recipient to sign in with the invited address and hold a waiver that covers the shift date. To rehearse, offer a test shift from one fixture account to another, accept it after signing the waiver, and confirm the roster and both emails.

Then apply [the club event waiver fix](../supabase/migrations/20261228100000_handoff_event_waiver.sql) before the frontend that uses it. It makes acceptance check the waiver of the shift's own event. Applied to staging and production on 2026-12-25 after a rolled-back trial on each, with the frontend deployed the same day. Rehearsed on staging the same day in a browser with a throwaway club event and test accounts: one recipient accepted on the event's own site, and one who held only Berkeley Omnium's waiver accepted on Berkeley Omnium's site. Both were sent to the club's waiver first, the seat moved, and the invitation and accepted emails were accepted for delivery. Berkeley Omnium's My shifts didn't list a club event's shift at the time; it now does. The test data was removed.

## Cancellation notice recipients

When a volunteer cancels, the role's leader gets one email with every account that has the admin role blind-copied, so the leader doesn't see their addresses. A role with no leader sends it to the admins directly. Apply migration `20261208140000` and redeploy `send-email` together.

## Generic email rollout

Apply the [volunteer notification migration](../supabase/migrations/20261118000700_bind_volunteer_mail_to_activity.sql) before deploying `send-email`. The function verifies the sender, chooses templates and recipients from recent signup or waiver activity, and claims each notification once. Generic organizer mail requires an administrator or volunteer-leader session.

Coordinate the frontend and Edge Function release. An operator can set `SEND_EMAIL_STAFF_ONLY=false` temporarily while old frontend clients switch to the typed requests. Clear the override once staff messages and all four volunteer notifications are verified on the new frontend.
