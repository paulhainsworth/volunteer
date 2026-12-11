# Volunteer app test plan

**Status:** Approved. P0 and P1 coverage implemented as listed below. P2 and P3 remain open.

## Scope and existing setup

Reviewed [CODEBASE_MAP.md](CODEBASE_MAP.md), [AUDIT.md](AUDIT.md), local `AGENTS.md`, the router, and the test configuration. P0 covers volunteer-facing auth, role browsing, signup, waiver, and clinic registration. P1 adds regression coverage for audit findings involving authorization, data integrity, notifications, and migration safety. P2 covers pure logic. P3 covers the production build and local preview.

The app has no identified checkout or payment flow. Live projects, real email delivery, Slack, Google Sheets, production scheduling, and actual deployment are outside automated scope. Visual redesign, load testing, and application fixes are also outside this change.

[package.json](package.json) provides `npm test` for the offline Playwright and Deno suites, plus UI, headed, debug, and report commands. [playwright.config.js](playwright.config.js) starts a dedicated Vite server at `127.0.0.1:4179` and runs Chromium with one worker. The release and recording configurations preview the production build at `127.0.0.1:4180`. Both use synthetic data. GitHub video recording is opt-in. See the [test runbook](tests/README.md) for prerequisites and commands.

## Test tools and isolation

- Keep the locked Playwright and Chromium setup for browser E2E tests and the top-level test command. Use the Node test runner for pure JavaScript in P2. No new npm framework is proposed.
- Start a dedicated loopback Vite server with synthetic Supabase configuration. Do not reuse an existing server. Install browser request interception before navigation, serve explicit Auth, REST, RPC, and Edge Function fixtures, block service workers, and fail on unexpected network traffic. Use synthetic accounts and reset state per test.
- For P1, exercise actual Edge handler behavior under Deno with stubbed Auth, PostgREST, Resend, and Slack. Pin imports in the test harness or use locally prepared dependencies and restrict test runtime network access to loopback. Run real policy and migration checks on a disposable local Supabase/PostgreSQL instance with synthetic identities and fixtures. Browser mocks alone cannot establish database enforcement.
- Keep all output in ignored test directories. In Phase 3, replace or adapt the existing live-dependent specs, add a test-only runner or setup for the local prerequisites, and make `npm test` run all implemented items. Fail clearly when a required harness cannot start.
- Mark a narrowly scoped assertion as expected to fail only after a repeatable assertion failure confirms an existing bug. Add the audit ID and source location beside it. Setup failures, unknown fixtures, and blocked environments count as failures or explicit blockers. An unexpected pass should require removing the expected-failure marker.

## P0 · Critical user flows

| ID | Behavior | Type and proposed file | Mocks | Pass criteria | Status |
| --- | --- | --- | --- | --- | --- |
| P0-01 | Request a magic link, complete login, restore a session, and sign out. Cover invalid email, delivery failure, and volunteer, leader, and admin landing paths. | E2E · `tests/auth/login.spec.js`, `tests/integration/full-auth-flow.spec.js` | Mail request, callback/session, profile, and related bootstrap reads | Invalid input does not send. Pending submit prevents duplicates. Success and failure show the right state. Accepted session survives reload, lands at the supported destination, and clears on sign-out. | Covered. Reload preserves a restored session and signed-out visitors redirect to login. |
| P0-02 | Browse volunteer roles, load fill counts, filter, and open a signup. Most needed is course marshal, follow car, and follow leadout car while a spot is still open, including a shift more than a week away. Cover loading, empty, and failed data reads. Group public shifts that need people by race day, switch races with the pinned BHRR and BSC buttons, name each card's race unless its section heading already does, and work out race days from the shifts for a season with no published dates. A pre-race or post-race filter names that group. Search ignores spaces around the words. A card shows one length, skips a place its meeting point already names, has no badge or leader line while the shift is open and unled, uses line icons, and lines up its buttons with the cards beside it. A failed load says what happened and offers Try again. A signed-in visitor sees a greeting, their upcoming shift count, their team's season count, and "You're signed up" on their own shifts. | E2E · `tests/volunteer/browse-roles.spec.js`; team count in `tests/database/migrations.spec.js` | Role list, count RPC, and role details | Counts and filtered rows match fixtures. Loading resolves, empty and failed responses avoid a false list, and the chosen role opens. BHRR, BSC, and other dates stay in separate groups. Pre-race and post-race filters use those names. A failed load can be tried again. | Covered. |
| P0-03 | Volunteer signup for a new or returning user, including email verification and role return, waiver and emergency-contact steps, and cancellation. | E2E · `tests/volunteer/signup.spec.js` | Auth/session, profiles, roles, waiver settings, signup writes, fallback, and email | Required fields prevent submission when missing. An accepted signup appears once in My Signups. Duplicate, closed, and failed requests never show false success. Cancellation updates the displayed assignment. | Covered for guest pending and immediate sessions, verification return, returning-volunteer sign-in and saved phone reuse, signed-in confirmation that stays on screen with next steps, existing signup, a link from a road race signup to the criterium list, guest and signed-in forms before other open shifts, the shortcut to alternative shifts, completed shift readability at phone width in both themes, failure, and cancellation. |
| P0-04 | Kids’ clinic registration with parent details, child details, waiver consent, and confirmation status. The club logo stays readable in dark and light. | E2E · `tests/volunteer/kids-clinic.spec.js` | Clinic Edge Function response | Invalid input sends no request. Accepted registration sends one request and shows success. Delivery failure shows a warning. Rejected registration allows correction and retry. | Covered. |

## P1 · Audit regression coverage

