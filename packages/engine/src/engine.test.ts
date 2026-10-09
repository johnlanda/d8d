import { describe, expect, it } from 'vitest';
import {
  type Actor,
  type Campaign,
  type Command,
  type SessionState,
  apply,
  buildView,
  computeFov,
  createSession,
  decide,
  floodReachable,
  parseAsciiMap,
  tileIndex,
} from './index';

const explore = parseAsciiMap({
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

const battle = parseAsciiMap({
  id: 'battle',
  name: 'Battle',
  rows: [
    '########',
    '#PP..MM#',
    '#PP....#',
    '########',
  ],
});

const campaign: Campaign = {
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

const DM: Actor = { role: 'dm' };
const alice: Actor = { role: 'player', playerId: 'alice' };
const bob: Actor = { role: 'player', playerId: 'bob' };

/** Run a command and fail the test on rejection. */
function run(state: SessionState, actor: Actor, cmd: Command): SessionState {
  const d = decide(state, actor, cmd);
  if (!d.ok) throw new Error(`rejected: ${d.reason}`);
  return d.events.reduce(apply, state);
}

function reason(state: SessionState, actor: Actor, cmd: Command): string | null {
  const d = decide(state, actor, cmd);
  return d.ok ? null : d.reason;
}

function withParty(): SessionState {
  let s = createSession(campaign);
  s = run(s, alice, { type: 'join', playerId: 'alice', name: 'Alice', color: '#4f8fd9' });
  s = run(s, bob, { type: 'join', playerId: 'bob', name: 'Bob', color: '#4fbf6a' });
  return s;
}

describe('ascii maps', () => {
  it('parses tiles and markers', () => {
    expect(explore.width).toBe(10);
    expect(explore.spawns).toEqual([{ x: 1, y: 1 }, { x: 3, y: 1 }]);
    expect(explore.triggers).toEqual([{ pos: { x: 7, y: 3 }, encounterId: 'ambush' }]);
    expect(battle.deploy).toHaveLength(4);
  });

  it('rejects ragged rows', () => {
    expect(() => parseAsciiMap({ id: 'x', name: 'x', rows: ['##', '#'] })).toThrow(/row 1/);
  });
});

describe('joining', () => {
  it('places PCs on spawn tiles', () => {
    const s = withParty();
    expect(s.entities['pc:alice']?.pos).toEqual({ x: 1, y: 1 });
    expect(s.entities['pc:bob']?.pos).toEqual({ x: 3, y: 1 });
  });

  it('cannot join as someone else', () => {
    const s = createSession(campaign);
    expect(reason(s, bob, { type: 'join', playerId: 'alice', name: 'x', color: '#000000' })).toBe('Not allowed');
  });
});

describe('exploration movement', () => {
  it('steps one tile and is blocked by walls and other tokens', () => {
    let s = withParty();
    s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' });
    expect(s.entities['pc:alice']?.pos).toEqual({ x: 1, y: 2 });
    expect(reason(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'W' })).toBe('Blocked');
    s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'N' });
    s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'E' });
    expect(reason(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'E' })).toBe('Occupied');
  });

  it("players can only move their own character; the DM can move anyone", () => {
    const s = withParty();
    expect(reason(s, alice, { type: 'move', entityId: 'pc:bob', dir: 'S' })).toMatch(/not your/);
    expect(reason(s, DM, { type: 'move', entityId: 'pc:bob', dir: 'S' })).toBeNull();
  });

  it('freeze stops players but not the DM', () => {
    let s = withParty();
    expect(reason(s, alice, { type: 'setFrozen', frozen: true })).toMatch(/Only the DM/);
    s = run(s, DM, { type: 'setFrozen', frozen: true });
    expect(reason(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' })).toMatch(/frozen/);
    expect(reason(s, DM, { type: 'move', entityId: 'pc:alice', dir: 'S' })).toBeNull();
  });
});

function walkAliceToTrigger(s: SessionState): SessionState {
  // From (1,1): east along row 1 to (7,1), then south to the trigger at (7,3).
  s = run(s, DM, { type: 'move', entityId: 'pc:bob', dir: 'S' }); // get Bob out of the way
  for (let i = 0; i < 6; i++) s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'E' });
  s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' });
  return run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' });
}

