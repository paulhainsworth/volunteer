# Codebase Map

Berkeley Bicycle Club uses this app to staff bicycle races, collect waivers, and manage volunteer assignments. It also handles kids’ clinic registration, NICA coach coordination, and volunteer contacts.

### Stack and commands

| Area | Source and locked versions |
| --- | --- |
| Frontend | Svelte 5.43.2, JavaScript ES modules, svelte-spa-router 4.0.1 |
| Build | Vite 7.1.12 and Svelte Vite plugin 6.2.1. The locked Vite package requires Node.js `^20.19.0 \|\| >=22.12.0`. |
| Backend | Supabase Auth and PostgreSQL with row-level security (RLS), Supabase JS and PostgREST JS 2.78.0, and TypeScript Edge Functions on Deno |
| Utilities | date-fns 4.1.0, jsPDF 3.0.4, jsPDF-AutoTable 5.0.7 |
| Browser tests | Playwright with axe-core for accessibility regression checks |

- Install with `npm install`, start with `npm run dev`, build with `npm run build`, and serve the build locally with `npm run preview`. See [package.json](package.json) and [package-lock.json](package-lock.json).
- Run Chromium tests with `npm test`. The other scripts are `npm run test:ui`, `npm run test:headed`, `npm run test:debug`, and `npm run test:report`. [playwright.config.js](playwright.config.js) starts Vite and uses one worker to avoid conflicts in Supabase.
- The frontend targets Vercel. [vercel.json](vercel.json) rewrites `/volunteer` and `/contacts` to the app shell, and `/kids` and `/board` to their own HTML documents. It caches `/assets`. Unknown paths are not rewritten, so they 404. `public/robots.txt` and `public/sitemap.xml` are the crawl files for `https://volunteer.berkeleyomnium.com/`. Supabase is deployed separately. The repository documents `supabase db push` and `supabase migration up` in the [migration guide](supabase/migrations/README.md), and individual deploys such as `supabase functions deploy send-email` in the [email setup guide](EMAIL_SETUP_GUIDE.md). Confirm the database baseline and migration history before applying SQL.

### Directory layout

```text
.
├── .github/workflows/       # Scheduled NICA coach digest invocation
├── google-sheets-apps-script/ # Apps Script and HTML for the board view
├── public/                 # Favicon, touch icon, share image, logos, crawl files, and volunteer-role CSV template
├── scripts/
│   └── sql/                # Manual SQL for cron, diagnostics, and cleanup
├── src/
│   ├── lib/
│   │   ├── components/     # Layout, role forms, bulk upload, and admin controls
│   │   ├── data/           # Kids’ clinic waiver content
│   │   ├── stores/         # Auth, roles, signups, waivers, domains, and other state
│   │   └── utils/          # CSV parsing, time display, timeouts, and other helpers
│   └── routes/
│       ├── admin/          # Roles, volunteers, domains, dashboard, email
│       ├── auth/           # Magic-link login
│       ├── invite/         # Domain invitation flow
│       ├── leader/         # Volunteer leader dashboard
│       └── volunteer/      # Browse, sign up, sign waiver, manage signups
├── supabase/
│   ├── bootstrap/          # Base schema and prerequisite patches exercised in tests
│   ├── functions/          # Signup, clinic registration, email, and digests
│   ├── manual/             # Historical patches and repair SQL
│   └── migrations/         # Timestamped database and policy changes
└── tests/
    ├── accessibility/      # Full-page axe scans in both themes
    ├── auth/               # Magic-link request tests
    ├── database/           # Disposable PostgreSQL migration and policy checks
    ├── edge/               # Deno handler tests with local provider stubs
    ├── helpers/            # Shared browser fixtures
    ├── integration/        # Auth callback, session, and onboarding
    ├── organizer/          # Assignment, leader roster, and PDF export
    └── volunteer/          # Browse, signup, cancellation, and clinic
```

[supabase/bootstrap/SUPABASE_SCHEMA.sql](supabase/bootstrap/SUPABASE_SCHEMA.sql) is the bootstrap schema. Bootstrap and manual SQL add or repair features such as leader domains and RLS. For example, [supabase/manual/ADD_LEADER_DOMAINS.sql](supabase/manual/ADD_LEADER_DOMAINS.sql) and [supabase/bootstrap/ADD_LEADER_DOMAINS_SAFE.sql](supabase/bootstrap/ADD_LEADER_DOMAINS_SAFE.sql) both address leader-domain setup.

### Entry points and data flow