| ID | Audit reference and behavior | Type and proposed file | Mocks or fixtures | Pass criteria | Status |
| --- | --- | --- | --- | --- | --- |
| P1-01 | SEC-02, SEC-05 · Organizer and volunteer email, sign-in redirects, and request limits. | Handler and database integration · `tests/edge/email-auth.test.ts`, `tests/edge/relay-authorization.test.ts`, `tests/database/auth-mail-rate-limit.sql`, `tests/database/volunteer-mail-notifications.sql` | Stubbed identity and mail transport, synthetic signup and waiver records. | Staff mail requires a verified role. Volunteer notices resolve recipients from owned activity and avoid repeats. Sign-in mail enforces the approved redirect and request limits. | Passed offline. Hosted rollout remains to be verified. |
| P1-02 | SEC-03, SEC-04 · Profile, emergency-contact, and directory reads by role. | Database and browser integration · `tests/database/profile-access.sql`, `tests/database/emergency-contact-access.sql`, `tests/organizer/assignment.spec.js` | Synthetic accounts, roles, assignments, and contact details. | Volunteers can see and edit their own emergency contact. Admins and leaders can read emergency contacts through the authorized operation. Other volunteers and anonymous users cannot read them. Staff browser workflows keep working. | Passed offline. Hosted verification pending. |
| P1-03 | SEC-06, REL-01 · Signup identity, capacity, waiver transaction, reactivation, and retries. | Handler and database integration · `tests/edge/signup-integrity.test.ts`, `tests/database/migrations.spec.js` | Synthetic session/proof and provider responses, disposable DB with seeded roles and waivers | Unauthorized writes are refused. Competing last-seat signups cannot both confirm if capacity is enforced. Rejected waiver or reactivation writes do not return success. Repeating a request does not duplicate records. | Covered locally. Tests verify session enforcement, concurrent last-seat allocation, waiver rollback, cancelled reactivation, and retry behavior. |
| P1-04 | DEP-01, DEP-03 · Clean setup, existing-schema upgrade, and the scope of manual cleanup SQL. | Database integration · `tests/database/migrations.sql`, `tests/database/cleanup-scope.sql` | Disposable databases, synthetic prior schema and roster. No remote project. | The documented sequence yields required tables and policies on both baselines, or a narrowly scoped expected failure identifies the missing prerequisite. Cleanup affects only selected fixtures and expected cascades. | Covered on disposable PostgreSQL. Documented bootstrap is an expected failure, while a manually patched baseline preserves existing data and passes migration and cleanup checks. |
| P1-05 | REL-02, REL-03, DEV-02 · Organizer and leader assignment paths, partial failure, and notification delivery. | E2E and handler integration · `tests/organizer/assignment.spec.js`, `tests/edge/notifications.test.ts` | Role-scoped fixtures, stubbed database, Slack and mail. Inject time for scheduled behavior. | Authorized assignments appear once. Denied or failed operations show actionable states. Provider rejection produces an observable outcome, and successful signup sends at most one notification per channel. | Partial. Organizer assignment, leader roster, one welcome request, and disabled daily digest covered. The organizer browser no longer makes a second Slack request. Leader write and scheduler alert coverage remain open. |
| P1-06 | SEC-08 · Clinic server-side validation, duplicate registration, and delivery failure after acceptance. | Handler and database integration · `tests/edge/kids-clinic.test.ts`, `tests/database/migrations.spec.js` | Stubbed mail and local registration data | Invalid input writes nothing. Retry does not duplicate an accepted registration. Mail failure does not misrepresent whether the registration was saved. | Covered locally. Duplicate reservations, parent request limits, write rejection, and provider failure pass. |
| P1-07 | SEC-07 · Browser PDF export before dependency upgrades. | Smoke · `tests/organizer/pdf-export.spec.js` | Fixed affiliation and roster data. Use real local PDF generation. | Export downloads a valid PDF with the expected filename and representative roster data. | Covered. |
| P1-08 | TEST-01, DEV-03 · Replace stale route expectations and prove the supported auth and signup contracts before legacy cleanup. | E2E and suite wiring · P0 auth and signup specs, `playwright.config.js` | Same browser fixtures as P0 | Active auth and signup tests run locally from `npm test`. No legacy test attempts an old route or connects to a shared backend. | Covered locally. GitHub Actions workflow added. Hosted tests passed previously. Automatic GitHub tests were removed. Run the suite locally. |
| P1-09 | Events for other clubs, step 1a · Existing data stays in Berkeley Omnium and an Event Owner reaches only their own event. | Database integration · `tests/database/migrations.spec.js` (`adding events moves…`, `an event owner manages only…`) | Disposable PostgreSQL with synthetic accounts, events, shifts, teams and signups. | An upgrade leaves shifts, teams, signups and meeting points byte-for-byte unchanged and all in Berkeley Omnium. An owner edits only their event's shifts and teams, sees only its signups and the people in it, and cannot add rows to, move rows into, or claim another event. Admins, leaders, volunteers and visitors keep today's access. Season copy still inserts. Step 1b (`a second event gets its own waiver…`, `per-event waiver and season settings keep…`): a second event's waiver, season and signed waivers never change Berkeley Omnium's waiver check, archived-shift guard, public list or rollover preview, and an owner edits only their own event's settings. | 1a covered locally and applied to staging and production on 2026-12-10 with unchanged data. 1b covered locally and applied to staging and production on 2026-12-10 with unchanged data. Step 3a (`another event’s shifts never block…`, `tests/edge/events.test.ts`): another event's shifts and signups stay out of Berkeley Omnium's season copy, team count and coach digest. Step 3b (`a new event starts from a copy…`, `tests/organizer/events.spec.js`): the template copy brings current-season shifts and all teams with no leaders and remapped teams, leaves Berkeley Omnium byte-for-byte unchanged, refuses strangers, Berkeley Omnium, live events and a second copy, and visitors see no draft shifts or teams. Step 4a (`an event owner writes their own event’s waiver…`, `tests/organizer/owner-events.spec.js`): owners and admins save a non-Omnium event's waiver with versioning, other owners, blank text and Berkeley Omnium's waiver are refused, and non-managers see no event data. Step 4b (`an owner adds, edits and deletes…` in `tests/organizer/owner-events.spec.js`): every team and shift write carries the event's id, a duplicate team name and an end time before the start are explained, a shift with signups offers no delete, and Berkeley Omnium's page offers no editor. Owner write access itself is covered by the step 1a database test. Step 4c (`an owner sees who is confirmed…`): only confirmed volunteers are listed with spot counts, a cancelled signup still blocks deleting its shift, and the CSV escapes quotes and formula-like cells. Owner read access to signups and profiles (and not emergency contacts) was rehearsed on staging on 2026-12-10. Step 5a (`only the domain function writes an event’s domain…`, `tests/edge/manage-event-domain.test.ts`): signed-in users can't write domain columns, domains are unique and lowercase; the function refuses non-managers, our own domains and taken domains before calling Vercel, connects a verified and pointed domain and adds only its redirect entry, keeps an unverified one pending with the DNS and TXT records, saves nothing when Vercel refuses, and disconnects by removing only its entry. Step 5b (`an owner connects a domain…`): a refused domain shows the function's reason, a pending domain lists its DNS and TXT records, a check shows Connected, disconnect asks first, and Berkeley Omnium's page has no domain section. Step 6a-1 (`tests/volunteer/event-site.spec.js`): an event domain shows the event's name, title and shifts with open and full spots, hides Berkeley Omnium's logo, footer links and pages, an unknown address says it isn't open and loads no shifts, and Berkeley Omnium's address never looks up an event by domain. Step 6a-2 (same file): a copied race-day shift on an event domain omits the check-in, BART place, course map, job-guide link and other-race link on the signup page and on My Signups, My Signups is titled My shifts, and the calendar file omits the meeting point. Step 6b (`tests/edge/email-auth.test.ts`, and `a magic-link sign-in on an event domain…` plus `a magic-link sign-in for a shift…` in `tests/volunteer/event-site.spec.js`): a live connected https origin is accepted as the sign-in and welcome return address and is passed to the link only while Vercel reports that hostname verified and pointed at this project. Http, a non-root path, a hash, another port, a draft, a pending domain, an unknown host, a domain Vercel reports as unverified or misconfigured, and a missing Vercel token or project id are rejected before a link is generated. A public login over the mail limit, and a welcome request with no signed-in caller, stop before any Vercel request; a magic-link hash on an event domain opens My shifts, and `signup_role` opens that shift. |

## Accessibility regression checks

