import type { Actor } from './commands';
import { computeFov } from './fov';
import type { Pos } from './geometry';
import { type TileKind, tileIndex } from './map';
import { type Combat, type Entity, type Player, type SessionState, activeMap } from './state';

export interface ViewMap {
  id: string;
  name: string;
  width: number;
  height: number;
  /** `null` = never seen by this viewer. */
  tiles: (TileKind | null)[];
  deploy: Pos[];
  /** Unresolved encounter triggers. DM only. */
  triggers: Pos[];
}

/** What one client is allowed to know. Built on the server so hidden things never leave it. */
export interface ClientView {
  role: Actor['role'];
  playerId: string | null;
  youEntityId: string | null;
  frozen: boolean;
  combat: Pick<Combat, 'encounterId' | 'phase' | 'side' | 'round' | 'movementLeft'> | null;
  map: ViewMap;
  /** Currently visible tile indices; `null` = everything (DM). */
  visible: number[] | null;
  entities: Entity[];
  players: Player[];
}

/** `null` means omniscient (DM). */
export function visibleTiles(state: SessionState, viewer: Actor): Set<number> | null {
  if (viewer.role === 'dm') return null;
  const map = activeMap(state);
  const pc = Object.values(state.entities).find((e) => e.ownerId === viewer.playerId);
  return pc ? computeFov(map, pc.pos, pc.vision) : new Set();
}

export function buildView(
  state: SessionState,
  viewer: Actor,
  explored: ReadonlySet<number>,
): { view: ClientView; explored: Set<number> } {
  const map = activeMap(state);
  const vis = visibleTiles(state, viewer);
  const playerId = viewer.role === 'player' ? viewer.playerId : null;
  const nextExplored = new Set(explored);
  if (vis) for (const i of vis) nextExplored.add(i);

  const entities = Object.values(state.entities).filter(
    // Party members are always shown (you know where your friends are); others need line of sight.
    (e) => !vis || e.kind === 'pc' || vis.has(tileIndex(map, e.pos)),
  );

  const c = state.combat;
  const view: ClientView = {
    role: viewer.role,
    playerId,
    youEntityId: entities.find((e) => playerId && e.ownerId === playerId)?.id ?? null,
    frozen: state.frozen,
    combat: c && {
      encounterId: c.encounterId,
      phase: c.phase,
      side: c.side,
      round: c.round,
      movementLeft: c.movementLeft,
    },
    map: {
      id: map.id,
      name: map.name,
      width: map.width,
      height: map.height,
      tiles: vis ? map.tiles.map((t, i) => (nextExplored.has(i) ? t : null)) : [...map.tiles],
      deploy: c?.phase === 'deploy' ? map.deploy : [],
      triggers: vis
        ? []
        : map.triggers.filter((t) => !state.resolvedEncounters.includes(t.encounterId)).map((t) => t.pos),
    },
    visible: vis ? [...vis] : null,
    entities,
    players: Object.values(state.players),
  };
  return { view, explored: nextExplored };
}
