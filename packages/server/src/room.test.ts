import { mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sampleCampaign } from '@d8d/content';
import type { ServerMsg } from '@d8d/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RoomRegistry } from './registry';
import { type Peer, Room } from './room';
import { FileStore } from './store';

class StubPeer implements Peer {
  messages: ServerMsg[] = [];
  send(data: string) {
    this.messages.push(JSON.parse(data) as ServerMsg);
  }
  last<T extends ServerMsg['t']>(t: T): Extract<ServerMsg, { t: T }> {
    const m = [...this.messages].reverse().find((x) => x.t === t);
    if (!m) throw new Error(`no ${t} message`);
    return m as Extract<ServerMsg, { t: T }>;
  }
}

const kira = { role: 'player' as const, playerId: 'p1' };
const joinKira = { type: 'join' as const, playerId: 'p1', name: 'Kira', color: '#4f8fd9' };

describe('Room', () => {
  it('broadcasts filtered views with presence and acks', () => {
    const room = Room.create('TEST', sampleCampaign);
    const dm = new StubPeer();
    room.attach(dm, { role: 'dm' });
    expect(room.dispatch(kira, joinKira).ok).toBe(true);
    const p1 = new StubPeer();
    room.attach(p1, kira);

    expect(dm.last('view').online.sort()).toEqual(['dm', 'p1']);
    expect(dm.last('view').view.visible).toBeNull();
    expect(p1.last('view').view.youEntityId).toBe('pc:p1');

    room.handle(p1, { type: 'move', entityId: 'pc:p1', dir: 'E' }, 7);
    expect(p1.last('view').ack).toBe(7);
    expect(p1.last('view').view.entities.find((e) => e.id === 'pc:p1')?.pos).toEqual({ x: 4, y: 2 });

    room.handle(p1, { type: 'move', entityId: 'pc:p1', dir: 'N' }, 8);
    room.handle(p1, { type: 'move', entityId: 'pc:p1', dir: 'N' }, 9); // into the tree line
    room.handle(p1, { type: 'move', entityId: 'pc:p1', dir: 'N' }, 10);
    expect(p1.last('rejected')).toMatchObject({ seq: 10, quiet: true });

    room.detach(p1);
    expect(dm.last('view').online).toEqual(['dm']);
  });

  it('a whisper between two players reaches only those two', () => {
    const room = Room.create('TEST', sampleCampaign);
    const bob = { role: 'player' as const, playerId: 'p2' };
    const carol = { role: 'player' as const, playerId: 'p3' };
    room.dispatch(kira, joinKira);
    room.dispatch(bob, { type: 'join', playerId: 'p2', name: 'Bob', color: '#4fbf6a' });
    room.dispatch(carol, { type: 'join', playerId: 'p3', name: 'Carol', color: '#d9a84f' });
    const dm = new StubPeer();
    const pk = new StubPeer();
    const pb = new StubPeer();
    const pc = new StubPeer();
    room.attach(dm, { role: 'dm' });
    room.attach(pk, kira);
    room.attach(pb, bob);
    room.attach(pc, carol);

    expect(room.handle(pk, { type: 'chat', to: { playerId: 'p2' }, text: 'secret' }, 1).ok).toBe(true);
    const texts = (p: StubPeer) => p.last('view').view.chat.map((l) => l.text);
    expect(texts(pk)).toEqual(['secret']);
    expect(texts(pb)).toEqual(['secret']);
    expect(texts(dm)).toEqual([]);
    expect(texts(pc)).toEqual([]);
    // Nothing on the wire to anyone else contains it.
    for (const p of [dm, pc]) expect(JSON.stringify(p.messages)).not.toContain('secret');

    room.handle(pk, { type: 'chat', to: 'all', text: 'hi all' }, 2);
    for (const p of [dm, pk, pb, pc]) expect(texts(p).at(-1)).toBe('hi all');
  });

  it('tokens resume the right actor', () => {
    const room = Room.create('TEST', sampleCampaign);
    expect(room.actorForToken(room.dmToken)).toEqual({ role: 'dm' });
    const t = room.issueToken(kira);
    expect(room.actorForToken(t)).toEqual(kira);
    expect(room.actorForToken('nope')).toBeUndefined();
    for (const inherited of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(room.actorForToken(inherited)).toBeUndefined();
    }
  });
});