[The route spec](tests/accessibility/routes.spec.js) runs axe with its default rules on 14 public, volunteer, leader, and admin screens in both themes. Each scan uses a fresh browser context, synthetic data, and a route-specific readiness check, and waits for running CSS transitions to finish so contrast is measured on settled colors. A change passes when the findings match the [recorded baseline](tests/accessibility/baseline.json) for its route and theme. Fix new violations and remove baseline entries when an existing violation is fixed. The Playwright report attaches the axe results by case.

Run `npx --no-install playwright test tests/accessibility tests/organizer`. The [admin dialog spec](tests/organizer/admin-dialogs.spec.js) verifies user saves, domain email drafts, leader selection, and focus return. The existing organizer specs cover assignment, failure, notifications, and PDF export. Keyboard and screen-reader review of additional states remains separate from the route scans.

## Press, hover, and reduced motion

Run `npx --no-install playwright test tests/accessibility/motion.spec.js`. A pressed button scales to 0.97, stays still with reduced motion, and on a touch screen keeps its resting color after a tap.

## Skip to content

Run `npx --no-install playwright test tests/volunteer/skip-link.spec.js`. From the shift list, Enter on Skip to main content focuses the main region and leaves the address on `#/volunteer`.

## Shift leader and roster

Run `npx --no-install playwright test tests/volunteer/browse-roles.spec.js --grep "leader and roster"` to check that a shift card and its details name the leader, and that an admin sees who has a confirmed seat. Run `npx --no-install playwright test tests/database/migrations.spec.js --grep "canonical bootstrap|shift leader"` so the fresh database exists before the leader check. The database check verifies the public leader name, that anonymous visitors cannot read the roster, and that only an admin or that shift's leader sees a confirmed name.

Run `npx --no-install playwright test tests/volunteer/role-guide.spec.js` to verify that the individual job page shows each open shift’s leader and signup information before a visitor opens its signup page. The tests cover names shared publicly, the staff roster, and a shift with no signups.

## Course marshal meetup and course map

Run `npx --no-install playwright test tests/volunteer/course-marshal-place.spec.js`. A Berkeley Hills Road Race course marshal shift shows the Orinda BART East Lot, its registration address, and the Three Bears course map. A Berkeley Streets Criterium course marshal shift shows registration at McGee Avenue and Hearst Avenue and the criterium course map. A course marshal shift on an unpublished date, and a shift that is not course marshal, omit both. The course marshal job page shows both places, and the page fits a phone width.

## Vehicle gas

Run `npx --no-install playwright test tests/volunteer/role-guide.spec.js --grep 'reimburses gas'`. The SAG vehicle and the full-race follow car say the club reimburses gas on the shift card, shift details, signup page, upcoming signup, and the full-race follow car job page. A leadout follow car, signage for follow cars, and the other follow-car job page do not.

## Berkeley Hills Road Race registration place

Run `npx --no-install playwright test tests/volunteer/bhrr-registration-place.spec.js`. A road-race registration shift shows the Orinda BART East Lot and the station address. Choosing a station shows a trip, including when the race date is outside the published window. A failed trip leaves the address in place. Criterium registration and other shifts do not show the East Lot. The registration job page labels the place as Saturday.

## Berkeley Hills Road Race photos

Run `npx --no-install playwright test tests/volunteer/role-guide.spec.js --grep 'registration photo|follow car photo'`. The supplied photo loads on the Registration job page at phone and desktop widths and in a BHRR registration shift’s details. The follow car photo loads on both driving job pages and on follow car shift details. Criterium registration and sag use their existing photos.

## Job guide load recovery

Run `npx --no-install playwright test --config playwright.release.config.js tests/volunteer/role-guide.spec.js`. The built app preserves the Marketing link when its page file goes missing. One failed request triggers a reload and opens the guide. If the file still fails to load, the page offers a manual reload and a link back to shifts.

## Volunteer notes on job pages

Run `npx --no-install playwright test tests/volunteer/role-guide.spec.js`. Every published job has a distinct volunteer note. The Course Setup and Course Marshal pages display their own notes, and the open-shifts button comes before the note at phone width. Run the [route accessibility checks](tests/accessibility/routes.spec.js) for the job page in both themes.

## Homepage volunteer impact

Run `npx --no-install playwright test tests/volunteer/browse-roles.spec.js --grep 'homepage impact|homepage states how proceeds|both shift listings thank'`. The homepage shows the three steps below the shifts and before the stories. All photos load, the layout fits a phone, and the button returns keyboard focus to the shifts. The markers animate once when scrolled into view with motion allowed and stay still with reduced motion enabled. The standalone shift page retains the appreciation stories.

Run `npx --no-install playwright test tests/accessibility/routes.spec.js --grep ' / in (light|dark) mode$'` to check the homepage in both themes.

## Admins as volunteer leaders

Run `npx --no-install playwright test tests/roles/admin.spec.js tests/organizer/assignment.spec.js --grep 'admin can lead|creates, edits, and deletes a domain|leader dashboard|volunteer leader|previews a CSV'`. An admin appears in the team-leader picker, sees the team's shifts under My Roles, and can return to the admin dashboard. The existing volunteer leader flow still works, and a shift imported with an admin’s email assigns that admin as its leader.

Run `deno test --no-config --no-check --cached-only --import-map tests/edge/imports.json --allow-env=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY tests/edge/create-leader.test.ts`. The server assigns an existing admin without changing their profile and still promotes an ordinary volunteer when assigning them as a leader.

## Event owners

Run `npx --no-install playwright test tests/organizer/events.spec.js` and `deno test --no-config --no-check --cached-only --import-map tests/edge/imports.json --allow-env=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY tests/edge/add-event-owner.test.ts`. An administrator creates a draft event, adds an owner with and without the invitation email, sees a taken short name explained, and removes the owner; other accounts are sent away from the page. The function refuses non-admins and bad input, returns 404 for an unknown event, reuses an existing account, creates a confirmed account for a new email, and reports a repeat owner instead of failing.

## Volunteer appreciation links

Run `npx --no-install playwright test tests/volunteer/browse-roles.spec.js tests/accessibility/routes.spec.js`. The homepage and standalone shift list each show one thank-you section below the shift controls with five distinct direct article links. On a phone, the list fits the viewport and its links are reachable by keyboard. The route scans check both themes. Verify the published article URLs against the Berkeley Bicycle Club site when editing the links.

## Teammate shifts in My Signups

Run `npx --no-install playwright test tests/volunteer/teammate-shifts.spec.js tests/volunteer/shift-suggestions.spec.js`. On a phone, the signed-in volunteer sees shared names, positions, and times. The position link opens that exact shift. Upcoming shifts and teammate shifts sit side by side on desktop and stack in that order at 320px and 390px, with no horizontal overflow. My Signups distinguishes an empty team, a missing affiliation, and a failed request that can be retried.

Run `npx --no-install playwright test tests/database/migrations.spec.js --grep 'canonical bootstrap|public shift names require|teammate shifts show'` to verify the authenticated RPC in a disposable database. Only eligible names shared by others on the caller’s own team appear. Anonymous callers cannot execute it, and missing or N/A affiliations return no team.

Run the [My Signups axe scans](tests/accessibility/routes.spec.js) in both themes. Check that the new schedule header, upcoming cards, and compact history show the position, date and time. The calendar, hand-off, cancellation, meeting point, and waiver actions should continue to work.

