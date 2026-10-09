export interface Pos {
  readonly x: number;
  readonly y: number;
}

/** Movement is 4-directional, one tile per step (Pokémon-style). */
export type Dir = 'N' | 'S' | 'E' | 'W';

export const DIRS: readonly Dir[] = ['N', 'S', 'E', 'W'];

export const DIR_DELTA: Readonly<Record<Dir, Pos>> = {
  N: { x: 0, y: -1 },
  S: { x: 0, y: 1 },
  E: { x: 1, y: 0 },
  W: { x: -1, y: 0 },
};

export function isDir(v: unknown): v is Dir {
  return typeof v === 'string' && (DIRS as readonly string[]).includes(v);
}

export function step(p: Pos, d: Dir): Pos {
  const delta = DIR_DELTA[d];
  return { x: p.x + delta.x, y: p.y + delta.y };
}

export function samePos(a: Pos, b: Pos): boolean {
  return a.x === b.x && a.y === b.y;
}

export function posKey(p: Pos): string {
  return `${p.x},${p.y}`;
}

/** All tiles reachable from `from` within `budget` steps (excluding `from`). */
export function floodReachable(from: Pos, budget: number, passable: (p: Pos) => boolean): Pos[] {
  const out: Pos[] = [];
  const seen = new Set<string>([posKey(from)]);
  let frontier: Pos[] = [from];
  for (let dist = 1; dist <= budget && frontier.length > 0; dist++) {
    const next: Pos[] = [];
    for (const p of frontier) {
      for (const d of DIRS) {
        const n = step(p, d);
        const k = posKey(n);
        if (seen.has(k)) continue;
        seen.add(k);
        if (!passable(n)) continue;
        out.push(n);
        next.push(n);
      }
    }
    frontier = next;
  }
  return out;
}
