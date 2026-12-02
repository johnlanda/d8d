import type { Pos } from './geometry';
import { type GameMap, inBounds, isOpaqueTile, tileIndex } from './map';

// Octant transforms [xx, xy, yx, yy] for recursive shadowcasting.
// See https://www.roguebasin.com/index.php/FOV_using_recursive_shadowcasting
const OCTANTS: ReadonlyArray<readonly [number, number, number, number]> = [
  [1, 0, 0, 1],
  [0, 1, 1, 0],
  [0, -1, 1, 0],
  [-1, 0, 0, 1],
  [-1, 0, 0, -1],
  [0, -1, -1, 0],
  [0, 1, -1, 0],
  [1, 0, 0, -1],
];

/**
 * Tile indices visible from `origin`. Opaque tiles themselves are visible (you see the wall).
 * `blocksSight` adds session-dependent blockers such as closed doors.
 */
export function computeFov(
  map: GameMap,
  origin: Pos,
  radius: number,
  blocksSight: (p: Pos) => boolean = () => false,
): Set<number> {
  const visible = new Set<number>();
  if (!inBounds(map, origin)) return visible;
  visible.add(tileIndex(map, origin));
  const r2 = radius * radius + radius; // slightly rounder circle than r*r

  const castLight = (
    row: number,
    startSlope: number,
    endSlope: number,
    xx: number,
    xy: number,
    yx: number,
    yy: number,
  ): void => {
    let start = startSlope;
    if (start < endSlope) return;
    for (let j = row; j <= radius; j++) {
      const dy = -j;
      let dx = -j - 1;
      let blocked = false;
      let newStart = start;
      while (dx <= 0) {
        dx += 1;
        const p = { x: origin.x + dx * xx + dy * xy, y: origin.y + dx * yx + dy * yy };
        const lSlope = (dx - 0.5) / (dy + 0.5);
        const rSlope = (dx + 0.5) / (dy - 0.5);
        if (start < rSlope) continue;
        if (endSlope > lSlope) break;
        if (dx * dx + dy * dy <= r2 && inBounds(map, p)) visible.add(tileIndex(map, p));
        const opaque = isOpaqueTile(map, p) || blocksSight(p);
        if (blocked) {
          if (opaque) {
            newStart = rSlope;
            continue;
          }
          blocked = false;
          start = newStart;
        } else if (opaque && j < radius) {
          blocked = true;
          castLight(j + 1, start, lSlope, xx, xy, yx, yy);
          newStart = rSlope;
        }
      }
      if (blocked) break;
    }
  };

  for (const [xx, xy, yx, yy] of OCTANTS) castLight(1, 1.0, 0.0, xx, xy, yx, yy);
  return visible;
}