| Path | Responsibility and callers |
| --- | --- |
| [index.html](index.html), [kids.html](kids.html), [board.html](board.html), [src/main.js](src/main.js), [src/App.svelte](src/App.svelte) | Mount the Svelte app, load global styles, initialize auth, and define hash routes. `index.html` includes the canonical URL, share image, WebPage structured data, and a homepage summary that a blocking script removes before paint. `kids.html` and `board.html` are separate documents for those public paths. Navigation in the shell from those documents loads the root page. Routes other than home and login load when opened. The route table includes `/volunteer`, `/roles`, `/roles/:id`, `/signup/:id`, `/leader`, `/admin/*`, `/invite/:domainId`, `/board`, `/kids`, and `/contacts`. |
| [src/lib/stores/auth.js](src/lib/stores/auth.js), [src/lib/components/Layout.svelte](src/lib/components/Layout.svelte) | The app and pages consume session and profile state. Layout renders role-specific navigation. Database access is governed by Supabase policies and function-side checks. |
| [src/lib/actions/modalDialog.js](src/lib/actions/modalDialog.js), [src/lib/stores/notifications.js](src/lib/stores/notifications.js), [src/lib/components/AppDialogs.svelte](src/lib/components/AppDialogs.svelte) | Pages open `<dialog>` elements with the `modalDialog` action, which calls `showModal()`, reports native closes, and accepts `onDismiss` for forms that check for unsaved edits. Pages call `confirmAction()` and `notify()` instead of `confirm()` and `alert()`. `App.svelte` mounts `AppDialogs` once to render the confirmation dialog and the Notifications region. |
| [src/lib/supabaseClient.js](src/lib/supabaseClient.js), [src/lib/supabasePublic.js](src/lib/supabasePublic.js), [src/lib/supabaseUserRest.js](src/lib/supabaseUserRest.js) | The shared client handles Auth and data access. The public client serves anonymous PostgREST requests, and the user REST helper can use the persisted session token independently of Auth refresh. |
| [Website messages](src/lib/websiteMessages.js), [admin editor](src/routes/admin/WebsiteMessages.svelte) | Home, Volunteer Opportunities, and onboarding read published plain text and the active event year. Admin Communications links to the editor. [Database policies](supabase/migrations/20261118001400_add_website_messages.sql) allow public reads and admin edits. |
| [Season rollover](src/routes/admin/SeasonRollover.svelte), [season queries](src/lib/volunteerSeason.js), [season copy](src/lib/seasonCopy.js), [copy migration](supabase/migrations/20261207000000_add_copy_volunteer_shifts.sql), [rollover migration](supabase/migrations/20261118001500_add_volunteer_season_rollover.sql) | Admins control the first year of the active roster and can copy a past season's shifts to new dates through a locked database function that skips existing shifts. Database policies filter public shifts and prevent archived shifts from accepting new confirmations. The volunteer store separates archived users from the active roster and mailing lists and keeps confirmed signup history for the Users shift filter and roster export. |
| [Role guides](src/routes/volunteer/RoleGuide.svelte), [published jobs](src/lib/rolePages.js), [job matching](src/lib/jobGuides.js), [race weekend timeline](src/lib/roleTimeline.js) | `/roles` shows every published job on a race weekend timeline (weeks before to the day after) with its race, experience level, first-timer fit, and open shift count, filterable by race and first-timer fit. `/roles/:id` shows that job’s duties, time commitment, required checks, and a short volunteer note, and lists open shifts of that job with their leader and signup information. A matching shift links there. A shift with no published job, including sag, still links to the jobs directory. The job-guide routes in [App.svelte](src/App.svelte) retry a failed page import with one reload and show [a fallback](src/lib/components/JobGuideUnavailable.svelte) if it still fails. |
| [Vehicle gas](src/lib/vehicleGas.js) | `reimbursesVehicleGas` is true for a sag shift and for a full-race follow car. The shift card, shift details, signup page, and upcoming signup show `vehicleGasNote`. The full-race follow car job page shows it too. A leadout follow car does not. |
| [Shift card](src/lib/components/ShiftCard.svelte), [line icons](src/lib/components/Icon.svelte) | Every shift list in `BrowseRoles.svelte` (the critical spotlight and each team) renders the same card. The parent works out the labels; the card hides the place when the meeting point names it, hides the race line under a race heading, shows a badge only for filling, full or the visitor's own shift, and pins Sign Up and Details to the bottom. Shift details, My Signups and the admin dashboard tiles use the same line icons. |
| [Course marshal places](src/lib/courseMarshalPlace.js), [place block](src/lib/components/CourseMarshalPlace.svelte) | A course marshal shift for the Hills Road Race shows the Orinda BART East Lot and a map of the Three Bears course. A course marshal shift for the Streets Criterium shows registration at McGee Avenue and Hearst Avenue and a map of the criterium course. The course marshal job page shows both. Shift cards, shift details, signup, and upcoming signups use the same places. |
| [src/lib/stores/roles.js](src/lib/stores/roles.js), [src/lib/stores/signups.js](src/lib/stores/signups.js), [src/lib/volunteerSignup.js](src/lib/volunteerSignup.js) | Browse and roster views read roles and signup state. Roles fetch public fill counts through `get_confirmed_signup_counts`. For a signed-in visitor, the shift list reads their own signups and their team's season count through `get_my_team_volunteer_count` ([migration](supabase/migrations/20261208000000_add_my_team_volunteer_count.sql)). Signed-in signup uses `confirm_volunteer_signup` to record capacity and consent in one transaction. Guest signup waits for account verification when Auth returns no session. The shared [returning volunteer link](src/lib/components/ReturningVolunteerLink.svelte) opens sign-in with the selected shift ID. App startup resumes the shift from the same callback used by guest verification. |
| [src/routes/admin/RolesList.svelte](src/routes/admin/RolesList.svelte), [src/routes/admin/VolunteersList.svelte](src/routes/admin/VolunteersList.svelte), [src/routes/leader/Dashboard.svelte](src/routes/leader/Dashboard.svelte) | Own roster management, including adding volunteers to roles through database writes and Edge Function calls. The two admin pages share [adminVolunteerSignup.js](src/lib/adminVolunteerSignup.js) for session validation, assignment requests, and welcome email. |
| [Admin dashboard](src/routes/admin/Dashboard.svelte) | Links to Roles with a `roster` shift ID to expand the matching roster, and to Communications with `recipient=waiver_unsigned` to preselect the waiver reminder audience. |
| [Profile access](src/lib/profileAccess.js) | Reads the current account’s profile and requests emergency-contact details through authorized operations. Staff use these reads separately from ordinary roster queries. |
| [Volunteer analytics](src/lib/analytics.js) | The shared layout offers an optional analytics preference. The production build can load GA4 for consented anonymous visits to two public routes. |
| [BHRR registration place](src/lib/bhrrPlace.js), [BhrrRegistrationPlace.svelte](src/lib/components/BhrrRegistrationPlace.svelte) | A Berkeley Hills Road Race registration shift, and the Saturday note on the registration job page, show the Orinda BART East Lot. The street address and an optional trip come from the public BART Legacy API. Sunday criterium registration is left unchanged. |
| [Public shift names](src/lib/shiftNameSharing.js) | The shift list, signup page, and [friend shift search](src/routes/volunteer/FriendShifts.svelte) read opt-in names through a bounded public RPC. The shift list and signup page read the shift leader through `get_public_shift_leaders`. An admin or that shift's leader reads confirmed names through `get_staff_shift_roster`. The confirmation page and My Signups use owner-only RPCs. [Database migration](supabase/migrations/20261208010000_add_shift_name_sharing.sql) |
| [Teammate shifts](src/lib/components/TeammateShifts.svelte) | My Signups groups opt-in names from the caller’s profile team by shift through `get_my_teammate_shifts`. The authenticated RPC reuses public name-sharing eligibility. |
| [Shift suggestions](src/lib/shiftSuggestions.js), [ShiftSuggestions.svelte](src/lib/components/ShiftSuggestions.svelte) | My Signups loads the shift list through `roles.fetchRoles` only when the volunteer has nothing upcoming, then ranks open shifts: same name as a past shift first, then open critical spots, fill and date. A failed load shows no suggestions. |
| [Calendar download](src/lib/utils/downloadRoleCalendar.js) | Signup confirmation and My Signups use the same Pacific-time calendar file and event identifier for a confirmed dated shift. |
| [src/lib/handoffs.js](src/lib/handoffs.js), [src/routes/volunteer/Handoff.svelte](src/routes/volunteer/Handoff.svelte), [hand-off migration](supabase/migrations/20261130000100_add_shift_handoffs.sql) | My Signups offers a shift through `create_shift_handoff`. The `/handoff/:id` page reads it with `get_shift_handoff` and accepts through `accept_shift_handoff`, which moves the seat in one transaction. A link opened before sign-in is kept in `localStorage` and resumed by `App.svelte`. |
| [src/lib/stores/waiver.js](src/lib/stores/waiver.js), [waiver migration](supabase/migrations/20261118000300_enforce_shared_volunteer_waiver_policy.sql) | The browser reads waiver status and signs through authenticated RPCs. Standalone signing uses age at signing. Role signup uses the role date when set. Both share guardian checks and require renewal when a previous record lacks an age declaration. |
| [src/lib/organizerVolunteerSignup.js](src/lib/organizerVolunteerSignup.js) | Shares the new-volunteer assignment request across admin and leader screens. Owns the leader flow for assigning an existing volunteer. |
| [src/lib/meetingPoints.js](src/lib/meetingPoints.js), [MeetingPointsEditor.svelte](src/lib/components/MeetingPointsEditor.svelte), [meeting point migration](supabase/migrations/20261209110000_add_race_meeting_points.sql) | `race_meeting_points` holds each race day's check-in place and address. The shift pages load it once per page view and fall back to `defaultMeetingPoints` in `raceDays.js`; the leader and admin dashboards edit it. Emails read it through [meeting-point.ts](supabase/functions/_shared/meeting-point.ts). |
| [Events migration](supabase/migrations/20261210120000_add_events.sql) | `events` and `event_owners` are the first step toward events for other clubs. Shifts, teams and race meeting points carry an `event_id`; a column default and an insert trigger put anything without one in Berkeley Omnium (`b0000000-0000-4000-8000-000000000001`). `is_event_owner` and `can_manage_event` back new owner-only policies on shifts, teams, meeting points and signups, and `profile_visible_to_current_volunteer` lets an owner read the people in their event. [Per-event waiver and season](supabase/migrations/20261210130000_add_event_waiver_and_season.sql) gives each event its own `waiver_settings` and `volunteer_season` row (Berkeley Omnium is `id = 1`) and an `event_id` on `waivers`; [events.js](src/lib/events.js) holds the Berkeley Omnium id, and the volunteer roster counts only its waivers. Every Berkeley Omnium list read (shift lists and featured shifts in `roles.js`, the team list in `domains.js`, admin role pickers, Domains, Season rollover, the CSV team lookup) filters on `event_id`, as do the daily admin summary and the NICA coach digest (`signupsInEvent` in [_shared/events.ts](supabase/functions/_shared/events.ts)). No screen creates events yet. |
| [Events admin](src/routes/admin/Events.svelte), [add-event-owner](supabase/functions/add-event-owner/index.ts), [event helpers](src/lib/events.js) | `/admin/events` (admin nav **Events**) lists events with their owners, creates draft events (`eventSlug` builds the short name), and removes owners directly in `event_owners`. Adding an owner calls `add-event-owner`, which checks the caller is an admin, finds or creates the account by email without changing its site role, and inserts the ownership. An optional invitation (`ownerInviteEmail`) goes out through `send-email`. Creating an event copies Berkeley Omnium's teams and current-season shifts into it by default through `copy_event_template` ([migration](supabase/migrations/20261211100000_add_event_template_copy.sql)); an empty draft shows a button to copy later. Each card shows its shift and team counts and links to the event page. |
| [Site event](src/lib/siteEvent.js), [event shift list](src/routes/events/EventShiftList.svelte), [app routes](src/App.svelte) | The address decides which event the site is for. Berkeley Omnium's addresses (`volunteer.berkeleyomnium.com`, localhost, `*.vercel.app`) are known without a lookup and keep today's routes. Any other address is looked up in `events.domain` (visitors see live events only); it gets the event's shift list at `/` and `/volunteer`, the volunteer pages, owner pages and sign-in, but no Berkeley Omnium home page, job guides, club pages or admin screens. The header, footer and tab title use the event's name there. In development and tests, `localStorage['volunteer:site-host']` pretends to be another address. |
| [My events](src/routes/events/MyEvents.svelte), [event page](src/routes/events/ManageEvent.svelte), [waiver migration](supabase/migrations/20261211110000_add_save_event_waiver.sql) | `/events` lists the events the signed-in person owns (all events for administrators); the nav shows **My Events** to owners after checking `event_owners`. `/events/:id` asks `can_manage_event` before loading anything, then shows the event's status and counts and a waiver editor that saves through `save_event_waiver`. Berkeley Omnium's waiver is read-only there. For other events the page also loads the event's teams and shifts (with signup counts) and renders [shift editor](src/routes/events/EventShifts.svelte) and [team editor](src/routes/events/EventTeams.svelte), which write `volunteer_roles` and `volunteer_leader_domains` directly under the owner policies from step 1a. A shift with signups has no delete button, because deleting a shift deletes its signups. A [volunteer roster](src/routes/events/EventRoster.svelte) lists each shift's confirmed volunteers (name, email, phone; the shifts query embeds signups and `profiles!volunteer_id`) and downloads them as CSV with quote and formula escaping. A [domain section](src/routes/events/EventDomain.svelte) connects, checks and disconnects the event's domain through `manage-event-domain` and shows the DNS records still to set. Berkeley Omnium's page links to Roles and Domains instead and has no domain section. |
| [src/lib/roleAdminNotes.js](src/lib/roleAdminNotes.js), [admin notes migration](supabase/migrations/20261209100000_add_shift_admin_notes.sql) | The shift form loads and saves an admin-only note in `volunteer_role_admin_notes`, kept apart from the public `volunteer_roles` row. Row-level security lets only administrators read or write it. |
| [src/lib/rosterWrites.js](src/lib/rosterWrites.js) | The one place that puts a volunteer on a shift or takes them off. Assigning confirms a cancelled signup again instead of inserting a duplicate (signups are unique per volunteer and shift). Removing marks the signup cancelled, never deletes it. Used by the leader dashboard, admin volunteer dialogs and My Signups cancellation. |
| [Generic and volunteer mail](supabase/functions/send-email/index.ts) | Verifies the caller, restricts custom email to staff and BCC groups to administrators, and builds volunteer mail from claimed signup or waiver activity. |
| [src/routes/KidsClinic.svelte](src/routes/KidsClinic.svelte), [src/lib/submitKidsClinicSignup.js](src/lib/submitKidsClinicSignup.js) | Submit public clinic registration and waiver information to the `submit-kids-clinic-signup` function, which reserves one registration through `reserve_clinic_registration` and records optional email delivery separately. |
| [Clinic confirmation check](scripts/check-clinic-confirmations.py) | Runs the read-only confirmation count through `psql` and signals unrecorded confirmations or missing counts. |
| [send-delivery-alerts](supabase/functions/send-delivery-alerts/index.ts), [delivery alert migration](supabase/migrations/20261208170000_add_delivery_alerts.sql) | An hourly pg_cron job calls the function, which claims the day's new problems through `claim_delivery_alerts` and emails the `ALERT_EMAIL` secret. `delivery_health_problems` holds the checks; `release_delivery_alerts` frees a claim when the alert email fails. |
| [src/routes/Privacy.svelte](src/routes/Privacy.svelte) | The privacy notice at `#/privacy`. `/privacy` rewrites to `index.html` and [route-boot.js](public/route-boot.js) sets the hash. Update it when the hub starts collecting, sharing or keeping data differently. |
| [src/routes/Contacts.svelte](src/routes/Contacts.svelte), [src/routes/Board.svelte](src/routes/Board.svelte) | Contacts calls `search_volunteer_contacts` until the end of the 2027 race weekend (`src/lib/contactsAvailability.js`); outside it, `/contacts` and `#/contacts` send visitors to the Berkeley Bicycle Club contact page. The board route presents the external board view. See the [Apps Script setup](google-sheets-apps-script/README.md). |
| [supabase/functions/](supabase/functions/), [.github/workflows/nica-coach-digest-cron.yml](.github/workflows/nica-coach-digest-cron.yml), [scripts/sql/](scripts/sql/) | Edge Functions integrate with Resend and Slack. GitHub Actions invokes the NICA digest. [The NICA monitor](scripts/check-nica-schedule.py) reads Actions metadata and reports schedule age and digest request status. [The local runner](scripts/run-nica-monitor-local.sh) records state and requests macOS desktop alerts. [The local installer](scripts/setup-nica-monitor-local.py) manages the LaunchAgent. [The scheduler inventory](scripts/sql/CHECK_NOTIFICATION_SCHEDULERS.sql) reports configured database jobs and recent run counts. SQL scripts document Supabase cron for the daily admin summary, shift reminders, and an alternate NICA digest scheduler. `send-shift-reminders` claims due reminders through `claim_shift_reminders` and reuses the `send-email` templates. |

