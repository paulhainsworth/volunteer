# Volunteer production readiness roadmap

Updated December 8, 2026. This is the delivery sequence for the volunteer hub. The club and event staffed today are the Berkeley Bicycle Club and the Berkeley Omnium. The [codebase map](CODEBASE_MAP.md) describes the architecture, the [audit](AUDIT.md) records the evidence, and the [test plan](TEST_PLAN.md) tracks verification. Use [PRODUCTION_PRIORITIES.md](PRODUCTION_PRIORITIES.md) for the original organizer workflow requirements.

## Remaining work · December 8, 2026

Production runs `main` from December 8. The 2027 season is open: the event year, roster year, race dates, kids clinic date and 2027 shifts are published. All tracked issues except [#13](https://github.com/paulhainsworth/volunteer/issues/13) are closed. Open items, in priority order:

| Item | Status | What is needed |
| --- | --- | --- |
| Shift reminders | Live since 2026-12-10. The `shift-reminder-email` job runs every 15 minutes on production and the Communications switch is on (it had been off). A manual call returned 200 and skipped because it was before 9:00 Pacific. No confirmed shift falls within 8 days; the first reminders go out on 2027-01-13 for the 2027-01-20 shifts. | Confirm the first reminders on 2027-01-13: check `shift_reminder_sends` and the function logs ([rollout](docs/operations.md#shift-reminder-rollout)). |
| Sign-in mail on production | The current sign-in functions were deployed December 8. Staff signed in on production through the previous version that week. | One live check: request a sign-in link from a shift's signup screen with a real account, open it, and confirm it returns to that shift. |
| Delivery alerts ([#13](https://github.com/paulhainsworth/volunteer/issues/13)) | The club chose the alert recipient on December 8. An hourly hosted check is built and tested offline. | Apply the migration, set the `ALERT_EMAIL` secret, deploy `send-delivery-alerts`, schedule it and send a test alert ([rollout](docs/operations.md#delivery-alerts)). |
| Volunteer analytics | Live since 2026-12-09. Vercel production sets `VITE_VOLUNTEER_ANALYTICS=true`. Enhanced Measurement is off on stream `G-ZYDWGPB1SB`. The live check passed 12/12: no tag or cookies before consent or after refusal, page views only for the home and shift list, nothing from sign-in, signup or My Signups, no scroll events, withdrawal deletes the cookies and stops the tag, and Global Privacy Control blocks it. Known: the Google tag sends its own first `page_view` (title "Berkeley Omnium Volunteer Hub") beside ours ("Volunteer Hub"), so home views count twice unless reports filter by title. Decided on 2026-12-10: reports filter to the "Volunteer Hub" titles; no code change. | Confirm page views arrive in the GA4 property and add the title filter to the reports. |
| Events for other clubs | In scope, not built. Decided on 2026-12-10: an Event Owner creates the event, and a new event starts as a copy of the Berkeley Omnium setup (races, jobs, shifts, teams and guides) that the owner then edits. The app is single-club today: one season row, Berkeley branding, race days in code, and a single admin role. Also decided on 2026-12-10: a Berkeley Omnium admin invites each Event Owner (no open sign-up); each event runs on its own domain, and the Event Owner can set any domain they control; the owner supplies the event's waiver text; an owner sees volunteers only for their own event. Step 1 (data model) is live since 2026-12-10: events and event owners with Berkeley Omnium as the first event ([PR #201](https://github.com/paulhainsworth/volunteer/pull/201)), and per-event waiver and season settings ([PR #202](https://github.com/paulhainsworth/volunteer/pull/202)). Production data was unchanged by both migrations. | Next: step 2, administrator invites for Event Owners; then create from the Berkeley Omnium template, owner admin and waiver editor, domain connection, routing by domain, and club-branded emails. Custom domains need each domain added to the Vercel project and to the Supabase Auth redirect list, and the owner must point the domain's DNS at Vercel. |

Decided on December 8: volunteers who signed the waiver in 2026 do not re-sign for 2027, so the current waiver version stays.

Verified by the organizers on December 8: the hosted race-day rehearsal, and the live checks of waiver reminders, calendar imports and the 2027 rollover.

Live since December 8: staff contacts directory open through the 2027 race weekend ([PR #157](https://github.com/paulhainsworth/volunteer/pull/157)), shift suggestions on My Signups ([PR #158](https://github.com/paulhainsworth/volunteer/pull/158)), and one module for roster writes, which also fixes re-adding a volunteer who cancelled ([PR #159](https://github.com/paulhainsworth/volunteer/pull/159)).

## Current baseline

| Flow | What is in the repository | Evidence and limits |
| --- | --- | --- |
| Prepare roles and rosters | Admin role CRUD, duplication, bulk CSV upload, and volunteer assignment. | [RolesList.svelte](src/routes/admin/RolesList.svelte), [BulkUpload.svelte](src/lib/components/BulkUpload.svelte), [assignment tests](tests/organizer/assignment.spec.js). The full event CSV rehearsal is still open. |
| Browse and sign up | Homepage shift discovery, public role browsing with compact filters on phones, guest and signed-in signup, waiver collection, My Signups, and cancellation. | [Volunteer routes](src/routes/volunteer/), [browse tests](tests/volunteer/browse-roles.spec.js). Signup, waiver integrity, and retries passed offline in [PR #28](https://github.com/paulhainsworth/volunteer/pull/28). Rehearse shared adult and minor waiver validation and legacy renewal before promotion. Hosted verification remains open, including delivery of a returning-volunteer sign-in link and return to the selected shift. |
| Measure public page visits | Production runs opt-in GA4 for anonymous visits to the home and shift-browse pages. | [Offline consent checks](tests/volunteer/analytics.spec.js) and a 12-point live check on 2026-12-09 (see [rollout steps](docs/operations.md#volunteer-analytics-rollout)). |
| Find friends on shifts | Adults can show their first name and last initial on individual confirmed public shifts by opting in. Visitors can use a linked public page to search shared names and find the same shift. | The [original name-sharing feature](https://github.com/paulhainsworth/volunteer/pull/146) is live. [Search and page checks](TEST_PLAN.md#public-shift-names) run locally. |
| Sign in and onboard | Magic-link login, role-specific navigation, and emergency-contact onboarding. | [Login](src/routes/auth/Login.svelte), [auth integration tests](tests/integration/full-auth-flow.spec.js). The reload fix passed offline and merged in [PR #25](https://github.com/paulhainsworth/volunteer/pull/25). Production delivery is unverified. |
| Delegate and communicate | Domain management, leader dashboard, organizer email, and scheduled summaries. | [Domains](src/routes/admin/Domains.svelte), [leader dashboard](src/routes/leader/Dashboard.svelte), [Communications](src/routes/admin/Communications.svelte), [digest workflow](.github/workflows/nica-coach-digest-cron.yml). Sender ownership and live scheduler behavior need verification. |
| Run clinic and NICA workflows | Kids’ clinic registration and consent, NICA roster PDF export, and coach digest code. | [KidsClinic.svelte](src/routes/KidsClinic.svelte), [PDF export test](tests/organizer/pdf-export.spec.js), [NICA digest function](supabase/functions/send-nica-coach-digest/index.ts). Clinic retry deduplication passed offline in [PR #28](https://github.com/paulhainsworth/volunteer/pull/28). |

As of this review, the offline suite and audit links are merged. The login and signup fixes are merged and verified offline. Automatic GitHub tests were removed. Run the suite locally before a release. Live Supabase policies, migration history, and provider delivery are unverified. [Test baseline](https://github.com/paulhainsworth/volunteer/pull/4) · [Audit links](https://github.com/paulhainsworth/volunteer/pull/24) · [Login PR](https://github.com/paulhainsworth/volunteer/pull/25)

## Phase 1 · Restore the release checks and contain access risk

| Order | Deliverable | Complete when | Tracking |
| --- | --- | --- | --- |
| 1 | Maintain local release checks | Run the local suite and production build. Close the remaining permission and preview coverage gaps. | [#7](https://github.com/paulhainsworth/volunteer/issues/7), [#11](https://github.com/paulhainsworth/volunteer/issues/11), [PR #25](https://github.com/paulhainsworth/volunteer/pull/25) |
| Parallel | Confirm profile and directory access and administrator provisioning | An environment owner verifies effective access. Offline tests cover the approved audience, emergency-contact fields, and role changes. Hosted grants and the staged emergency-contact rollout still need verification. Administrator setup uses individual invitations. | [#16](https://github.com/paulhainsworth/volunteer/issues/16), [#18](https://github.com/paulhainsworth/volunteer/issues/18), [#19](https://github.com/paulhainsworth/volunteer/issues/19) |
| Parallel | Restrict outbound email and finish magic-link safeguards | Organizer and public workflows have explicit permission and redirect rules, rate limits, and passing tests with fake delivery. | [#17](https://github.com/paulhainsworth/volunteer/issues/17), [#20](https://github.com/paulhainsworth/volunteer/issues/20) |

## Phase 2 · Protect signup and make deployment reproducible

| Order | Deliverable | Complete when | Tracking |
| --- | --- | --- | --- |
| 1 | Verify the hosted database baseline | The disposable upgrade and legacy data preservation are verified. The staging migration ledger matched the repository. Run the baseline report against the approved production target before promotion and follow the [security rollout checkpoints](docs/operations.md#security-rollout-checkpoints). | [#6](https://github.com/paulhainsworth/volunteer/issues/6), [#8](https://github.com/paulhainsworth/volunteer/issues/8) |
| 2 | Make volunteer signup consistent | Signup is bound to verified identity. A last-seat race yields at most one confirmed assignment, and failed consent or assignment writes produce an accurate outcome. Retries avoid duplicates. | [#5](https://github.com/paulhainsworth/volunteer/issues/5), [#21](https://github.com/paulhainsworth/volunteer/issues/21) |
| 3 | Make clinic registration safe to retry | Repeated submission keeps one registration, request limits are tested, and mail failure reports whether the registration was saved. | [#23](https://github.com/paulhainsworth/volunteer/issues/23) |
| Parallel | Triage dependency advisories | Prioritize findings by actual reachability. Compatible upgrades pass the full offline suite, browser PDF export, and production build. | [#22](https://github.com/paulhainsworth/volunteer/issues/22) |

## Phase 3 · Rehearse race-day operations

| Deliverable | Complete when | Tracking |
| --- | --- | --- |
| Delivery and monitoring | Each event has one intended notification path. Local checks cover NICA schedule health, clinic confirmation counts, database inventory, alternate scheduler setup, digest duplicate protection, and scheduler credentials. Inventory hosted jobs and confirm their configured credentials before rollout. Verify hosted delivery monitoring and choose a shared alert recipient. | [#9](https://github.com/paulhainsworth/volunteer/issues/9), [#13](https://github.com/paulhainsworth/volunteer/issues/13) |
| Data cleanup | Operators can verify the target, preview the affected rows, and rehearse recovery on disposable data. | [#12](https://github.com/paulhainsworth/volunteer/issues/12) |
| Event rehearsal | On an approved test environment, an organizer imports a representative CSV, checks public roles and counts, assigns a leader, and sends to test recipients. A volunteer signs in, signs a waiver, signs up, reloads, and cancels. A clinic registration and NICA export complete with fixture data. | [Original organizer requirements](PRODUCTION_PRIORITIES.md), [test plan](TEST_PLAN.md) |

The [offline phone rehearsal](TEST_PLAN.md#offline-race-day-rehearsal) covers the volunteer sequence with fixtures. The restored [Vercel staging frontend](https://volunteer-git-omnium2026-paul-hainsworths-projects.vercel.app/) uses `volunteer-staging`. A synthetic administrator completed sign-in and dashboard reload there. The organizers completed the hosted race-day rehearsal on December 8, 2026.

Before promotion, record the Vercel and Supabase targets, verify migration and function versions, confirm the intended access and scheduler settings, run the build and key-route smoke checks, and document rollback. The [test plan](TEST_PLAN.md) lists remaining pure-logic and build smoke coverage.

## Phase 4 · Reduce maintenance cost

Remove starter scaffolding and stale test output. Confirm the supported auth routes before removing legacy components. Consolidate roster write logic after leader assignments, organizer permissions, failure handling, and notifications have regression coverage. Keep UI polish, accessibility, and performance work tied to findings from the event rehearsal. [#10](https://github.com/paulhainsworth/volunteer/issues/10) · [#14](https://github.com/paulhainsworth/volunteer/issues/14) · [#15](https://github.com/paulhainsworth/volunteer/issues/15)

Playwright checks the main routes in both themes and [tracks known findings](tests/accessibility/baseline.json) by route and theme. The Roles and Users pages delegate dialog workflows to dedicated components. See the [test plan](TEST_PLAN.md#accessibility-regression-checks) and [DEV-02](AUDIT.md#defer).

Automatic shift reminders (7 days and 1 day before dated shifts) and volunteer shift hand-offs to a named person are approved. Both are deployed to production. Hand-offs are live. Reminders send once the scheduler job from the [shift reminder rollout](docs/operations.md#shift-reminder-rollout) is created. QR check-in, SMS, and hours tracking are out of scope for this hub. A club other than the Berkeley Bicycle Club may add an event it names. Adding a club's event is in scope and not built. Keep event templates, expanded reporting, and volunteer preferences in the feature backlog until organizers confirm their priority.
