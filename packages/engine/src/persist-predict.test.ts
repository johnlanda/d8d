import { describe, expect, it } from 'vitest';
import { type Campaign, apply, buildView, canStepInView, createSession, decide, dehydrate, parseAsciiMap, rehydrate } from './index';
import { DM, alice, bob, campaign, run, walkAliceToTrigger, withParty } from './testing';

describe('persistence', () => {
  it('dehydrate → JSON → rehydrate round-trips', () => {
    const s = walkAliceToTrigger(withParty());
    const restored = rehydrate(campaign, JSON.parse(JSON.stringify(dehydrate(s))));
    expect(restored).toEqual(s);
  });

  it('replaying the event log reproduces the state', () => {
    let s = withParty();
    const log = [];
    for (const dir of ['S', 'S', 'E'] as const) {
      const d = decide(s, alice, { type: 'move', entityId: 'pc:alice', dir });
      if (!d.ok) throw new Error(d.reason);
      log.push(...d.events);
      s = d.events.reduce(apply, s);
    }
    const replayed = log.reduce(apply, withParty());
    expect(replayed).toEqual(s);
  });

  it('moves tokens off tiles that became walls after a map edit', () => {
    const s = run(withParty(), alice, { type: 'move', entityId: 'pc:alice', dir: 'S' }); // alice at (1,2)
    const explore = campaign.maps.explore!;
    const edited: Campaign = {
      ...campaign,
      maps: {
        ...campaign.maps,
        explore: { ...explore, tiles: explore.tiles.map((t, i) => (i === 2 * explore.width + 1 ? 'wall' : t)) },
      },
    };
    const restored = rehydrate(edited, dehydrate(s));
    expect(restored.entities['pc:alice']?.pos).not.toEqual({ x: 1, y: 2 });
    expect(restored.entities['pc:bob']?.pos).toEqual({ x: 3, y: 1 });
  });

  it('returns to the start map if the active map was deleted', () => {
    const s = walkAliceToTrigger(withParty()); // in battle
    const { battle: _removed, ...maps } = campaign.maps;
    const restored = rehydrate({ ...campaign, maps, encounters: {} }, dehydrate(s));
    expect(restored.activeMapId).toBe('explore');
    expect(restored.combat).toBeNull();
    expect(Object.values(restored.entities).every((e) => e.kind === 'pc')).toBe(true);
  });
});

describe('canStepInView', () => {
  const viewFor = (s: ReturnType<typeof withParty>, actor: typeof alice) => buildView(s, actor, new Set()).view;

  it('ok on a known open tile, blocked on walls and tokens', () => {
    const s = withParty();
    const v = viewFor(s, alice);
    expect(canStepInView(v, 'pc:alice', 'S').kind).toBe('ok');
    expect(canStepInView(v, 'pc:alice', 'W')).toMatchObject({ kind: 'blocked', quiet: true });
    const moved = viewFor(run(s, alice, { type: 'move', entityId: 'pc:alice', dir: 'E' }), alice);
    expect(canStepInView(moved, 'pc:alice', 'E')).toMatchObject({ kind: 'blocked', reason: 'Occupied' });
  });

  it('unknown when the target tile is unexplored', () => {
    const v = viewFor(withParty(), alice);
    const hidden = { ...v, map: { ...v.map, tiles: v.map.tiles.map(() => null) } };
    expect(canStepInView(hidden, 'pc:alice', 'S').kind).toBe('unknown');
  });

  it('mirrors permission, freeze and combat rules', () => {
    let s = withParty();
    expect(canStepInView(viewFor(s, alice), 'pc:bob', 'S')).toMatchObject({ kind: 'blocked', quiet: false });
    s = run(s, DM, { type: 'setFrozen', frozen: true });
    expect(canStepInView(viewFor(s, alice), 'pc:alice', 'S')).toMatchObject({ reason: 'The DM has frozen movement' });
    s = run(s, DM, { type: 'setFrozen', frozen: false });

    s = walkAliceToTrigger(s);
    expect(canStepInView(viewFor(s, bob), 'pc:bob', 'E')).toMatchObject({ reason: 'Stay inside the deployment zone' });
    s = run(s, DM, { type: 'beginBattle' });
    expect(canStepInView(viewFor(s, bob), 'pc:bob', 'E').kind).toBe('ok');
    expect(canStepInView(viewFor(s, DM), 'ambush:0', 'S')).toMatchObject({ reason: "It's the players phase" });
  });

  it('agrees with decide across a whole map', () => {
    // Property-style check: wherever the view is fully known, prediction must match the server.
    const map = parseAsciiMap({ id: 'm', name: 'm', rows: ['#####', '#S.T#', '#.~.#', '#####'] });
    const c: Campaign = { id: 'c', name: 'c', startMapId: 'm', maps: { m: map }, encounters: {} };
    let s = run(
      createSession(c),
      alice,
      { type: 'join', playerId: 'alice', name: 'A', color: '#ffffff' },
    );
    for (const pos of [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 2 }, { x: 3, y: 2 }]) {
      s = { ...s, entities: { 'pc:alice': { ...s.entities['pc:alice']!, pos } } };
      const v = buildView(s, DM, new Set()).view;
      for (const dir of ['N', 'S', 'E', 'W'] as const) {
        const predicted = canStepInView(v, 'pc:alice', dir).kind === 'ok';
        const actual = decide(s, DM, { type: 'move', entityId: 'pc:alice', dir }).ok;
        expect(predicted, `${pos.x},${pos.y} ${dir}`).toBe(actual);
      }
    }
  });
});
