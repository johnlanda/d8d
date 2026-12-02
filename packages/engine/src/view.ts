import type { Actor } from './commands';
import { computeFov } from './fov';
import { type Pos, posKey } from './geometry';
import { type Interactable, type TileKind, tileIndex } from './map';
import {
  type ChatLine,
  type Combat,
  type Entity,
  type Note,
  type PendingRequest,
  type Player,
  type SessionState,
  activeMap,
  canSeeChat,
  objectBlocksSight,
} from './state';

/** An object as a client sees it. `detail` (how it resolves, what's inside) is DM-only. */
export interface ViewObject {
  id: string;
  kind: Interactable['kind'];
  name: string;
  pos: Pos;
  open: boolean;
  looted: boolean;
  detail?: Pick<Interactable, 'mode' | 'check' | 'text' | 'loot' | 'link'>;
}

/** How many recent log lines each client receives. */
const VIEW_LOG_LIMIT = 40;
const VIEW_CHAT_LIMIT = 50;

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
  objects: ViewObject[];
  /** DM: every pending request. Player: their own. */
  requests: PendingRequest[];
  /** Recent notes addressed to this viewer. */
  log: Note[];
  players: Player[];
  /** Recent chat this viewer is a party to (group lines and their own whispers). Filtered server-side. */
  chat: ChatLine[];
}

/** `null` means omniscient (DM). */
export function visibleTiles(state: SessionState, viewer: Actor): Set<number> | null {
  if (viewer.role === 'dm') return null;
  const map = activeMap(state);
  const pc = Object.values(state.entities).find((e) => e.ownerId === viewer.playerId);
  if (!pc) return new Set();
  const closed = new Set(
    map.objects.filter((o) => objectBlocksSight(o, state.objects[o.id])).map((o) => posKey(o.pos)),
  );
  return computeFov(map, pc.pos, pc.vision, (p) => closed.has(posKey(p)));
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
    objects: map.objects
      .filter((o) => !vis || nextExplored.has(tileIndex(map, o.pos)))
      .map((o) => {
        const st = state.objects[o.id];
        const base: ViewObject = { id: o.id, kind: o.kind, name: o.name, pos: o.pos, open: !!st?.open, looted: !!st?.looted };
        return vis ? base : { ...base, detail: { mode: o.mode, check: o.check, text: o.text, loot: o.loot, link: o.link } };
      }),
    requests: vis ? state.requests.filter((r) => r.playerId === playerId) : state.requests,
    log: state.log
      .filter(
        (n) =>
          !vis || n.audience === 'all' || (typeof n.audience === 'object' && n.audience.playerId === playerId),
      )
      .slice(-VIEW_LOG_LIMIT),
    players: Object.values(state.players),
    chat: state.chat.filter((l) => canSeeChat(l, viewer)).slice(-VIEW_CHAT_LIMIT),
  };
  return { view, explored: nextExplored };
}
