# Bootstrap a disposable volunteer database

Use [the bootstrap script](../scripts/bootstrap-local-db.sh) on a blank local database that already has Supabase Auth objects and database roles. It applies the base schema, required leader and affiliation patches, and public signup counts before the timestamped migrations. A failure rolls back the transaction.

With approved local database connection variables set, run:

```sh
sh scripts/bootstrap-local-db.sh
```

The script checks for Auth dependencies and refuses a database with existing volunteer tables. It accepts local connections only. Use a disposable database that you can recreate.

## Hosted setup and upgrades

For a new staging project, use the [prerequisite SQL order](../supabase/README.md#bootstrap-exercised-in-tests), then apply the timestamped migrations with [migration tracking](../supabase/migrations/README.md). Confirm the project target before using the SQL Editor or migration tools. Rehearse login, role availability, and waiver signing with synthetic accounts.

For an existing environment, connect `psql` to the approved target using your normal database connection profile. Check the reported target before running the read-only baseline report.

```sh
psql -X -c '\conninfo'
psql -X -f scripts/sql/CHECK_DATABASE_BASELINE.sql
```

Compare the returned versions with the filename prefixes under [supabase/migrations](../supabase/migrations/). Review missing objects, missing versions, and unapplied manual prerequisites before choosing an upgrade path. The baseline report reads metadata only. It distinguishes the typed mail and waiver functions required before frontend promotion from the profile-read policy installed afterward. See the [security rollout checkpoints](operations.md#security-rollout-checkpoints). Verify effective access policies and rehearse the upgrade separately. Keep hosted migration history under the [Supabase migration workflow](../supabase/migrations/README.md). The local bootstrap script does not write hosted migration history. Confirm deployed functions, configuration names, and the active scheduler separately before promotion. See [issue #6](https://github.com/paulhainsworth/volunteer/issues/6).

## Teammate shifts

[The teammate shift migration](../supabase/migrations/20261209030000_add_my_teammate_shifts.sql) adds the authenticated `get_my_teammate_shifts()` RPC for My Signups. The RPC matches profiles by team or club affiliation and checks each name share against the existing eligibility view. The result contains only the caller’s team name, shared display names, and shift details. Apply the migration before publishing the frontend that calls it.
