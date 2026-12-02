import type { Pos } from './geometry';
import type { GameMap, Interactable, TileKind, Trigger } from './map';

const BASE: Readonly<Record<string, TileKind>> = {
  '#': 'wall',
  '.': 'floor',
  ',': 'grass',
  '~': 'water',
  T: 'tree',
};

export interface AsciiMapOptions {
  id: string;
  name: string;
  rows: readonly string[];
  /** Character → encounter id. The tile underneath is floor. */
  encounters?: Readonly<Record<string, string>>;
  /** Character → object placed there (each character must appear exactly once). `on` = tile underneath, default floor. */
  objects?: Readonly<Record<string, Omit<Interactable, 'pos'> & { on?: TileKind }>>;
}

/**
 * Parse a hand-written ASCII map. A stand-in until the Forge map editor exists.
 *
 * Legend: `#` wall, `.` floor, `,` grass, `~` water, `T` tree,
 * `S` PC spawn (grass), `P` deploy tile (floor), `M` enemy spawn (floor),
 * plus any characters listed in `encounters` (trigger on floor) or `objects`.
 */
export function parseAsciiMap({ id, name, rows, encounters = {}, objects: objectDefs = {} }: AsciiMapOptions): GameMap {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  if (height === 0 || width === 0) throw new Error(`map ${id}: empty`);

  const tiles: TileKind[] = [];
  const spawns: Pos[] = [];
  const deploy: Pos[] = [];
  const enemySpawns: Pos[] = [];
  const triggers: Trigger[] = [];
  const objects: Interactable[] = [];

  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new Error(`map ${id}: row ${y} has width ${row.length}, expected ${width}`);
    }
    [...row].forEach((ch, x) => {
      const pos = { x, y };
      const base = BASE[ch];
      const encounterId = encounters[ch];
      const objectDef = objectDefs[ch];
      if (objectDef) {
        const { on = 'floor', ...obj } = objectDef;
        if (objects.some((o) => o.id === obj.id)) throw new Error(`map ${id}: object '${ch}' placed more than once`);
        tiles.push(on);
        objects.push({ ...obj, pos });
      } else if (base) tiles.push(base);
      else if (ch === 'S') {
        tiles.push('grass');
        spawns.push(pos);
      } else if (ch === 'P') {
        tiles.push('floor');
        deploy.push(pos);
      } else if (ch === 'M') {
        tiles.push('floor');
        enemySpawns.push(pos);
      } else if (encounterId) {
        tiles.push('floor');
        triggers.push({ pos, encounterId });
      } else {
        throw new Error(`map ${id}: unknown character '${ch}' at ${x},${y}`);
      }
    });
  });

  for (const [ch, def] of Object.entries(objectDefs)) {
    if (!objects.some((o) => o.id === def.id)) throw new Error(`map ${id}: object '${ch}' (${def.id}) not placed`);
  }
  return { id, name, width, height, tiles, spawns, deploy, enemySpawns, triggers, objects };
}
