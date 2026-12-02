import { type Campaign, parseAsciiMap } from '@d8d/engine';

// Hand-written maps until the Forge editor exists. See parseAsciiMap for the legend.

const ruinApproach = parseAsciiMap({
  id: 'ruin-approach',
  name: 'The Ruin Approach',
  encounters: { E: 'goblin-ambush' },
  objects: {
    s: {
      id: 'approach-sign',
      kind: 'sign',
      name: 'Weathered sign',
      mode: 'auto',
      on: 'grass',
      text: 'KEEP OUT. Goblins nest in the old keep. — the Reeve of Millbrook',
    },
    c: {
      id: 'mossy-chest',
      kind: 'chest',
      name: 'Mossy chest',
      mode: 'check',
      check: { ability: 'STR', dc: 12 },
      on: 'grass',
      loot: [
        { name: 'gp', qty: 25 },
        { name: 'Healing Potion', qty: 1 },
      ],
    },
    d: { id: 'ruin-door', kind: 'door', name: 'Ruin door', mode: 'auto' },
    v: {
      id: 'cellar-stairs-down',
      kind: 'link',
      name: 'Cellar stairs',
      mode: 'ask',
      link: { mapId: 'ruin-cellar', to: { x: 2, y: 1 } },
    },
  },
  rows: [
    'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
    'T,,,,,,,,,,T,,,,,,,,,,,,,,,,,T',
    'T,,S,S,,,,,,,,,,,,,~~~~,,,,,,T',
    'T,,S,S,s,,,,,,,,,,~~~~~~,,,,,T',
    'T,,,,,,,,,T,,,,,,,,~~~~,,,,,,T',
    'T,,,,,,,,,,,,,,,,,,,,,,,,,,,,T',
    'T,,,,,,,,,,,,###########,,,,,T',
    'T,,,T,,,,,,,,#........v#,,,,,T',
    'T,,,,,,,,,,,,#.........#,,T,,T',
    'T,,,,,,,,,,,,#....E....#,,,,,T',
    'T,,,,,,,,,,,,#.........#,,,,,T',
    'T,,,T,,,,,,,,####d######,,,,,T',
    'T,,,,,,,,,,,,,,,,,,,,,,,,,,,,T',
    'T,,,,,,,,T,,,,,,,,,,,,,,,,c,,T',
    'T,,,,,,,,,,,,,,,,,,,,,,,,T,,,T',
    'T,,,,,,,,,,,,,,,,,,,,,,,,,,,,T',
    'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  ],
});

const ruinCellar = parseAsciiMap({
  id: 'ruin-cellar',
  name: 'The Keep Cellar',
  objects: {
    '^': {
      id: 'cellar-stairs-up',
      kind: 'link',
      name: 'Stairs up',
      mode: 'auto',
      link: { mapId: 'ruin-approach', to: { x: 22, y: 8 } },
    },
    r: {
      id: 'rune-tablet',
      kind: 'sign',
      name: 'Rune tablet',
      mode: 'check',
      check: { ability: 'INT', dc: 13 },
      text: '"The ring opens what iron keeps." Below it, a crude goblin drawing of a ring.',
    },
    i: { id: 'iron-door', kind: 'door', name: 'Iron door', mode: 'ask' },
    k: {
      id: 'goblin-hoard',
      kind: 'chest',
      name: 'Goblin hoard',
      mode: 'auto',
      loot: [
        { name: 'Silver ring', qty: 1 },
        { name: 'gp', qty: 40 },
      ],
    },
  },
  rows: [
    '####################',
    '#^.....#...........#',
    '#......#...........#',
    '#..r...i.......k...#',
    '#......#...........#',
    '#......#...........#',
    '####################',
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
    [ruinCellar.id]: ruinCellar,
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
