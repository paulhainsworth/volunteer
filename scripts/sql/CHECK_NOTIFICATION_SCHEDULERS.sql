\set ON_ERROR_STOP on
BEGIN READ ONLY;

SELECT to_regclass('cron.job') IS NOT NULL AS jobs_available,
       to_regclass('cron.job_run_details') IS NOT NULL AS history_available
\gset

\if :jobs_available
WITH expected(job_name) AS (VALUES
  ('daily-admin-summary-email'),
  ('nica-coach-digest-email'),
  ('shift-reminder-email')
)
SELECT expected.job_name,
       count(job.jobid) AS installed_jobs,
       count(job.jobid) FILTER (WHERE job.active) AS active_jobs,
       string_agg(DISTINCT job.schedule, ', ' ORDER BY job.schedule) AS schedules
FROM expected
LEFT JOIN cron.job AS job ON job.jobname = expected.job_name
GROUP BY expected.job_name
ORDER BY expected.job_name;

\if :history_available
SELECT job.jobname AS job_name,
       max(run.start_time) AS last_started_in_window,
       count(*) AS runs_in_window,
       count(*) FILTER (WHERE run.status = 'succeeded') AS succeeded_runs,
       count(*) FILTER (WHERE run.status = 'failed') AS failed_runs
FROM cron.job AS job
JOIN cron.job_run_details AS run ON run.jobid = job.jobid
WHERE job.jobname IN ('daily-admin-summary-email', 'nica-coach-digest-email', 'shift-reminder-email')
  AND run.start_time >= now() - interval '48 hours'
GROUP BY job.jobname
ORDER BY job.jobname;
\else
\echo pg_cron run history table is unavailable.
\endif
\else
\echo pg_cron job table is unavailable.
\endif

ROLLBACK;
