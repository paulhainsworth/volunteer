-- Add two clubs to the volunteer team or club list. Berkeley Bicycle Club and Cal Cycling
-- keep places 1 and 2; every other entry is renumbered alphabetically from 3.
INSERT INTO public.team_club_affiliations (name) VALUES
  ('Grizzly Peak Cyclists'),
  ('San Jose Bicycle Club')
ON CONFLICT (name) DO NOTHING;

WITH ordered AS (
  SELECT id, 2 + row_number() OVER (ORDER BY name) AS position
  FROM public.team_club_affiliations
  WHERE name NOT IN ('Berkeley Bicycle Club', 'Cal Cycling')
)
UPDATE public.team_club_affiliations affiliation
SET sort_order = ordered.position
FROM ordered
WHERE affiliation.id = ordered.id;
