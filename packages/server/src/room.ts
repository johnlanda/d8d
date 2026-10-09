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
} from '@d8d/engine';

/** Anything we can push a message to (a WebSocket in production, a stub in tests). */
export interface Peer {
  send(data: string): void;
}

const newToken = () => randomBytes(16).toString('hex');
const actorKey = (a: Actor) => (a.role === 'dm' ? 'dm' : `player:${a.playerId}`);

/** One live session. The server is the only place the full state exists. */
export class Room {
  state: SessionState;
  readonly dmToken = newToken();
  private readonly tokens = new Map<string, Actor>();
  private readonly peers = new Map<Peer, Actor>();
  /** actorKey → mapId → explored tile indices (fog-of-war memory). */
  private readonly explored = new Map<string, Map<string, Set<number>>>();

  constructor(
    readonly code: string,
    campaign: Campaign,
  ) {
    this.state = createSession(campaign);
    this.tokens.set(this.dmToken, { role: 'dm' });
  }

  issueToken(actor: Actor): string {
    const token = newToken();
    this.tokens.set(token, actor);
    return token;
  }

  actorForToken(token: string): Actor | undefined {
    return this.tokens.get(token);
  }

  attach(peer: Peer, actor: Actor): void {
    this.peers.set(peer, actor);
    this.sendView(peer, actor);
  }

  detach(peer: Peer): void {
    this.peers.delete(peer);
  }

  get connectedCount(): number {
    return this.peers.size;
  }

  dispatch(actor: Actor, cmd: Command): Decision {
    const decision = decide(this.state, actor, cmd);
    if (!decision.ok) return decision;
    for (const event of decision.events) {
      this.state = apply(this.state, event);
      if (event.type !== 'moved') console.log(`[${this.code}] ${event.type}`);
    }
    this.broadcast();
    return decision;
  }

  broadcast(): void {
    for (const [peer, actor] of this.peers) this.sendView(peer, actor);
  }

  private sendView(peer: Peer, actor: Actor): void {
    const key = actorKey(actor);
    const perMap = this.explored.get(key) ?? new Map<string, Set<number>>();
    this.explored.set(key, perMap);
    const { view, explored } = buildView(this.state, actor, perMap.get(this.state.activeMapId) ?? new Set());
    perMap.set(this.state.activeMapId, explored);
    const msg: ServerMsg = { t: 'view', view };
    peer.send(JSON.stringify(msg));
  }
}
