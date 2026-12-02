import { randomBytes } from 'node:crypto';
import {
  type Actor,
  type Campaign,
  type Command,
  type Decision,
  type ServerMsg,
  type SessionState,
  apply,
  buildView,
  createSession,
  decide,
  dehydrate,
  rehydrate,
} from '@d8d/engine';
import type { EventRecord, LoadedSession, RoomStorage, SessionMeta, Snapshot } from './store';

/** Anything we can push a message to (a WebSocket in production, a stub in tests). */
export interface Peer {
  send(data: string): void;
}

/** Full snapshot after this many events; the event log covers everything in between. */
const SNAPSHOT_EVERY = 100;

const newToken = () => randomBytes(16).toString('hex');
const actorKey = (a: Actor) => (a.role === 'dm' ? 'dm' : `player:${a.playerId}`);
const now = () => new Date().toISOString();

const noStorage: RoomStorage = { saveMeta() {}, appendEvents() {}, saveSnapshot() {} };

interface PeerState {
  actor: Actor;
  /** Last command seq processed for this peer; echoed as `ack`. */
  lastSeq: number;
}

/** One live session. The server is the only place the full state exists. */
export class Room {
  private readonly peers = new Map<Peer, PeerState>();
  private sinceSnapshot = 0;
  /** When the last peer left; used to unload idle rooms. */
  idleSince: number | null = Date.now();

  private constructor(
    private readonly meta: SessionMeta,
    public state: SessionState,
    private seq: number,
    /** actorKey → mapId → explored tile indices (fog-of-war memory). */
    private readonly explored: Map<string, Map<string, Set<number>>>,
    private readonly storage: RoomStorage,
  ) {}

  static create(code: string, campaign: Campaign, storage: RoomStorage = noStorage): Room {
    const meta: SessionMeta = {
      code,
      campaignId: campaign.id,
      campaignName: campaign.name,
      createdAt: now(),
      updatedAt: now(),
      players: [],
      tokens: { [newToken()]: { role: 'dm' } },
    };
    const room = new Room(meta, createSession(campaign), 0, new Map(), storage);
    room.snapshot();
    return room;
  }

  static restore(loaded: LoadedSession, campaign: Campaign, storage: RoomStorage = noStorage): Room {
    const { meta, snapshot, events } = loaded;
    let state = snapshot ? rehydrate(campaign, snapshot.state) : createSession(campaign);
    let seq = snapshot?.seq ?? 0;
    for (const rec of events) {
      if (rec.seq <= seq) continue;
      state = apply(state, rec.event);
      seq = rec.seq;
    }
    // Replayed events may reference content the DM has since edited; repair once more.
    state = rehydrate(campaign, dehydrate(state));

    const explored = new Map<string, Map<string, Set<number>>>();
    for (const [key, perMap] of Object.entries(snapshot?.explored ?? {})) {
      explored.set(key, new Map(Object.entries(perMap).map(([mapId, idx]) => [mapId, new Set(idx)])));
    }
    return new Room({ ...meta, campaignName: campaign.name }, state, seq, explored, storage);
  }

  get code(): string {
    return this.meta.code;
  }

  get dmToken(): string {
    const entry = Object.entries(this.meta.tokens).find(([, a]) => a.role === 'dm');
    if (!entry) throw new Error(`room ${this.code} has no DM token`);
    return entry[0];
  }

  get connectedCount(): number {
    return this.peers.size;
  }

  issueToken(actor: Actor): string {
    const token = newToken();
    this.meta.tokens[token] = actor;
    this.saveMeta();
    return token;
  }

  actorForToken(token: string): Actor | undefined {
    // Own properties only: 'constructor' etc. must not resolve to an inherited non-actor.
    return Object.prototype.hasOwnProperty.call(this.meta.tokens, token) ? this.meta.tokens[token] : undefined;
  }

  attach(peer: Peer, actor: Actor): void {
    this.peers.set(peer, { actor, lastSeq: 0 });
    this.idleSince = null;
    this.broadcast(); // everyone's presence list changes
  }

  detach(peer: Peer): void {
    if (!this.peers.delete(peer)) return;
    if (this.peers.size === 0) this.idleSince = Date.now();
    this.broadcast();
  }

  /** A command from a connected peer. */
  handle(peer: Peer, cmd: Command, seq: number): Decision {
    const p = this.peers.get(peer);
    if (!p) return { ok: false, reason: 'Not connected', quiet: false };
    p.lastSeq = Math.max(p.lastSeq, seq);
    const decision = this.dispatch(p.actor, cmd);
    if (!decision.ok) {
      const msg: ServerMsg = { t: 'rejected', reason: decision.reason, quiet: decision.quiet, seq };
      peer.send(JSON.stringify(msg));
    }
    return decision;
  }

  dispatch(actor: Actor, cmd: Command): Decision {
    const decision = decide(this.state, actor, cmd);
    if (!decision.ok) return decision;

    const at = now();
    const records: EventRecord[] = decision.events.map((event) => ({ seq: ++this.seq, at, actor, event }));
    for (const { event } of records) {
      this.state = apply(this.state, event);
      if (event.type !== 'moved' && event.type !== 'noted' && event.type !== 'chatSent') console.log(`[${this.code}] ${event.type}`);
    }
    this.storage.appendEvents(this.code, records);
    if (records.some((r) => r.event.type === 'playerJoined')) this.saveMeta();

    this.sinceSnapshot += records.length;
    if (this.sinceSnapshot >= SNAPSHOT_EVERY) this.snapshot();
    this.broadcast();
    return decision;
  }

  /** Write a full snapshot (also captures fog-of-war memory, which isn't in the event log). */
  snapshot(): void {
    const explored: Snapshot['explored'] = {};
    for (const [key, perMap] of this.explored) {
      explored[key] = Object.fromEntries([...perMap].map(([mapId, set]) => [mapId, [...set]]));
    }
    this.storage.saveSnapshot(this.code, { seq: this.seq, savedAt: now(), state: dehydrate(this.state), explored });
    this.sinceSnapshot = 0;
    this.saveMeta();
  }

  online(): string[] {
    return [...new Set([...this.peers.values()].map(({ actor }) => (actor.role === 'dm' ? 'dm' : actor.playerId)))];
  }

  broadcast(): void {
    const online = this.online();
    for (const [peer, p] of this.peers) this.sendView(peer, p, online);
  }

  private saveMeta(): void {
    this.meta.updatedAt = now();
    this.meta.players = Object.values(this.state.players).map((p) => p.name);
    this.storage.saveMeta(this.meta);
  }

  private sendView(peer: Peer, p: PeerState, online: string[]): void {
    const key = actorKey(p.actor);
    const perMap = this.explored.get(key) ?? new Map<string, Set<number>>();
    this.explored.set(key, perMap);
    const { view, explored } = buildView(this.state, p.actor, perMap.get(this.state.activeMapId) ?? new Set());
    perMap.set(this.state.activeMapId, explored);
    const msg: ServerMsg = { t: 'view', view, ack: p.lastSeq, online };
    peer.send(JSON.stringify(msg));
  }
}
