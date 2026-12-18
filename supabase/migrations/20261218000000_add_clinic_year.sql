-- Leave historical years unknown until the operator verifies each registration.
ALTER TABLE public.kids_clinic_signups ADD COLUMN clinic_year smallint
  CHECK (clinic_year BETWEEN 2026 AND 9999);

COMMENT ON COLUMN public.kids_clinic_signups.clinic_year IS
  'Year of the clinic attended, which may differ from the year of submission.';