describe('persistence', () => {
  let dir: string;
  let store: FileStore;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'd8d-test-'));
    store = new FileStore(dir);
    store.saveCampaign(sampleCampaign);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('a restored room matches the original: state, tokens, fog memory', () => {
    const reg = new RoomRegistry(store);
    const room = reg.create(sampleCampaign.id);
    room.dispatch(kira, joinKira);
    const token = room.issueToken(kira);
    const peer = new StubPeer();
    room.attach(peer, kira);
    for (const dir of ['E', 'E', 'S'] as const) room.handle(peer, { type: 'move', entityId: 'pc:p1', dir }, 1);
    const exploredBefore = peer.last('view').view.map.tiles.filter((t) => t !== null).length;

    // Only the join made it into a snapshot; the moves exist only in the event log.
    const restored = Room.restore(store.loadSession(room.code)!, store.loadCampaign(sampleCampaign.id), store);
    expect(restored.state).toEqual(room.state);
    expect(restored.actorForToken(token)).toEqual(kira);
    expect(restored.actorForToken(room.dmToken)).toEqual({ role: 'dm' });

    room.snapshot(); // fog memory is captured by snapshots
    const again = Room.restore(store.loadSession(room.code)!, store.loadCampaign(sampleCampaign.id), store);
    const p2 = new StubPeer();
    again.attach(p2, kira);
    expect(p2.last('view').view.map.tiles.filter((t) => t !== null).length).toBeGreaterThanOrEqual(exploredBefore);
  });

  it('chat survives a restart via the event log and via a snapshot', () => {
    const room = new RoomRegistry(store).create(sampleCampaign.id);
    room.dispatch(kira, joinKira);
    room.dispatch(kira, { type: 'chat', to: 'dm', text: 'one' });
    const viaLog = Room.restore(store.loadSession(room.code)!, sampleCampaign, store);
    expect(viaLog.state.chat.map((l) => l.text)).toEqual(['one']);
    room.snapshot();
    room.dispatch(kira, { type: 'chat', to: 'all', text: 'two' });
    const viaSnap = Room.restore(store.loadSession(room.code)!, sampleCampaign, store);
    expect(viaSnap.state).toEqual(room.state);
    expect(viaSnap.state.chat.map((l) => l.text)).toEqual(['one', 'two']);
  });

  it('a snapshot saved before chat existed still loads', () => {
    const room = new RoomRegistry(store).create(sampleCampaign.id);
    room.dispatch(kira, joinKira);
    room.snapshot();
    const path = join(dir, 'sessions', room.code, 'snapshot.json');
    const snap = JSON.parse(readFileSync(path, 'utf8'));
    delete snap.state.chat;
    delete snap.state.nextChatId;
    writeFileSync(path, JSON.stringify(snap));
    const restored = Room.restore(store.loadSession(room.code)!, sampleCampaign, store);
    expect(restored.state.chat).toEqual([]);
    expect(restored.dispatch(kira, { type: 'chat', to: 'all', text: 'hi' }).ok).toBe(true);
  });

  it('registry loads sessions lazily and lists them for the lobby', () => {
    const code = new RoomRegistry(store).create(sampleCampaign.id).code;
    const fresh = new RoomRegistry(store); // simulates a server restart
    expect(fresh.summaries().map((s) => s.code)).toEqual([code]);
    expect(fresh.get(code.toLowerCase())?.code).toBe(code);
    expect(fresh.get('ZZZZ')).toBeUndefined();
  });

  it('tolerates a torn last line in the event log', () => {
    const room = new RoomRegistry(store).create(sampleCampaign.id);
    room.dispatch(kira, joinKira);
    appendFileSync(join(dir, 'sessions', room.code, 'events.ndjson'), '{"seq": 99, "ev');
    const restored = Room.restore(store.loadSession(room.code)!, sampleCampaign, store);
    expect(Object.keys(restored.state.players)).toEqual(['p1']);
  });

  it('skips invalid campaigns and rejects unsafe ids', () => {
    store.saveCampaign({ ...sampleCampaign, id: 'broken', startMapId: 'nowhere' });
    writeFileSync(join(dir, 'campaigns', 'broken', 'campaign.json'), '{"id": "broken"}');
    expect(store.listCampaigns().map((c) => c.id)).toEqual([sampleCampaign.id]);
    expect(() => store.loadCampaign('../etc')).toThrow(/bad campaign id/);
    expect(store.loadSession('../../x')).toBeNull();
  });

  it('evicts idle rooms after snapshotting them', () => {
    const reg = new RoomRegistry(store);
    const room = reg.create(sampleCampaign.id);
    room.dispatch(kira, joinKira);
    reg.evictIdle(1000, Date.now() + 5000);
    expect(store.loadSession(room.code)?.snapshot?.seq).toBe(1);
  });
});
