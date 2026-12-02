import type { ClientView } from '@d8d/engine';
import { describe, expect, it } from 'vitest';
import { Prediction } from './prediction';

function view(over: Partial<ClientView> = {}): ClientView {
  return {
    role: 'player',
    playerId: 'p1',
    youEntityId: 'pc:p1',
    frozen: false,
    combat: null,
    map: { id: 'm', name: 'm', width: 10, height: 10, tiles: [], deploy: [], triggers: [] },
    visible: [],
    entities: [{ id: 'pc:p1', kind: 'pc', name: 'K', color: '#ffffff', pos: { x: 1, y: 1 }, speed: 6, vision: 8, ownerId: 'p1' }],
    objects: [],
    requests: [],
    log: [],
    players: [],
    chat: [],
    ...over,
  };
}

const step = (seq: number, x: number, cost = 0, mapId = 'm') => ({ seq, entityId: 'pc:p1', mapId, to: { x, y: 1 }, cost });

describe('Prediction', () => {
  it('shows the latest in-flight position until acked', () => {
    const p = new Prediction();
    p.push(step(1, 2));
    p.push(step(2, 3));
    expect(p.apply(view()).entities[0]?.pos).toEqual({ x: 3, y: 1 });
    p.ack(1);
    expect(p.apply(view({ entities: [{ ...view().entities[0]!, pos: { x: 2, y: 1 } }] })).entities[0]?.pos).toEqual({ x: 3, y: 1 });
    p.ack(2);
    expect(p.size).toBe(0);
  });

  it('returns the server view untouched when nothing is pending', () => {
    const v = view();
    expect(new Prediction().apply(v)).toBe(v);
  });

  it('reject rolls back to the server position', () => {
    const p = new Prediction();
    p.push(step(1, 2));
    p.reject();
    expect(p.apply(view()).entities[0]?.pos).toEqual({ x: 1, y: 1 });
  });

  it('spends predicted movement in battle', () => {
    const p = new Prediction();
    p.push(step(1, 2, 1));
    p.push(step(2, 3, 1));
    const v = view({ combat: { encounterId: 'e', phase: 'battle', side: 'players', round: 1, movementLeft: { 'pc:p1': 6 } } });
    expect(p.apply(v).combat?.movementLeft['pc:p1']).toBe(4);
  });

  it('drops steps predicted on a different map', () => {
    const p = new Prediction();
    p.push(step(1, 2, 0, 'old-map'));
    expect(p.apply(view()).entities[0]?.pos).toEqual({ x: 1, y: 1 });
    expect(p.size).toBe(0);
  });
});
