-- Admin-only notes on a shift. volunteer_roles is public (anyone can read a shift's description),
-- so details only administrators should see, such as an outside contact's name, live here.

CREATE TABLE public.volunteer_role_admin_notes (
  role_id uuid PRIMARY KEY REFERENCES public.volunteer_roles(id) ON DELETE CASCADE,
  note text NOT NULL CHECK (btrim(note) <> ''),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.volunteer_role_admin_notes IS 'Notes on a shift that only administrators can read or change.';

ALTER TABLE public.volunteer_role_admin_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.volunteer_role_admin_notes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.volunteer_role_admin_notes TO authenticated;

CREATE POLICY "Administrators manage shift admin notes"
  ON public.volunteer_role_admin_notes
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'));