### Configuration

Function names in the table refer to `supabase/functions/<name>/index.ts`.

| Names | Where read |
| --- | --- |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | The three Supabase client modules above, `src/lib/stores/auth.js`, and `src/lib/submitKidsClinicSignup.js`. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | `add-event-owner`, `admin-add-role-volunteer`, `create-leader`, `create-volunteer-and-signup`, `send-daily-admin-summary`, `send-magic-link`, `send-nica-coach-digest`, `send-shift-reminders`, `send-welcome-with-magic-link`, and `submit-kids-clinic-signup`. The GitHub workflow reads both names from repository secrets. |
| `SUPABASE_ANON_KEY` | `create-signup-for-new-user` forwards the authenticated caller for older clients. |
| `RESEND_API_KEY` | `send-email`, `send-daily-admin-summary`, `send-magic-link`, `send-nica-coach-digest`, `send-shift-reminders`, `send-welcome-with-magic-link`, and `submit-kids-clinic-signup`. |
| Scheduled mail authorization | [scheduled-mail-auth.ts](supabase/functions/_shared/scheduled-mail-auth.ts) checks the configured service-role credential for the NICA digest, daily admin summary, and shift reminders. |
| `AUTH_MAIL_ALLOWED_ORIGINS` | Optional environment override for the server-owned sign-in destinations. |
| `VERCEL_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` | `manage-event-domain`: adds, checks and removes an event's domain on the Vercel project. Without them the function answers that domain connection isn't set up. |
| `AUTH_MANAGEMENT_TOKEN` | `manage-event-domain`: a Supabase personal access token that edits this project's Auth redirect list (`uri_allow_list`); the project ref comes from `SUPABASE_URL`. Supabase refuses secret names starting with `SUPABASE_`, hence the name. |
| `SEND_EMAIL_STAFF_ONLY` | Temporary compatibility override during the generic email rollout. Staff-only mode is the default. |
| `DAILY_ADMIN_SUMMARY_SLACK_WEBHOOK_URL` | `send-daily-admin-summary`. |
| `SLACK_BOT_TOKEN`, `SLACK_SIGNUP_CHANNEL_ID` | `create-volunteer-and-signup`. |
| `CI` | `playwright.config.js` controls retries, exclusive tests, and dev-server reuse. |

