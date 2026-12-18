-- Where race-day volunteers check in, one row per race. Shift cards, the signup page, My Signups,
-- calendar files and volunteer emails read it; volunteer leaders and administrators can edit it.

CREATE TABLE public.race_meeting_points (
  race text PRIMARY KEY CHECK (race IN ('bhrr', 'bsc')),
  place text NOT NULL CHECK (btrim(place) <> ''),
  address text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.race_meeting_points IS 'Race-day check-in place and street address for each race (bhrr road race, bsc criterium).';

INSERT INTO public.race_meeting_points (race, place) VALUES
  ('bhrr', 'Registration, Orinda BART parking lot'),
  ('bsc', 'Registration, Ohlone Park at McGee')
ON CONFLICT (race) DO NOTHING;

ALTER TABLE public.race_meeting_points ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.race_meeting_points FROM anon, authenticated;
GRANT SELECT ON TABLE public.race_meeting_points TO anon, authenticated;
GRANT UPDATE (place, address, updated_at) ON TABLE public.race_meeting_points TO authenticated;

CREATE POLICY "Anyone can read race meeting points"
  ON public.race_meeting_points FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "Leaders and administrators edit race meeting points"
  ON public.race_meeting_points FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'volunteer_leader')))
  WITH CHECK (EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin', 'volunteer_leader')));
