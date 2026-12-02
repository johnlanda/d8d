import { describe, expect, it } from 'vitest';
import {
  type Actor,
  type Campaign,
  type Command,
  type Rng,
  type SessionState,
  apply,
  buildView,
  canStepInView,
  createSession,
  decide,
  dehydrate,
  parseAsciiMap,
  rehydrate,
  tileIndex,
} from './index';

const hall = parseAsciiMap({
  id: 'hall',
  name: 'Hall',
  rows: [
    '##########',
    '#SS.#..c.#',
    '#...d....#',
    '#.s.#.l..#',
    '##########',
  ],
  objects: {
    d: { id: 'door', kind: 'door', name: 'Oak door', mode: 'auto' },
    c: { id: 'chest', kind: 'chest', name: 'Old chest', mode: 'check', check: { ability: 'STR', dc: 12 }, loot: [{ name: 'gp', qty: 25 }, { name: 'Healing Potion', qty: 1 }] },
    s: { id: 'sign', kind: 'sign', name: 'Weathered sign', mode: 'auto', text: 'Turn back.' },
    l: { id: 'stairs', kind: 'link', name: 'Stairs', mode: 'ask', link: { mapId: 'cellar', to: { x: 1, y: 1 } } },
  },
});

const cellar = parseAsciiMap({ id: 'cellar', name: 'Cellar', rows: ['######', '#....#', '######'] });

const campaign: Campaign = { id: 'c', name: 'c', startMapId: 'hall', maps: { hall, cellar }, encounters: {} };

const DM: Actor = { role: 'dm' };
const alice: Actor = { role: 'player', playerId: 'alice' };
const bob: Actor = { role: 'player', playerId: 'bob' };
const HIGH: Rng = () => 0.99; // d20 → 20
const LOW: Rng = () => 0; // d20 → 1

function run(s: SessionState, actor: Actor, cmd: Command, rng: Rng = HIGH): SessionState {
  const d = decide(s, actor, cmd, rng);
  if (!d.ok) throw new Error(`rejected: ${d.reason}`);
  return d.events.reduce(apply, s);
}
const reason = (s: SessionState, actor: Actor, cmd: Command) => {
  const d = decide(s, actor, cmd, HIGH);
  return d.ok ? null : d.reason;
};
const moveAlice = (s: SessionState, ...dirs: ('N' | 'S' | 'E' | 'W')[]) =>
  dirs.reduce((acc, dir) => run(acc, alice, { type: 'move', entityId: 'pc:alice', dir }), s);
const interact = (target: { x: number; y: number }, entityId: string | null = 'pc:alice'): Command => ({ type: 'interact', entityId, target });

function party(): SessionState {
  let s = createSession(campaign);
  s = run(s, alice, { type: 'join', playerId: 'alice', name: 'Alice', color: '#4f8fd9' });
  return run(s, bob, { type: 'join', playerId: 'bob', name: 'Bob', color: '#4fbf6a' });
}

/** Alice at (3,2), next to the closed door. */
const atDoor = () => moveAlice(party(), 'S', 'E', 'E');
/** Door open, Alice at (6,2): next to the stairs, one step from the chest. */
const pastDoor = () => moveAlice(run(atDoor(), alice, interact({ x: 4, y: 2 })), 'E', 'E', 'E');

describe('doors', () => {
  it('block movement and sight until opened', () => {
    let s = atDoor();
    expect(reason(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'E' })).toBe('Blocked');
    const beyond = tileIndex(hall, { x: 6, y: 2 });
    expect(buildView(s, alice, new Set()).view.visible).not.toContain(beyond);

    s = run(s, alice, interact({ x: 4, y: 2 }));
    expect(s.objects.door?.open).toBe(true);
    expect(buildView(s, alice, new Set()).view.visible).toContain(beyond);
    s = moveAlice(s, 'E');
    expect(s.entities['pc:alice']?.pos).toEqual({ x: 4, y: 2 });
  });

  it('close again; only adjacent characters can use them', () => {
    let s = run(atDoor(), alice, interact({ x: 4, y: 2 }));
    s = run(s, alice, interact({ x: 4, y: 2 }));
    expect(s.objects.door?.open).toBe(false);
    expect(reason(party(), alice, interact({ x: 4, y: 2 }))).toBe('Too far away');
  });

  it('the DM can work a door without a character; players cannot', () => {
    expect(run(party(), DM, interact({ x: 4, y: 2 }, null)).objects.door?.open).toBe(true);
    expect(reason(party(), alice, interact({ x: 4, y: 2 }, null))).toBe('Pick a character');
  });

  it('client prediction respects closed doors', () => {
    let s = atDoor();
    expect(canStepInView(buildView(s, alice, new Set()).view, 'pc:alice', 'E')).toMatchObject({ kind: 'blocked' });
    s = run(s, alice, interact({ x: 4, y: 2 }));
    expect(canStepInView(buildView(s, alice, new Set()).view, 'pc:alice', 'E').kind).toBe('ok');
  });
});

