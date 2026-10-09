import { sampleCampaign } from '@d8d/content';
import type { ServerMsg } from '@d8d/engine';
import { describe, expect, it } from 'vitest';
import { type Peer, Room } from './room';

class StubPeer implements Peer {
  messages: ServerMsg[] = [];
  send(data: string) {
    this.messages.push(JSON.parse(data) as ServerMsg);
  }
  lastView() {
    const v = [...this.messages].reverse().find((m) => m.t === 'view');
    if (!v || v.t !== 'view') throw new Error('no view yet');
    return v.view;
  }
}

describe('Room', () => {
  it('broadcasts filtered views to each peer', () => {
    const room = new Room('TEST', sampleCampaign);
    const dm = new StubPeer();
    room.attach(dm, { role: 'dm' });

    const p1 = new StubPeer();
    const actor = { role: 'player' as const, playerId: 'p1' };
    expect(room.dispatch(actor, { type: 'join', playerId: 'p1', name: 'Kira', color: '#4f8fd9' }).ok).toBe(true);
    room.attach(p1, actor);

    expect(dm.lastView().entities.map((e) => e.name)).toContain('Kira');
    expect(dm.lastView().visible).toBeNull();
    expect(p1.lastView().youEntityId).toBe('pc:p1');
    expect(p1.lastView().visible?.length).toBeGreaterThan(0);

    room.dispatch(actor, { type: 'move', entityId: 'pc:p1', dir: 'E' });
    expect(p1.lastView().entities.find((e) => e.id === 'pc:p1')?.pos).toEqual({ x: 4, y: 2 });
  });

  it('tokens resume the right actor', () => {
    const room = new Room('TEST', sampleCampaign);
    expect(room.actorForToken(room.dmToken)).toEqual({ role: 'dm' });
    const t = room.issueToken({ role: 'player', playerId: 'p1' });
    expect(room.actorForToken(t)).toEqual({ role: 'player', playerId: 'p1' });
    expect(room.actorForToken('nope')).toBeUndefined();
  });
});
