// A photo for each volunteer team, matched by team name. Photos come from berkeleyomnium.com and the event organizers.
// Teams without a photo of their own job get a photo of the race they serve.
export const teamPhotos = {
  feedZone: { src: '/images/volunteers/volunteers-01', focus: '58% 22%',
    alt: 'A smiling volunteer handing up water bottles at a feed zone' },
  bhrrRegistration: { src: '/images/teams/bhrr-registration', focus: '50% 67%', avif: false,
    alt: 'Riders queue at registration tents at the Berkeley Hills Road Race' },
  registration: { src: '/images/volunteers/volunteers-03', focus: '50% 30%',
    alt: 'Volunteers and racers filling out forms at a sign-in table under a canopy' },
  results: { src: '/images/teams/results', focus: '50% 60%',
    alt: 'Volunteers at a timing and results table under a canopy' },
  podium: { src: '/images/teams/podium', focus: '45% 35%',
    alt: 'Two collegiate riders on a wooden podium in front of the Expert Tree Service truck and Berkeley Hills banner' },
  followCar: { src: '/images/teams/bhrr-follow-car', focus: '50% 68%', avif: false,
    alt: 'Riders line up beside a follow car before the Berkeley Hills Road Race' },
  sag: { src: '/images/teams/follow-car', focus: '35% 50%',
    alt: 'A rider in a navy kit with lime sleeves crossing the line with both arms raised, a yellow support car behind them' },
  promoter: { src: '/images/teams/promoter', focus: '50% 35%',
    alt: 'A race official with a megaphone briefing riders beside a truck' },
  juniors: { src: '/images/teams/juniors', focus: '55% 30%',
    alt: 'High school riders racing together on a hillside road' },
  roadMarshal: { src: '/images/teams/bhrr-course-marshal', focus: '60% 60%', avif: false,
    alt: 'A course marshal in a yellow vest guides riders through a turn past orange cones, with a Highway Patrol car alongside' },
  criterium: { src: '/images/teams/criterium-corner', focus: '50% 50%',
    alt: 'A rider in white and another in pink riding a corner past spectators behind orange fencing' },
  roadRace: { src: '/images/teams/road-race-pack', focus: '50% 50%',
    alt: 'Riders on a hillside road lined with orange cones at the Berkeley Hills Road Race' },
};

// First match wins, so specific jobs come before the race-wide fallbacks.
const rules = [
  [/feed/i, 'feedZone'],
  [/registration/i, 'registration'],
  [/result/i, 'results'],
  [/prize|podium/i, 'podium'],
  [/sag/i, 'sag'],
  [/promoter|committee/i, 'promoter'],
  [/beneficiar/i, 'juniors'],
];

/** The photo for a team: its own job when one exists, otherwise its race. */
export function teamPhoto(teamName = '', shiftName = '') {
  const name = String(teamName);
  const photoName = `${name} ${shiftName ?? ''}`;
  if (/\bBHRR\b/i.test(photoName) && /registration/i.test(photoName)) return teamPhotos.bhrrRegistration;
  if (/\bfollow[ -]+car\b/i.test(photoName)) return teamPhotos.followCar;
  const isCriterium = /^BSC\b/i.test(name);
  const rule = rules.find(([pattern]) => pattern.test(name));
  if (rule) return teamPhotos[rule[1]];
  if (/marshal/i.test(name)) return isCriterium ? teamPhotos.criterium : teamPhotos.roadMarshal;
  return isCriterium ? teamPhotos.criterium : teamPhotos.roadRace;
}