## Public shift names

Run `npx --no-install playwright test tests/volunteer/shift-name-sharing.spec.js tests/volunteer/signup.spec.js` to check the public shift card and details, search by a shared name, confirmed counts when names are private, the exact shift link and time in an invitation, and optional name sharing after confirmation or reopening a shift. The disposable database check in [migrations.spec.js](tests/database/migrations.spec.js) verifies that adult opt-in is per signup, non-owners and minors cannot publish, and withdrawal, cancellation, and season rollover remove names from public reads.

Run `npx --no-install playwright test --config playwright.release.config.js tests/volunteer/friend-shifts.spec.js` to verify the production preview. Both public entry points link to Find a friend’s shift. The page lists only public names, directs signup to the matching shift time, indicates full shifts, and distinguishes empty results from load failures. The [route scans](tests/accessibility/routes.spec.js) exercise the populated page on a phone in both themes.

## Volunteer analytics

Run `npx --no-install playwright test tests/volunteer/analytics.spec.js`. The test serves the local app at the production origin through Playwright routing and stubs Google and Supabase. It passes when the app suppresses the tag before consent, after refusal or withdrawal, under Global Privacy Control, on excluded routes and hosts, and for signed-in visitors. With consent, the app queues only the two allowlisted page views with fixed URLs and no referrer. Axe checks the preference panel at phone width in both themes. The [operations runbook](docs/operations.md#volunteer-analytics-rollout) covers the GA4 property and deployed network checks.

## Volunteer event day filters

Run `npx --no-install playwright test tests/volunteer/browse-roles.spec.js --grep 'previews a few shifts'`. The homepage shows four shifts that need people per race until a search, a filter, or Show all, links to every shift by team, and `#/volunteer` is never previewed. Run `npx --no-install playwright test tests/auth/login.spec.js` to check the phone sign-in form sits in the top half of the screen.

Run `npx --no-install playwright test tests/volunteer/browse-roles.spec.js`. The homepage test checks that 2027 Saturday, Sunday, pre-race, and post-race each show only shifts for that event day. Undated shifts remain visible under All shifts.

## NICA notification monitoring

Run `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests/scripts -v`. Synthetic workflow metadata covers missing, stale, pending, successful, and failed runs. A stale schedule and a failed request each produce a nonzero exit. Unavailable metadata produces a redacted error. Existing in-workflow gap checks keep their positional run-ID input. The local macOS tests verify the status file, the alert record, and a desktop notification request when a new problem starts while another is still active. Repeated problems and partial recovery must produce no new notification. The installer tests check that updates restart the agent and that updates and stops preserve existing records.

Run `npx --no-install playwright test tests/database/migrations.spec.js --grep "notification scheduler inventory"` for the read-only SQL report. The disposable database fixtures cover absent pg_cron tables, inactive and duplicate jobs, missing jobs, recent success and failure counts, and exclusion of command and return-message text.

Run `npx --no-install playwright test tests/database/migrations.spec.js --grep "clinic confirmation counts"` to verify the read-only report excludes registrations less than five minutes old or more than 24 hours old. The Python checks verify that the clinic monitor prints counts only, returns 1 for unrecorded confirmations, and returns 2 for database or report errors.

Run `npx --no-install playwright test tests/database/migrations.spec.js --grep "alternate NICA scheduler"` to rehearse the alternate cron setup. With Vault and HTTP functions stubbed in disposable PostgreSQL, the setup must reject missing Vault and leave no job for missing, blank, or duplicate entries. Valid entries must register the expected schedule and produce one captured digest request. The stored job command must contain no credential values.

Run `deno test --no-config --no-check --cached-only --import-map tests/edge/imports.json --allow-env=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,RESEND_API_KEY tests/edge/nica-digest.test.ts`. The handler test stubs the database, PDF rendering, and Resend. Overlapping runs for the same coach and Pacific date must reuse one key and report one recorded send. An unavailable delivery record blocks the send, an initial provider failure remains retryable, and a changed payload with the same key surfaces a redacted conflict. A forced resend must still make a separate delivery request.

Run `deno test --no-config --no-check --cached-only --import-map tests/edge/imports.json --allow-env=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,RESEND_API_KEY,DAILY_ADMIN_SUMMARY_SLACK_WEBHOOK_URL,SEND_EMAIL_STAFF_ONLY tests/edge/scheduled-mail-auth.test.ts tests/edge/nica-digest.test.ts tests/edge/notifications.test.ts tests/edge/shift-reminders.test.ts`. Each scheduled mail handler must reject missing, nonmatching, or malformed credentials before a database or provider call. A missing configured key must also deny authorization. The existing authorized tests verify normal reminders, digests, and the daily summary opt-out.

The Python checks also exercise `status` with a fresh `OK` or `ALERT` and with missing, invalid, future-dated, and stale records. A loaded monitor with a valid result at most 30 minutes old must exit successfully and print the result. An unloaded monitor or an unusable result must exit nonzero. On macOS, run `python3 scripts/setup-nica-monitor-local.py status` to confirm that the installed agent produces a readable result.

## Season copy

Run `npx --no-install playwright test tests/roles/admin.spec.js --grep "copies last season|previews and starts the 2027 roster"`. A pass means each event day defaults to the same weekday about a year later, including the early-January case, an out-of-year date blocks copying with a field error, the copy request sends the planned shifts with domain and leader kept and database-managed fields dropped, a repeated copy creates nothing, and the default source year is the season of the latest past shift even after a rollover.

The database rule runs in `npm test -- tests/database/migrations.spec.js`. A pass means two administrators copying the same shifts at once insert each one once, a volunteer is refused, anonymous users cannot call the function, and the server ignores `id` and `created_by` sent by the browser.

## Admin dashboard shortcuts

Run `npx --no-install playwright test tests/roles/admin.spec.js --grep "dashboard|waiver reminders|expands and collapses a role"` for the dashboard and its destination controls. A staffing link must expand and focus only the selected shift roster. The waiver shortcut must select eligible recipients, start with a blank message, and make no mail requests when opened.

## Offline race-day rehearsal

The [phone volunteer rehearsal](tests/rehearsals/volunteer-race-day.spec.js) follows the volunteer row in the [operations guide](docs/operations.md#race-day-workflow-checks). It opens the shift list, requests a sign-in link, returns to the shift list, adds an emergency contact and signs the waiver on the signup form, and checks that the signup persists after reload. The public cards show open spots directly. Cancellation must remove the assignment and return the spot to the public list. The browser uses a synthetic session and intercepts database and mail requests.

Run `npx --no-install playwright test tests/rehearsals --trace on` to save a trace and a screenshot for each completed step. Hosted migration state, actual email delivery, and scheduler behavior require the approved staging environment.

## P2 · Pure logic

| ID | Behavior | Type and proposed file | Mocks | Pass criteria | Status |
| --- | --- | --- | --- | --- | --- |
| P2-01 | CSV parsing and validation in `src/lib/utils/csvParser.js`. | Unit · `tests/unit/csv-parser.test.js` | None. Inline CSV fixtures. | Quoted fields and valid rows parse. Invalid headers and rows produce actionable errors. | Open. |
| P2-02 | Pacific date and role schedule formatting in `src/lib/utils/timeDisplay.js`. | Unit · `tests/unit/time-display.test.js` | Fixed time where needed. | Pacific day boundaries, daylight saving transitions, flexible schedules, and completion months produce the expected dates and sorting. | Open. |
| P2-03 | Critical staffing and NICA calculations in `src/lib/utils/criticalSpots.js` and `src/lib/nicaSpotMath.js`. | Unit · `tests/unit/staffing.test.js` | None. Synthetic roles and affiliations. | Legacy and incomplete role data, bounds, weighted spots, and affiliation grouping agree with examples. | Open. |
| P2-04 | Timeout and feature gating in `src/lib/utils/withTimeout.js` and `src/lib/contactsAvailability.js`. | Unit · `tests/unit/boundaries.test.js` | Controlled timers and fixed timestamps. | Successful requests resolve, overdue requests produce the expected timeout, and the feature flag changes at the stated cutoff. | Open. |

## P3 · Build and deploy smoke checks

| ID | Behavior | Type and proposed file | Mocks | Pass criteria | Status |
| --- | --- | --- | --- | --- | --- |
| P3-01 | Clean lockfile install, supported Node runtime, production build, and local preview boot. | Smoke · `tests/smoke/build.spec.js` | Synthetic build-time environment and blocked provider traffic. | Vite creates the build. The preview serves its assets and renders the app without startup errors. | Run the build locally. Automated preview boot remains open. |
| P3-02 | Key route rendering, internal links, static assets, and Vercel rewrite configuration. | Smoke · `tests/smoke/routes.spec.js` | Explicit REST and Auth responses. External URLs are checked as references only. | Home, login, volunteer, kids, and organizer entry paths render in the built preview. Internal links and assets resolve. Rewrite assertions cover `/volunteer`, `/kids`, `/board`, and `/contacts`, and confirm unknown paths are not rewritten to the app shell. | Open. |

## MG · Minor volunteers and parent/guardian consent

**Status:** Implemented and verified offline. Known regressions and verified policy checks are listed below.

Role signups use event-day age when the role has a date. The standalone form asks age at signing, and the database uses the signing date for undated roles. A parent or legal guardian signs for minors. The signed-in role form and the standalone waiver collect that consent:

- **Role page, signed in:** [Signup.svelte](src/routes/volunteer/Signup.svelte) at `/#/signup/:id` sends consent to `confirm_volunteer_signup`.
- **Standalone waiver:** [SignWaiver.svelte](src/routes/volunteer/SignWaiver.svelte) at `/#/volunteer/waiver`, used by volunteers that an organizer or leader added and by leaders and admins who work shifts. Volunteers are redirected there from My Signups; leaders and admins with an upcoming shift see a notice linking to it ([staff waiver spec](tests/volunteer/staff-waiver.spec.js)). It calls `sign_volunteer_waiver` through [waiver.js](src/lib/stores/waiver.js).

Guests start on the role page or in the [Browse Roles dialog](src/routes/volunteer/BrowseRoles.svelte). Both use [createVolunteerAccount](src/lib/volunteerSignup.js) and reach the same signed-in role form after authentication.

Guardian data is stored in the `waivers` columns that [20260125000000_add_waiver_parent_columns.sql](supabase/migrations/20260125000000_add_waiver_parent_columns.sql) adds. The [shared waiver migration](supabase/migrations/20261118000300_enforce_shared_volunteer_waiver_policy.sql) applies the same validation to both signing operations. Waivers without an age declaration are retained as history and must be re-collected when a current waiver is needed. The kids' clinic flow (P0-04, P1-06) is a different feature and is outside this section.

Use the P0 browser fixtures and the P1 disposable PostgreSQL harness with synthetic minors and guardians, such as `guardian@example.invalid`. Assert email requests at the intercepted `send-email` boundary. Do not use real names or addresses.

| ID | Behavior | Type and proposed file | Mocks or fixtures | Pass criteria | Status |
| --- | --- | --- | --- | --- | --- |
| MG-01 | Under-18 toggle and client validation on the role form and standalone waiver. | E2E · `tests/volunteer/minor-consent.spec.js` | Waiver settings, role, and session fixtures. | Declaring minor status shows the guardian section. Submit stays disabled, and no request is sent, until guardian name, email, and signature are present; whitespace counts as missing. Phone stays optional. Adults still need their own signature. If the box is checked, filled in, then unchecked, no guardian fields are sent. | Passed. Both forms and adult reset covered. |
| MG-02 | Signed-in role signup by a minor. | E2E · `tests/volunteer/minor-consent.spec.js` | `confirm_volunteer_signup` RPC and `send-email` interception. | The RPC receives `is_minor: true`, guardian fields, and the current waiver version. MG-07 verifies trimming when stored. When `created` is true, the page sends one volunteer email and one guardian email that names the role and date. When `created` is false, it sends neither email. A rejected RPC shows the error and sends no email. | Passed. Submission and notification behavior covered. PostgreSQL trims stored guardian fields in MG-07. |
| MG-03 | Signed-in minor assent, blank or explicitly provided. | E2E and database · `tests/volunteer/minor-consent.spec.js`, `tests/database/migrations.spec.js` | Same as MG-02, plus the real RPC on disposable PostgreSQL. | Complete guardian consent confirms signup with or without assent. The database stores absent assent as null and stores explicit assent separately from the guardian signature. An adult still needs a signature. | Passed offline. [#39](https://github.com/paulhainsworth/volunteer/issues/39) |
| MG-04 | Guest and details-modal signup by a minor with an immediate session. | E2E · `tests/volunteer/minor-consent.spec.js` | Auth `signUp` that returns a session, RPC, and `send-email`. | An immediate session opens the signed-in role form. After complete consent, the RPC receives the guardian fields with blank volunteer assent, confirms the seat, and triggers one guardian email. | Passed for both guest entry points. |
| MG-05 | Guest signup by a minor when email verification is pending. | E2E · `tests/volunteer/minor-consent.spec.js` | Auth `signUp` without a session, then a verification callback. | Both guest entry points collect account details first. Before verification, no seat, waiver, or guardian email is created. The redirect carries only the role ID. After returning to the role, the guest declares age and the guardian signs once. Incomplete guardian consent blocks confirmation. | Passed offline on the role page at 1366 × 768 and the Browse Roles dialog at 390 × 844. [#62](https://github.com/paulhainsworth/volunteer/issues/62) |
| MG-06 | Standalone waiver page for a minor. | E2E · `tests/volunteer/minor-consent.spec.js` | Waiver settings, signing RPC, and email. | Current version, declared minor status, optional assent, and guardian details are submitted. Success sends one guardian email and returns to the requested page. A rejected save shows the error, sends no email, and stays on the page. | Passed offline. |
| MG-07 | `confirm_volunteer_signup` enforces guardian consent. | Database · `tests/database/migrations.spec.js` | Synthetic volunteer, role, and waiver settings. | With `is_minor` true, a missing or whitespace-only guardian name, email, or signature raises "Parent or guardian consent is required". It writes no waiver and no seat. Complete consent stores trimmed values, stores a blank phone as null, and sets `parent_signed_at`. Adult consent leaves the guardian columns null. A repeat call after confirmation returns `created: false` and adds no second waiver. | Passed. Verified required guardian fields, rollback, stored values, and retries. |
| MG-08 | Shared age declaration and standalone guardian rules. | E2E and database · `tests/volunteer/minor-consent.spec.js`, `tests/database/migrations.spec.js` | Synthetic accounts, a dated role, and current and legacy waivers. | Complete adult or minor consent satisfies the waiver check and can be reused for an eligible role. An undeclared age or incomplete guardian consent is rejected. A legacy waiver prompts re-signing and stays in history. | Passed offline. [#42](https://github.com/paulhainsworth/volunteer/issues/42) |
| MG-09 | Guardian email content and failure handling. | E2E and handler · `tests/volunteer/minor-consent.spec.js`, `tests/edge/relay-authorization.test.ts`, `tests/edge/notifications.test.ts` | Synthetic notices, escaped display names, and intercepted provider errors. | Notifications use trusted stored activity and server-owned templates. HTML is escaped and provider diagnostics stay out of responses and logs. A delivery failure does not reverse a confirmed signup. | Passed offline. [#40](https://github.com/paulhainsworth/volunteer/issues/40), [#41](https://github.com/paulhainsworth/volunteer/issues/41) |

**How to run:** use `npx --no-install playwright test tests/volunteer/minor-consent.spec.js` for the browser rows and `npm test` for the full suite, including database and Deno rows. A pass means every MG row passes, or fails only on a recorded expected-failure marker, with no unexpected network traffic.

The MG run recorded **15 passes and three expected failures**. The full offline suite recorded **59 passes, four expected failures, and zero unexpected failures**. The extra expected failure is the existing bootstrap gap.

## Risks and gaps

- Database integration uses PostgreSQL 17 and a minimal local Auth schema rather than the full Supabase stack. It verifies repository SQL and selected policy behavior. Hosted gateway and Auth runtime behavior remain open.
- Deployment parity depends on the effective production grants, migration baseline, Auth redirect allowlist, and scheduler settings. Local tests validate checked-in behavior and explicit fixtures. Production configuration needs separate verification.
- The intended scope of public directory fields, permitted administrator capacity overrides, and the exact rate-limit policy need confirmation before making those expectations release gates. Tests can establish the supported paths and flag the unresolved cases.
- Minor status is self-declared and is not stored. No age or date of birth is checked, and the guardian email is not verified. Organizers cannot currently see guardian contact details in any admin view. These are product decisions that MG tests can flag but not settle.
- No real mail receipt, account identity, provider delivery, browser/device matrix beyond Chromium, or live Vercel rewrite is covered. The suite does not exercise live infrastructure.

## How to run

Use a Node release supported by the lockfile, such as Node 22.12 or newer on the Node 22 line. The install commands are one-time setup. Package, browser, and local-image downloads are setup traffic. Test flows use loopback or in-process fakes. The runner starts and removes its own database container. Deno maps remote imports to local stubs and has no network permission.

```sh
npm ci
npx --no-install playwright install chromium
docker pull postgres:17-alpine
npm test
```

Use these commands for a browser-only diagnostic run after the fixture configuration lands.

```sh
npx --no-install playwright test tests/auth tests/integration tests/volunteer tests/organizer
npm run test:report
```

When P2 and P3 land, the component commands will be available individually as well.

```sh
node --test tests/unit/*.test.js
npm run build
npx --no-install playwright test tests/smoke
```

## Baseline run results

`npm test` exited successfully with **30 passes, 0 unexpected failures, and 5 expected failures**. Playwright had 21 passes and two expected failures. Deno had nine passes and three assertions labeled `xfail`. The Deno runner reports a matched known regression as successful. The assertions fail if the known regression changes, so the marker and assertion can be updated together.

| Source | Confirmed regression |
| --- | --- |
| [src/routes/volunteer/MySignups.svelte:25](src/routes/volunteer/MySignups.svelte#L25) | A reload can redirect a signed-in volunteer to login before Auth bootstrap restores the session. |
| [Signup policy migration, line 22](supabase/migrations/20260331000100_allow_admin_and_leader_signup_updates.sql#L22) | The documented bootstrap lacks the leader-domain relation required by this migration. |
| [New-user signup handler, line 114](supabase/functions/create-signup-for-new-user/index.ts#L114) | A failed cancelled-signup reactivation can return success. |
| [New-user signup handler, line 152](supabase/functions/create-signup-for-new-user/index.ts#L152) | A failed guardian-waiver insert can return signup success. |
| [Clinic signup handler, line 143](supabase/functions/submit-kids-clinic-signup/index.ts#L143) | Retrying the same accepted registration inserts a duplicate row. |

## Login fix verification

- Targeted Chromium login, session, and signup run completed with 13 passes.
- Full offline suite completed with 35 passes, four expected failures, and zero unexpected failures. The My Signups reload regression now passes.
- Mocked Edge tests cover welcome and magic-link provider error redaction and the public acknowledgement when no account exists. Production delivery and the remaining authorization, redirect, and rate-limit policies are outside this run.

## Signup fix verification

- The full offline suite passed with 42 passes, one expected failure, and zero unexpected failures. The remaining expected failure tracks the pre-existing database bootstrap gap.
- Disposable PostgreSQL verified last-seat contention, cancelled assignment reactivation, required waiver rollback, retry idempotency, and clinic deduplication and limits. Edge and browser tests used synthetic sessions and mocked providers.
- The production frontend build passed. Production migration history, Auth redirects, and hosted mail and Slack delivery still require release verification.

Apply both signup migrations before deploying the updated Edge Functions and frontend. Verify the account-confirmation redirect and hosted delivery with approved test accounts. If the event requires proof of email ownership, confirm that Supabase Auth requires email confirmation.

## Communications BCC

Run `npx --no-install playwright test tests/roles/admin.spec.js --grep 'BCC batches|admin email completes|waiver reminders only'`. Shared messages go out in batches of up to 49 BCC recipients. Retrying an unchanged draft skips successful batches. Personalized reminders still use one recipient and sign-in link per message.

Run `deno test --no-config --no-check --cached-only --import-map tests/edge/imports.json --allow-env=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY,RESEND_API_KEY,SEND_EMAIL_STAFF_ONLY tests/edge/relay-authorization.test.ts`. The relay requires an administrator for group messages and sends only the hub address in To. It rejects caller-supplied To or CC fields and oversized lists, and passes the retry key to the provider.

## Recorded role review

Run `npm run test:roles` to record the browser suite against the production bundle. The recorded suite uses the [synthetic backend fixture](tests/helpers/browser.js) and blocks unexpected external requests. Review the HTML report and WebM files under `artifacts/role-review/`. Use [the recording runbook](tests/README.md#record-a-role-review) to upload a replayable report to GitHub. Run the database and handler checks separately with `npm test`.

| Role | Feature | Automated browser evidence | Additional coverage needed |
| --- | --- | --- | --- |
| Volunteer and public visitor | Magic-link request, role navigation, sign-out, onboarding, and profile edits and reload | [Login](tests/auth/login.spec.js), [session and onboarding](tests/integration/full-auth-flow.spec.js), [profile and invite](tests/roles/volunteer.spec.js) | Hosted link delivery and changing an account email |
| Volunteer and public visitor | Switch between BHRR and BSC on phones, including copied shifts with new dates, and browse opportunities with labeled filters, retain filter selections when closing the phone panel, view fill counts, see shifts that need people separated into Hills Road Race (BHRR) and Streets Criterium (BSC), accept team invites, use the signup dialog’s full-width affiliation picker in both themes, sign in from the signup dialog and return to the shift with saved profile details, choose another open shift from a signup page, and cancel assignments | [Browse](tests/volunteer/browse-roles.spec.js), [signup and cancellation](tests/volunteer/signup.spec.js), [team invite](tests/roles/volunteer.spec.js) | Hosted shift-specific sign-in link delivery, native sharing, and physical-device checks |
| Public visitor | On the homepage, follow how a volunteer shift supports youth cycling and use the button to return to the shift list. Check the phone layout and the reduced-motion preference. | [Homepage impact](tests/volunteer/browse-roles.spec.js) | Check placement on the deployed homepage |
| Volunteer and public visitor | Share a first name and last initial after confirmation or in My Signups. See it on the matching public shift. Remove it from My Signups. | [Name sharing](tests/volunteer/shift-name-sharing.spec.js) and [signup check](tests/volunteer/signup.spec.js) | Verification on the deployed site |
| Administrator | The shift form saves an admin note to its own table, never with the public shift, shows it again when editing, and a blank note deletes it. Only administrators can read or change notes; leaders, volunteers and anonymous visitors get nothing. | [Admin shift form](tests/roles/admin.spec.js), [database access](tests/database/migrations.spec.js) | Check a note on the deployed admin form |
| Volunteer | The signup page lists date, time, where, check-in, open spots and leader as a label list. Check-in says "At registration" when the shift is at the registration spot. A long description is split into short paragraphs under About this shift, and web addresses become links named for their site. It fits a 320px screen. | [Signup details](tests/volunteer/meeting-point.spec.js), [description text](tests/edge/description-text.test.ts) | Check a long description on the deployed site |
| Volunteer, leader and administrator | A race-day shift shows where to meet on its card, signup page, My Signups, calendar file and emails, beside its own location; other shifts show none. Leaders and admins edit each race day's place and address from their dashboards, and the address links to a map. Anyone can read the meeting points; only leaders and admins can change them. Emails fall back to the defaults when the table cannot be read. | [Meeting point](tests/volunteer/meeting-point.spec.js), [email and calendar](tests/edge/meeting-point.test.ts), [database access](tests/database/migrations.spec.js) | Edit a meeting point on the deployed dashboard and check a shift |
| Operator | The hourly check reports a missed daily summary and NICA digest after 10 a.m. Pacific, unconfirmed clinic registrations, and missing or failing scheduler jobs for enabled emails, once per day. A failed alert email releases its claim, a test run claims nothing, and app roles cannot run the checks. | [Database checks](tests/database/migrations.spec.js), [alert function](tests/edge/delivery-alerts.test.ts) | Send a test alert on production and confirm it arrives |
| Public visitor | `/privacy` opens the privacy notice with its own title, the footer and the analytics choice link to it, and it passes axe in both themes at phone width. | [Routing and footer](tests/volunteer/browse-roles.spec.js), [analytics choice](tests/volunteer/analytics.spec.js), [route scans](tests/accessibility/routes.spec.js) | Check `/privacy` on the deployed site |
| Volunteer | After sending a sign-in link to a free-mail address, Open Gmail (or the matching service) links to that inbox in a new tab; other domains show no button, and "try again." stays on one line. | [Login](tests/auth/login.spec.js), [domain lookup](tests/edge/webmail.test.ts) | Tap the button on a phone after a real sign-in email |
| Volunteer | Invite a friend on an upcoming My Signups card shares the shift's signup link with its name and time, or copies the link when there is no share sheet. The signup confirmation uses the same sharing code. | [My Signups sharing](tests/volunteer/meeting-point.spec.js), [confirmation](tests/volunteer/signup.spec.js) | Share from a phone on the deployed site |
| Volunteer | Each upcoming My Signups card shows What you'll do with a job link, a single When line, Where, and Meet at for race-day shifts; flexible shifts say the leader will set the time and place. | [My Signups summary](tests/volunteer/meeting-point.spec.js), [summary text](tests/edge/description-text.test.ts) | Check a signed-in volunteer's shifts on the deployed site |
| Volunteer | With nothing upcoming, My Signups suggests open shifts: last time's shift first for a returning volunteer, otherwise the most needed. Full, past and held shifts are excluded, and nothing is suggested when a shift is upcoming. | [Shift suggestions](tests/volunteer/shift-suggestions.spec.js) | Check on the deployed site with a returning account |
| Volunteer | A confirmed dated shift offers the same calendar event on the confirmation screen and in My Signups. An undated shift has no export. A calendar file downloaded on a New York device keeps the Pacific shift time and escapes punctuation and line breaks. The cancel dialog closes with Escape and returns focus. | [Signup and cancellation](tests/volunteer/signup.spec.js) | Import into Apple, Google, and Outlook calendars; Safari click-outside fallback |
| Administrator | Assign an administrator to a team, open its shifts under My Roles, and return to the admin dashboard. | [Admin review](tests/roles/admin.spec.js) | Verify on staging after publishing the frontend and leader assignment function |
| Administrator | Users table headers sort with Enter, set `aria-sort` only on the active column, compare names regardless of case, and announce the new order. Deletes and role changes confirm in an in-app dialog, and Cancel leaves the domain in place. | [Admin review](tests/roles/admin.spec.js), [leader review](tests/roles/leader.spec.js) | Screen reader announcement checks with VoiceOver and NVDA |
| Administrator and leader | Press Enter on a coach’s name to open the edit dialog and use the keyboard to delete the coach. Expand and collapse an admin role with Enter and Space. Open the leader’s roster actions with Enter and Tab to Edit or Remove. | [Admin review](tests/roles/admin.spec.js), [leader review](tests/roles/leader.spec.js) | Physical keyboards on mobile |
| Guest and administrator | Outside clicks dismiss shift details and untouched forms. In guest signup, edit-user, and add-volunteer forms, choose Keep editing to retain the draft or Discard changes to close the form. Escape on an edited admin form opens the same confirmation. | [Browse](tests/volunteer/browse-roles.spec.js), [admin review](tests/roles/admin.spec.js) | Safari and touch on physical devices |
| Administrator | Publish an updated event year and verify that the homepage and shift board show the new year. Freeze the browser date so the assertions run against a consistent event calendar. | [Admin review](tests/roles/admin.spec.js) | Hosted publishing |
| Volunteer and public visitor | Adult and minor waivers, guardian delivery requests, kids’ clinic and registration errors | [Minor consent](tests/volunteer/minor-consent.spec.js), [kids’ clinic](tests/volunteer/kids-clinic.spec.js) | Hosted email delivery and waiver content approved by the event owner |
| Volunteer leader | Assigned roster, contact suggestions during assignment, additions, reactivation, rejected writes, duplicate submission, emergency details, editing, and removal | [Assignments](tests/organizer/assignment.spec.js), [leader review](tests/roles/leader.spec.js) | Hosted permission checks with assigned and unassigned test accounts |
| Volunteer leader | Share an invite, email assigned volunteers, and add or remove roles from their domain | [Leader review](tests/roles/leader.spec.js) | Native sharing and mail delivery in a separate approved environment |
| Administrator, leader, and volunteer | Start a new roster year after preview and confirmation. Keep staff, signups, and waiver history. Verify prior-only volunteers are excluded from the active roster and default mailing lists, and reappear on a new signup. Require a mailing-list refresh if the season changes before send. | [Admin browser review](tests/roles/admin.spec.js), [route access](tests/integration/full-auth-flow.spec.js), [database safeguards](tests/database/migrations.spec.js) | Hosted rehearsal after the migration |
| Administrator | Filter Users by a confirmed shift across active and archived volunteers. Distinguish same-named shifts by date and time, review past versus current signups, and export only the selected shift roster. | [Admin browser review](tests/roles/admin.spec.js) | Hosted rehearsal across seasons |
| Administrator and public visitor | Publish a new event year and website copy, preserve a draft after a failed save, reject stale saves, and render the updated copy as plain text. | [Admin browser review](tests/roles/admin.spec.js), [route permissions](tests/integration/full-auth-flow.spec.js), [database policies](tests/database/migrations.spec.js) | Verify the settings migration and published copy after installing on the hosted project |
| Administrator | Dashboard, role create/edit/duplicate/delete, CSV template/import/export, featured and critical role flags, and inline assignment fields in both themes and at phone width | [Admin review](tests/roles/admin.spec.js) | CSV bulk import with mixed success and deleting a role with signups |
| Administrator | Create, edit, and delete domains; assign an existing leader to a domain; promote a volunteer to leader; add and cancel a roster assignment for an existing volunteer; create a volunteer and assign a shift | [Admin review](tests/roles/admin.spec.js), [assignments](tests/organizer/assignment.spec.js) | Create a new account inline while assigning a domain, and change user details |
| Administrator | Send email after session refresh, select recipients by role or schedule, send group messages in BCC, send waiver reminders to all eligible volunteers or one person, toggle daily summaries, manage NICA coaches, copy a NICA summary, and export a NICA roster | [Admin review](tests/roles/admin.spec.js), [PDF export](tests/organizer/pdf-export.spec.js) | Live provider delivery, delivery diagnostics, and hosted scheduler delivery |
| Administrator and volunteer | Shift reminders: claim confirmed signups 7 and 1 days out once each, skip cancelled, undated, and archived-season shifts, claim a rescheduled shift again, keep the claim functions server only, refuse non-service callers, wait until 9 a.m. Pacific, release failed sends, and switch reminders off from Communications. | [Database fixture](tests/database/shift-reminders.sql), [Edge tests](tests/edge/shift-reminders.test.ts), [admin review](tests/roles/admin.spec.js) | Hosted cron run and live delivery after the rollout |
| Volunteer | Shift hand-offs: only the volunteer on a future shift can offer it, a new offer replaces a pending one, only the invited account can read or accept it, acceptance requires a current waiver, the seat moves atomically on a full shift, an offer is accepted once, expired offers and shifts the giver cancelled are refused, and the invitation and acceptance notices reach the right people. | [Database fixture](tests/database/shift-handoffs.sql), [browser flows](tests/volunteer/handoff.spec.js), [mail templates](tests/edge/handoff-mail.test.ts) | Hosted email delivery and a real magic-link round trip with a new account |
| Administrator and volunteer leader | Search the event directory during its enabled window; outside it, `/contacts` opens the club contact page | [Directory review](tests/roles/volunteer.spec.js), [database access matrix](tests/database/migrations.spec.js) | Hosted access matrix |
| Public visitor | Homepage shift discovery, schedule and open spot counts, the East Bay youth cycling headline and lead volunteer photo on desktop and phones, favicon and touch icon, share image, WebPage structured data, canonical URL, robots.txt and sitemap as real files, separate kids and board documents, board navigation back to the hub home, and a Vercel config that does not rewrite unknown paths to the app shell. Also mobile menu dismissal with keyboard focus restoration, and board biographies | [Homepage review](tests/volunteer/browse-roles.spec.js), [mobile navigation and board review](tests/roles/volunteer.spec.js) | Hosted 404 status after deploy and physical-device checks |
| All signed-in roles | Keep title and actions on one row at 1393px, 1256px and 1141px with a long profile email, with the title text never running under the first link (it is hidden when there is no room, as for administrators at 1256px). At 1024px, open the compact menu and dismiss it with Escape. | [Header layout](tests/roles/volunteer.spec.js) | Physical-device checks and browser engines other than Chromium |
| All roles | Start in dark mode with a readable header logo. Verify both themes on the sign-in form, role dialog, and dashboard, keep `<meta name="color-scheme">` in step with the theme, and confirm the saved light preference survives a reload. | [Volunteer review](tests/roles/volunteer.spec.js), [admin review](tests/roles/admin.spec.js) | Browser engines other than Chromium and cross-tab sync |
| All roles | Footer sits at the viewport bottom on short pages, scrolls after long content, and shows the current year from the browser clock. | [Shared layout review](tests/roles/volunteer.spec.js) | Physical-device checks |
| Public visitor | Read current race dates and signup steps in the HTML a crawler sees, get a distinct browser title on each page, and reach the kids clinic and board pages from the footer. See the job index's race weekend timeline, published counts, race and first-timer filters, and open shift counts at phone width. Open a published role for its duties, time commitment, and required checks, follow an open shift to signup, and see an unknown role as unlisted. A matching shift card links to that page in this app. A sag shift stays on the jobs directory. | [Role guide](tests/volunteer/role-guide.spec.js), [browse job links](tests/volunteer/browse-roles.spec.js) | Recorded role review was not run. `npm run test:roles` builds a production bundle and was not run for this change. |

When adding, removing, or changing a feature, update its entry here and its tests in the same PR. Record the affected roles, the scenario and its pass criteria, the test file, any fixture changes, and any remaining gaps. Run the affected cases, then run `npm run test:roles` for a full browser review. Save the GitHub artifact link with the tested commit when a recording is needed for review.

### Regression checks from the recorded role review

Run `npm run test:roles -- tests/roles/volunteer.spec.js tests/roles/admin.spec.js` for these checks with synthetic profiles, Auth tokens, signup records, and relay responses.

- A signed-in reload restores the profile form and stays on its route. A signed-out visit redirects to sign-in without reading a profile. [Profile.svelte](src/routes/Profile.svelte)
- Auth refresh releases the client before profile hydration. The admin form sends one relay request and reports success after the mocked refresh. [Auth store](src/lib/stores/auth.js), [Communications.svelte](src/routes/admin/Communications.svelte)
- Role and schedule filters use confirmed signup records. A role excludes cancelled assignments, a date counts volunteers once across shifts, and a completion month includes its assigned volunteers. [Communications.svelte](src/routes/admin/Communications.svelte)