### Conventions and maintenance

- Route and component files use PascalCase. State generally lives in Svelte stores. [src/app.css](src/app.css) defines global styles, and components use scoped CSS. [jsconfig.json](jsconfig.json) configures editor JavaScript checking. [package.json](package.json) defines no lint or format scripts.
- Supabase setup spans the bootstrap schema, manual SQL patches, and timestamped migrations. Which patches have already run in production needs confirmation. Use the tracked `.env.example` and Node 22 selector for local development.
- `npm audit --package-lock-only` reported 11 affected packages (one critical, eight high, two moderate), including jsPDF, Vite, and Svelte. Production reachability remains unverified.
- [RoleManagementDialogs.svelte](src/routes/admin/roles/RoleManagementDialogs.svelte) renders leader dialogs and owns the domain email workflow. [VolunteerManagementDialogs.svelte](src/routes/admin/volunteers/VolunteerManagementDialogs.svelte) owns the Users page dialogs for editing, creating, and assigning volunteers.
- `src/routes/auth/Signup.svelte` and `src/routes/auth/ResetPassword.svelte` are absent from the current route table. Organizer-created signup notifications use the server-owned Slack sender.

## Testing

- Run all implemented checks with `npm test`. [tests/run.mjs](tests/run.mjs) runs Playwright and Deno. [tests/README.md](tests/README.md) documents Node, Chromium, Deno, and Docker prerequisites and report paths.
- Browser tests use a dedicated local Vite server and synthetic Auth, REST, RPC, and function responses. Database checks run in a fresh PostgreSQL container without networking. Edge handler tests use local imports and stub external providers.
- [TEST_PLAN.md](TEST_PLAN.md) tracks coverage, expected failures, and remaining P2 and P3 work. Run the suite locally before opening a pull request.
- Run `npm run test:roles` to build the app and record the volunteer, leader, and admin browser flows with fixture data. The [recording runbook](tests/README.md#record-a-role-review) explains how to save the report and videos as an opt-in GitHub Actions artifact.

- [Minor and guardian consent tests](tests/volunteer/minor-consent.spec.js) exercise both consent forms and both guest entry points. The test plan records the remaining policy decision and expected failures.

### Open questions

1. What schema baseline, bootstrap and manual patches, and RLS policies are applied in production, and how should a new environment reproduce them?
2. Which Vercel and Supabase projects serve production and staging, and which environment can engineers use to test signups and outbound notifications?
3. Which Edge Functions and schedulers are active in production, including the alternative NICA digest schedulers?
