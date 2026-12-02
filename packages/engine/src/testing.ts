// Shared fixtures for engine tests. Not exported from the package index.
import { apply } from './apply';
import { parseAsciiMap } from './ascii';
import type { Actor, Command } from './commands';
import { decide } from './decide';
import type { Campaign } from './map';
import { type SessionState, createSession } from './state';

export const explore = parseAsciiMap({
  id: 'explore',
  name: 'Explore',
  rows: [
    '##########',
    '#S.S.....#',
    '#....#...#',
    '#....#.E.#',
    '#....#...#',
    '##########',
  ],
  encounters: { E: 'ambush' },
});

export const battle = parseAsciiMap({
  id: 'battle',
  name: 'Battle',
  rows: [
    '########',
    '#PP..MM#',
    '#PP....#',
    '########',
  ],
});

export const campaign: Campaign = {
  id: 'test',
  name: 'Test',
  startMapId: 'explore',
  maps: { explore, battle },
  encounters: {
    ambush: {
      id: 'ambush',
      name: 'Ambush',
      battleMapId: 'battle',
      monsters: [
        { name: 'Goblin', color: '#7a4a2a', speed: 6 },
        { name: 'Goblin', color: '#7a4a2a', speed: 6 },
      ],
    },
  },
};

export const DM: Actor = { role: 'dm' };
export const alice: Actor = { role: 'player', playerId: 'alice' };
export const bob: Actor = { role: 'player', playerId: 'bob' };

/** Run a command and fail the test on rejection. */
export function run(state: SessionState, actor: Actor, cmd: Command): SessionState {
  const d = decide(state, actor, cmd);
  if (!d.ok) throw new Error(`rejected: ${d.reason}`);
  return d.events.reduce(apply, state);
}

export function reason(state: SessionState, actor: Actor, cmd: Command): string | null {
  const d = decide(state, actor, cmd);
  return d.ok ? null : d.reason;
}

export function withParty(): SessionState {
  let s = createSession(campaign);
  s = run(s, alice, { type: 'join', playerId: 'alice', name: 'Alice', color: '#4f8fd9' });
  s = run(s, bob, { type: 'join', playerId: 'bob', name: 'Bob', color: '#4fbf6a' });
  return s;
}

/** From the spawn at (1,1), walk Alice onto the trigger at (7,3). */
export function walkAliceToTrigger(s: SessionState): SessionState {
  s = run(s, DM, { type: 'move', entityId: 'pc:bob', dir: 'S' }); // get Bob out of the way
  for (let i = 0; i < 6; i++) s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'E' });
  s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' });
  return run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' });
}