describe('encounters', () => {
  it('stepping on a trigger loads the battle map in deployment', () => {
    const s = walkAliceToTrigger(withParty());
    expect(s.activeMapId).toBe('battle');
    expect(s.combat?.phase).toBe('deploy');
    expect(s.entities['pc:alice']?.pos).toEqual({ x: 1, y: 1 });
    expect(s.entities['pc:bob']?.pos).toEqual({ x: 2, y: 1 });
    expect(s.entities['ambush:0']?.pos).toEqual({ x: 5, y: 1 });
    expect(s.entities['ambush:1']?.pos).toEqual({ x: 6, y: 1 });
  });

  it('deployment keeps PCs in the zone', () => {
    let s = walkAliceToTrigger(withParty());
    s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' });
    expect(reason(s, bob, { type: 'move', entityId: 'pc:bob', dir: 'E' })).toMatch(/deployment zone/);
  });

  it('side initiative: players phase, then enemies, with movement budgets', () => {
    let s = walkAliceToTrigger(withParty());
    s = run(s, DM, { type: 'beginBattle' });
    expect(reason(s, DM, { type: 'move', entityId: 'ambush:0', dir: 'S' })).toMatch(/players phase/);

    for (let i = 0; i < 2; i++) s = run(s, bob, { type: 'move', entityId: 'pc:bob', dir: 'E' });
    expect(s.combat?.movementLeft['pc:bob']).toBe(4);

    s = run(s, DM, { type: 'endPhase' });
    expect(s.combat?.side).toBe('enemies');
    expect(reason(s, bob, { type: 'move', entityId: 'pc:bob', dir: 'S' })).toMatch(/enemies phase/);
    s = run(s, DM, { type: 'move', entityId: 'ambush:0', dir: 'S' });

    s = run(s, DM, { type: 'endPhase' });
    expect(s.combat?.side).toBe('players');
    expect(s.combat?.round).toBe(2);
    expect(s.combat?.movementLeft['pc:bob']).toBe(6);
  });

  it('movement runs out', () => {
    let s = walkAliceToTrigger(withParty());
    s = run(s, DM, { type: 'beginBattle' });
    s = { ...s, combat: s.combat && { ...s.combat, movementLeft: { ...s.combat.movementLeft, 'pc:alice': 0 } } };
    expect(reason(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' })).toMatch(/No movement/);
  });

  it('ending the encounter returns the party and does not re-trigger', () => {
    let s = walkAliceToTrigger(withParty());
    s = run(s, DM, { type: 'endEncounter' });
    expect(s.activeMapId).toBe('explore');
    expect(s.combat).toBeNull();
    expect(s.entities['pc:alice']?.pos).toEqual({ x: 7, y: 3 });
    expect(s.entities['ambush:0']).toBeUndefined();
    s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'N' });
    s = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' });
    expect(s.activeMapId).toBe('explore');
  });
});

describe('vision', () => {
  it('walls block line of sight', () => {
    const fov = computeFov(explore, { x: 2, y: 3 }, 8);
    expect(fov.has(tileIndex(explore, { x: 5, y: 3 }))).toBe(true); // the wall itself
    expect(fov.has(tileIndex(explore, { x: 7, y: 3 }))).toBe(false); // behind it
    expect(fov.has(tileIndex(explore, { x: 1, y: 1 }))).toBe(true);
  });

  it("players don't receive monsters or tiles they can't see; the DM sees everything", () => {
    let s = walkAliceToTrigger(withParty());
    s = run(s, DM, { type: 'endEncounter' });
    // Put a fake hidden monster behind the wall from Bob's point of view.
    s = { ...s, entities: { ...s.entities, lurker: { id: 'lurker', kind: 'monster', name: 'Lurker', color: '#000000', pos: { x: 8, y: 4 }, speed: 6, vision: 8 } } };
    s = run(s, DM, { type: 'move', entityId: 'pc:bob', dir: 'S' });
    const bobView = buildView(s, bob, new Set()).view;
    expect(bobView.entities.map((e) => e.id)).not.toContain('lurker');
    expect(bobView.entities.map((e) => e.id)).toContain('pc:alice'); // party always visible
    expect(bobView.map.tiles.some((t) => t === null)).toBe(true);
    expect(bobView.map.triggers).toEqual([]);

    const dmView = buildView(s, DM, new Set()).view;
    expect(dmView.entities.map((e) => e.id)).toContain('lurker');
    expect(dmView.visible).toBeNull();
  });

  it('remembers explored tiles', () => {
    const s = withParty();
    const first = buildView(s, alice, new Set());
    const moved = run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'S' });
    const second = buildView(moved, alice, first.explored);
    for (const i of first.explored) expect(second.explored.has(i)).toBe(true);
  });
});

describe('floodReachable', () => {
  it('respects budget and passability', () => {
    const tiles = floodReachable({ x: 0, y: 0 }, 2, (p) => p.x >= 0 && p.y >= 0 && p.x < 5 && p.y < 5);
    expect(tiles).toHaveLength(5); // (1,0) (0,1) (2,0) (1,1) (0,2)
  });
});
