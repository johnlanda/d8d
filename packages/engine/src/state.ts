import { type Pos, samePos } from './geometry';
import { type Campaign, type GameMap, type Interactable, type ItemStack, isWalkableTile } from './map';

export type EntityKind = 'pc' | 'monster';

export interface Entity {
  id: string;
  kind: EntityKind;
  name: string;
  color: string;
  pos: Pos;
  /** Tiles per combat turn (30 ft = 6). */
  speed: number;
  /** Sight radius in tiles. */
  vision: number;
  /** Player id for PCs. */
  ownerId?: string;
  inventory?: ItemStack[];
}

export type Side = 'players' | 'enemies';

export interface Combat {
  encounterId: string;
  /** deploy = PCs arrange themselves in the deployment zone; battle = side-initiative turns. */
  phase: 'deploy' | 'battle';
  side: Side;
  round: number;
  movementLeft: Record<string, number>;
  returnMapId: string;
  returnPositions: Record<string, Pos>;
}

export interface Player {
  id: string;
  name: string;
}

/** Session-side state of an authored Interactable. */
export interface ObjectState {
  open?: boolean;
  looted?: boolean;
}

/** An "Ask DM" interaction waiting in the DM's inbox. */
export interface PendingRequest {
  /** `${objectId}@${entityId}`; one pending request per character per object. */
  id: string;
  playerId: string | null;
  entityId: string;
  objectId: string;
  /** Human summary, e.g. "Kira wants to open the Iron door". */
  label: string;
}

export type Audience = 'all' | 'dm' | { playerId: string };

/** A line in the session log, or (style 'dialog') a textbox shown to its audience. */
export interface Note {
  id: number;
  audience: Audience;
  style: 'log' | 'dialog';
  text: string;
  title?: string;
}

/** Live session state, layered over immutable campaign content. Everyone is on one active map. */
export interface SessionState {
  campaign: Campaign;
  activeMapId: string;
  frozen: boolean;
  entities: Record<string, Entity>;
  players: Record<string, Player>;
  resolvedEncounters: string[];
  combat: Combat | null;
  /** Keyed by Interactable id. */
  objects: Record<string, ObjectState>;
  requests: PendingRequest[];
  log: Note[];
  nextNoteId: number;
}

export const LOG_LIMIT = 200;

export function createSession(campaign: Campaign): SessionState {
  if (!campaign.maps[campaign.startMapId]) {
    throw new Error(`campaign ${campaign.id}: start map ${campaign.startMapId} not found`);
  }
  return {
    campaign,
    activeMapId: campaign.startMapId,
    frozen: false,
    entities: {},
    players: {},
    resolvedEncounters: [],
    combat: null,
    objects: {},
    requests: [],
    log: [],
    nextNoteId: 1,
  };
}

export function activeMap(state: SessionState): GameMap {
  const map = state.campaign.maps[state.activeMapId];
  if (!map) throw new Error(`active map ${state.activeMapId} not found`);
  return map;
}

export function entityAt(state: SessionState, p: Pos): Entity | undefined {
  return Object.values(state.entities).find((e) => samePos(e.pos, p));
}

export function sideOf(e: Entity): Side {
  return e.kind === 'pc' ? 'players' : 'enemies';
}

export function objectAt(map: GameMap, p: Pos): Interactable | undefined {
  return map.objects.find((o) => samePos(o.pos, p));
}

/** Everything but an open door blocks movement. */
export function objectBlocksMovement(o: Pick<Interactable, 'kind'>, st: ObjectState | undefined): boolean {
  return !(o.kind === 'door' && st?.open);
}

export function objectBlocksSight(o: Pick<Interactable, 'kind'>, st: ObjectState | undefined): boolean {
  return o.kind === 'door' && !st?.open;
}

/** Walkable tile with no blocking object (ignores tokens). */
export function isPassable(state: SessionState, map: GameMap, p: Pos): boolean {
  if (!isWalkableTile(map, p)) return false;
  const o = objectAt(map, p);
  return !o || !objectBlocksMovement(o, state.objects[o.id]);
}

export function addItems(inventory: readonly ItemStack[] = [], items: readonly ItemStack[]): ItemStack[] {
  const out = inventory.map((i) => ({ ...i }));
  for (const item of items) {
    const existing = out.find((i) => i.name === item.name);
    if (existing) existing.qty += item.qty;
    else out.push({ ...item });
  }
  return out;
}
