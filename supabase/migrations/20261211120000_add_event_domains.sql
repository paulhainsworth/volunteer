-- Events for other clubs, step 5: each event can have its own domain. The manage-event-domain
-- edge function (service role) is the only writer of the domain columns, because connecting a
-- domain also changes the Vercel project and the Auth redirect list.

ALTER TABLE public.events
  ADD COLUMN domain text,
  ADD COLUMN domain_status text NOT NULL DEFAULT 'none',
  ADD COLUMN domain_dns jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN domain_checked_at timestamptz;

ALTER TABLE public.events
  ADD CONSTRAINT events_domain_key UNIQUE (domain),
  ADD CONSTRAINT events_domain_status_check CHECK (domain_status IN ('none', 'pending', 'connected')),
  ADD CONSTRAINT events_domain_matches_status CHECK ((domain IS NULL) = (domain_status = 'none')),
  ADD CONSTRAINT events_domain_format CHECK (
    domain IS NULL OR (
      domain = lower(domain)
      AND length(domain) <= 253
      AND domain ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
    )
  );

-- Signed-in users write only the columns the site edits directly; the domain columns are left
-- to the edge function. Row access is still decided by the existing policies.
REVOKE INSERT, UPDATE ON public.events FROM authenticated;
GRANT INSERT (id, slug, name, status) ON public.events TO authenticated;
GRANT UPDATE (slug, name, status, updated_at) ON public.events TO authenticated;
