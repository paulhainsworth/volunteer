// A photo for each volunteer team, matched by team name. Photos and alt text come from berkeleyomnium.com.
// Teams without a photo of their own job get a photo of the race they serve.
const photos = {
  feedZone: { src: '/images/volunteers/volunteers-01', focus: '58% 22%',
    alt: 'A smiling volunteer handing up water bottles at a feed zone' },
  registration: { src: '/images/volunteers/volunteers-03', focus: '50% 30%',
    alt: 'Volunteers and racers filling out forms at a sign-in table under a canopy' },
  results: { src: '/images/teams/results', focus: '50% 60%',
    alt: 'Volunteers at a timing and results table under a canopy' },
  podium: { src: '/images/teams/podium', focus: '45% 35%',
    alt: 'Two collegiate riders on a wooden podium in front of the Expert Tree Service truck and Berkeley Hills banner' },
  followCar: { src: '/images/teams/follow-car', focus: '35% 50%',
    alt: 'A rider in a navy kit with lime sleeves crossing the line with both arms raised, a yellow support car behind them' },
  promoter: { src: '/images/teams/promoter', focus: '50% 35%',
    alt: 'A race official with a megaphone briefing riders beside a truck' },
  juniors: { src: '/images/teams/juniors', focus: '55% 30%',
    alt: 'High school riders racing together on a hillside road' },
  roadMarshal: { src: '/images/volunteers/road-race-01', focus: '0% 50%',
    alt: 'A group of riders approaching the finish line on a hillside road, with a race motorcycle and an official at the roadside' },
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
  [/follow car|sag/i, 'followCar'],
  [/promoter/i, 'promoter'],
  [/beneficiar/i, 'juniors'],
];

/** The photo for a team: its own job when one exists, otherwise its race. */
export function teamPhoto(teamName = '') {
  const name = String(teamName);
  const isCriterium = /^BSC\b/i.test(name);
  const rule = rules.find(([pattern]) => pattern.test(name));
  if (rule) return photos[rule[1]];
  if (/marshal/i.test(name)) return isCriterium ? photos.criterium : photos.roadMarshal;
  return isCriterium ? photos.criterium : photos.roadRace;
}
