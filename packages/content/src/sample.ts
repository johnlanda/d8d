import { type Campaign, parseAsciiMap } from '@d8d/engine';

// Hand-written maps until the Forge editor exists. See parseAsciiMap for the legend.

const ruinApproach = parseAsciiMap({
  id: 'ruin-approach',
  name: 'The Ruin Approach',
  encounters: { E: 'goblin-ambush' },
  rows: [
    'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
    'T,,,,,,,,,,T,,,,,,,,,,,,,,,,,T',
    'T,,S,S,,,,,,,,,,,,,~~~~,,,,,,T',
    'T,,S,S,,,,,,,,,,,,~~~~~~,,,,,T',
    'T,,,,,,,,,T,,,,,,,,~~~~,,,,,,T',
    'T,,,,,,,,,,,,,,,,,,,,,,,,,,,,T',
    'T,,,,,,,,,,,,###########,,,,,T',
    'T,,,T,,,,,,,,#.........#,,,,,T',
    'T,,,,,,,,,,,,#.........#,,T,,T',
    'T,,,,,,,,,,,,#....E....#,,,,,T',
    'T,,,,,,,,,,,,#.........#,,,,,T',
    'T,,,T,,,,,,,,####.######,,,,,T',
    'T,,,,,,,,,,,,,,,,,,,,,,,,,,,,T',
    'T,,,,,,,,T,,,,,,,,,,,,,,,,,,,T',
    'T,,,,,,,,,,,,,,,,,,,,,,,,T,,,T',
    'T,,,,,,,,,,,,,,,,,,,,,,,,,,,,T',
    'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  ],
});

const ruinBattle = parseAsciiMap({
  id: 'ruin-battle',
  name: 'Ruined Hall',
  rows: [
    '##################',
    '#................#',
    '#..T.........T...#',
    '#........#.......#',
    '#PP......#....MM.#',
    '#PP...........M..#',
    '#PP......#.......#',
    '#........#....T..#',
    '#..T.............#',
    '#................#',
    '#.......~~.......#',
    '##################',
  ],
});

export const sampleCampaign: Campaign = {
  id: 'sample',
  name: 'The Sunken Keep (sample)',
  startMapId: ruinApproach.id,
  maps: {
    [ruinApproach.id]: ruinApproach,
    [ruinBattle.id]: ruinBattle,
  },
  encounters: {
    'goblin-ambush': {
      id: 'goblin-ambush',
      name: 'Goblin Ambush',
      battleMapId: ruinBattle.id,
      monsters: [
        { name: 'Goblin', color: '#7a4a2a', speed: 6 },
        { name: 'Goblin', color: '#7a4a2a', speed: 6 },
        { name: 'Goblin Boss', color: '#5a2a5a', speed: 6 },
      ],
    },
  },
};
