import type { Pos } from './geometry';

export const TILE_KINDS = ['floor', 'grass', 'wall', 'water', 'tree'] as const;
export type TileKind = (typeof TILE_KINDS)[number];

export const TILE_PROPS: Readonly<Record<TileKind, { walkable: boolean; opaque: boolean }>> = {
  floor: { walkable: true, opaque: false },
  grass: { walkable: true, opaque: false },
  wall: { walkable: false, opaque: true },
  water: { walkable: false, opaque: false },
  tree: { walkable: false, opaque: true },
};

export const ABILITIES = ['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA'] as const;
export type Ability = (typeof ABILITIES)[number];

export interface ItemStack {
  name: string;
  qty: number;
}

export const INTERACTABLE_KINDS = ['door', 'chest', 'sign', 'link'] as const;
export type InteractableKind = (typeof INTERACTABLE_KINDS)[number];

/**
 * How a player's interaction resolves:
 * - auto: it just happens
 * - check: the server rolls d20 against `check.dc`
 * - ask: a request goes to the DM's inbox
 * The DM's own interactions always succeed.
 */
export const INTERACT_MODES = ['auto', 'check', 'ask'] as const;
export type InteractMode = (typeof INTERACT_MODES)[number];

/** A placed object players can interact with. Doors block sight while closed; all objects but open doors block movement. */
export interface Interactable {
  /** Unique across the campaign. */
  id: string;
  kind: InteractableKind;
  name: string;
  pos: Pos;
  mode: InteractMode;
  check?: { ability: Ability; dc: number };
  /** Sign text. */
  text?: string;
  /** Chest contents. */
  loot?: ItemStack[];
  /** Map link destination; the whole party travels. */
  link?: { mapId: string; to: Pos };
}

export interface Trigger {
  pos: Pos;
  encounterId: string;
}

export interface GameMap {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Row-major, length = width * height. */
  tiles: TileKind[];
  /** Where PCs appear when joining an exploration map. */
  spawns: Pos[];
  /** Battle maps: Fire Emblem-style deployment zone for PCs. */
  deploy: Pos[];
  /** Battle maps: where encounter monsters are placed, in order. */
  enemySpawns: Pos[];
  triggers: Trigger[];
  objects: Interactable[];
}

export interface MonsterTemplate {
  name: string;
  color: string;
  speed: number;
}

export interface Encounter {
  id: string;
  name: string;
  battleMapId: string;
  monsters: MonsterTemplate[];
}

/** Authored, immutable campaign content (what the Forge will produce). */
export interface Campaign {
  id: string;
  name: string;
  startMapId: string;
  maps: Record<string, GameMap>;
  encounters: Record<string, Encounter>;
}

export function inBounds(m: GameMap, p: Pos): boolean {
  return p.x >= 0 && p.y >= 0 && p.x < m.width && p.y < m.height;
}

export function tileIndex(m: { width: number }, p: Pos): number {
  return p.y * m.width + p.x;
}

export function posFromIndex(m: { width: number }, i: number): Pos {
  return { x: i % m.width, y: Math.floor(i / m.width) };
}

export function tileAt(m: GameMap, p: Pos): TileKind | undefined {
  return inBounds(m, p) ? m.tiles[tileIndex(m, p)] : undefined;
}

export function isWalkableTile(m: GameMap, p: Pos): boolean {
  const t = tileAt(m, p);
  return t !== undefined && TILE_PROPS[t].walkable;
}

/** Out-of-bounds counts as opaque so light never leaks off the map. */
export function isOpaqueTile(m: GameMap, p: Pos): boolean {
  const t = tileAt(m, p);
  return t === undefined || TILE_PROPS[t].opaque;
}
