// Matches a shift to a published job. The hub page is #/roles/:id. external is the same job
// on berkeleyomnium.com. Job ids and names come from that site's role directory.
import { rolePages } from './rolePages';
import { welcomesFirstTimers } from './roleTimeline';

export function firstTimeJob(role) {
  // Don't recommend specialist assignments based on a broader team match.
  if (!match(role?.name) || /driver|lead(er)?|captain|supervisor|coordinator|chief/i.test(role.name)) return false;
  return welcomesFirstTimers(rolePages[jobGuide(role).page]);
}

const DIRECTORY = 'https://berkeleyomnium.com/volunteer/roles';

/** Job names by id. */
export const jobs = {
  'course-setup': 'Course setup',
  'course-marshal': 'Course marshal',
  registration: 'Registration',
  results: 'Results and timing',
  'prize-support': 'Prizes and podiums',
  'volunteer-food': 'Volunteer food',
  'food-vendors': 'Food vendor coordination',
  photographer: 'Photographer',
  videographer: 'Videographer',
  'course-teardown': 'Course teardown',
  'course-cleanup': 'Course cleanup',
  'race-sweep': 'Race sweep',
  'course-prep': 'Course prep days',
  loading: 'Loading the truck',
  flyering: 'Flyers and posters',
  marketing: 'Marketing and club outreach',
  'sponsor-outreach': 'Sponsor outreach',
  'race-planning': 'Race planning and projects',
  'extra-hands': 'Extra hands',
  'truck-unload': 'Unloading the truck',
  'bhrr-parking': 'Parking',
  'feed-zone': 'Feed zone',
  'follow-car': 'Follow car driver',
  'full-race-follow-car': 'Full-race follow car',
  announcer: 'Announcer',
  'kids-race': 'Kids race helper',
  'kids-clinic': 'Kids skills clinic helper',
};

// Checked in order, so specific jobs come before broad ones (a full-race follow car before
// any follow car, setup before registration, no-parking signs before parking).
const rules = [
  [/full[- ]race/i, 'full-race-follow-car'],
  [/follow car|leadout/i, 'follow-car'],
  [/feed zone/i, 'feed-zone'],
  [/setup|staging|mapper/i, 'course-setup'],
  [/registration/i, 'registration'],
  [/result|timing/i, 'results'],
  [/photo/i, 'photographer'],
  [/prize|podium/i, 'prize-support'],
  [/video/i, 'videographer'],
  [/announc/i, 'announcer'],
  [/clinic/i, 'kids-clinic'],
  [/kids/i, 'kids-race'],
  [/marshal/i, 'course-marshal'],
  [/sweep/i, 'race-sweep'],
  [/takedown|teardown/i, 'course-teardown'],
  [/cleanup|trash|waste/i, 'course-cleanup'],
  [/no parking|parking signs|inspection/i, 'course-prep'],
  [/unload|equipment return/i, 'truck-unload'],
  [/loading|truck rental|equipment delivery/i, 'loading'],
  [/flyer/i, 'flyering'],
  [/parking/i, 'bhrr-parking'],
  [/vendor/i, 'food-vendors'],
  [/lunch|breakfast|food/i, 'volunteer-food'],
  [/sponsor/i, 'sponsor-outreach'],
  [/marketing|survey/i, 'marketing'],
  [/beneficiar|liaison|traffic control|chief ref|planning/i, 'race-planning'],
  [/toilet|portable/i, 'extra-hands'],
];

const match = (text) => rules.find(([pattern]) => pattern.test(text ?? ''));

/** The hub job page for a shift, or the external job directory when no published job matches. */
export function jobGuide(role) {
  // The shift name is more specific than its team ("Equipment return" on a takedown team).
  const rule = match(role?.name) ?? match(role?.domain?.name);
  if (!rule) return { url: DIRECTORY, job: null, page: null };
  const id = rule[1];
  return {
    url: `#/roles/${id}`,
    job: jobs[id],
    page: id,
    external: `${DIRECTORY}#${id}`,
  };
}
