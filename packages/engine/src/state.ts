import { type Pos, samePos } from './geometry';
import type { Campaign, GameMap } from './map';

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

/** Live session state, layered over immutable campaign content. Everyone is on one active map. */
export interface SessionState {
  campaign: Campaign;
  activeMapId: string;
  frozen: boolean;
  entities: Record<string, Entity>;
  players: Record<string, Player>;
  resolvedEncounters: string[];
  combat: Combat | null;
}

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
