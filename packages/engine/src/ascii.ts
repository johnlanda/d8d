import type { Pos } from './geometry';
import type { GameMap, TileKind, Trigger } from './map';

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
}

/**
 * Parse a hand-written ASCII map. A stand-in until the Forge map editor exists.
 *
 * Legend: `#` wall, `.` floor, `,` grass, `~` water, `T` tree,
 * `S` PC spawn (grass), `P` deploy tile (floor), `M` enemy spawn (floor),
 * plus any characters listed in `encounters` (trigger on floor).
 */
export function parseAsciiMap({ id, name, rows, encounters = {} }: AsciiMapOptions): GameMap {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  if (height === 0 || width === 0) throw new Error(`map ${id}: empty`);

  const tiles: TileKind[] = [];
  const spawns: Pos[] = [];
  const deploy: Pos[] = [];
  const enemySpawns: Pos[] = [];
  const triggers: Trigger[] = [];

  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new Error(`map ${id}: row ${y} has width ${row.length}, expected ${width}`);
    }
    [...row].forEach((ch, x) => {
      const pos = { x, y };
      const base = BASE[ch];
      const encounterId = encounters[ch];
      if (base) tiles.push(base);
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

  return { id, name, width, height, tiles, spawns, deploy, enemySpawns, triggers };
}