describe('signs', () => {
  it('show their text privately to the reader and log publicly', () => {
    const s = run(moveAlice(party(), 'S', 'E'), alice, interact({ x: 2, y: 3 }));
    const aliceLog = buildView(s, alice, new Set()).view.log;
    expect(aliceLog).toContainEqual(expect.objectContaining({ style: 'dialog', text: 'Turn back.', title: 'Weathered sign' }));
    const bobLog = buildView(s, bob, new Set()).view.log;
    expect(bobLog.map((n) => n.text)).toEqual(['Alice reads the Weathered sign.']);
  });
});

describe('check mode', () => {
  it('success loots the chest into the inventory', () => {
    let s = moveAlice(pastDoor(), 'E'); // (7,2), chest above
    s = run(s, alice, interact({ x: 7, y: 1 }), HIGH);
    expect(s.objects.chest?.looted).toBe(true);
    expect(s.entities['pc:alice']?.inventory).toEqual([{ name: 'gp', qty: 25 }, { name: 'Healing Potion', qty: 1 }]);
    expect(s.log.some((n) => n.text.includes('d20 20 vs DC 12 STR (success)'))).toBe(true);

    s = run(s, alice, interact({ x: 7, y: 1 }));
    expect(s.log.at(-1)?.text).toBe('The Old chest is empty.');
  });

  it('failure leaves it closed and tells the player', () => {
    const s = run(moveAlice(pastDoor(), 'E'), alice, interact({ x: 7, y: 1 }), LOW);
    expect(s.objects.chest?.looted).toBeFalsy();
    expect(s.log.at(-1)).toMatchObject({ style: 'dialog', text: "It won't budge.", audience: { playerId: 'alice' } });
  });

  it('dice results live in events, so replay is deterministic', () => {
    const before = moveAlice(pastDoor(), 'E');
    const d = decide(before, alice, interact({ x: 7, y: 1 }), () => Math.random());
    if (!d.ok) throw new Error(d.reason);
    const once = d.events.reduce(apply, before);
    const twice = d.events.reduce(apply, before);
    expect(twice).toEqual(once);
  });
});

describe('ask mode + DM inbox', () => {
  it('queues a request only the DM and the asker see', () => {
    const s = run(pastDoor(), alice, interact({ x: 6, y: 3 }));
    expect(s.requests).toEqual([
      { id: 'stairs@pc:alice', playerId: 'alice', entityId: 'pc:alice', objectId: 'stairs', label: 'Alice wants to take the Stairs' },
    ]);
    expect(buildView(s, alice, new Set()).view.requests).toHaveLength(1);
    expect(buildView(s, bob, new Set()).view.requests).toHaveLength(0);
    expect(buildView(s, DM, new Set()).view.requests).toHaveLength(1);
    expect(reason(s, alice, interact({ x: 6, y: 3 }))).toBe('Already waiting for the DM');
  });

  it('deny closes it with the DM note', () => {
    let s = run(pastDoor(), alice, interact({ x: 6, y: 3 }));
    expect(reason(s, alice, { type: 'resolveRequest', requestId: 'stairs@pc:alice', approve: true })).toMatch(/Only the DM/);
    s = run(s, DM, { type: 'resolveRequest', requestId: 'stairs@pc:alice', approve: false, note: 'You hear growling below.' });
    expect(s.requests).toEqual([]);
    expect(s.activeMapId).toBe('hall');
    expect(s.log.some((n) => n.text === 'The DM says no: You hear growling below.')).toBe(true);
  });

  it('approve moves the whole party through the link', () => {
    let s = run(pastDoor(), alice, interact({ x: 6, y: 3 }));
    s = run(s, DM, { type: 'resolveRequest', requestId: 'stairs@pc:alice', approve: true });
    expect(s.activeMapId).toBe('cellar');
    expect(s.entities['pc:alice']?.pos).toEqual({ x: 1, y: 1 }); // the leader arrives first
    expect(s.entities['pc:bob']?.pos).toEqual({ x: 2, y: 1 });
  });
});

describe('views and persistence', () => {
  it('players see explored objects without their secrets; the DM sees details', () => {
    const s = party();
    const aliceObjs = buildView(s, alice, new Set()).view.objects;
    expect(aliceObjs.map((o) => o.id)).toContain('door');
    expect(aliceObjs.map((o) => o.id)).not.toContain('chest'); // behind the wall
    expect(aliceObjs.every((o) => o.detail === undefined)).toBe(true);
    const dmChest = buildView(s, DM, new Set()).view.objects.find((o) => o.id === 'chest');
    expect(dmChest?.detail).toMatchObject({ mode: 'check', check: { dc: 12 } });
  });

  it('older saves without object state still load', () => {
    const saved = dehydrate(atDoor()) as Partial<ReturnType<typeof dehydrate>>;
    delete saved.objects;
    delete saved.log;
    delete saved.requests;
    delete saved.nextNoteId;
    const restored = rehydrate(campaign, saved as ReturnType<typeof dehydrate>);
    expect(restored.objects).toEqual({});
    expect(run(restored, alice, interact({ x: 4, y: 2 })).log[0]?.id).toBe(1);
  });
});
