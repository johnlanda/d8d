import { type Dir, samePos, step } from './geometry';
import { TILE_PROPS } from './map';
import { objectBlocksMovement, sideOf } from './state';
import type { ClientView } from './view';

export type StepCheck =
  | { kind: 'ok' }
  /** Can't tell from what this client knows (e.g. unexplored tile). Send it, but don't predict. */
  | { kind: 'unknown' }
  | { kind: 'blocked'; reason: string; quiet: boolean };

/**
 * Client-side mirror of the movement rules in `decide`, evaluated against a ClientView.
 * Lets the client move its sprite immediately; the server stays authoritative and corrects
 * anything this gets wrong (e.g. a hidden monster standing on the target tile).
 */
export function canStepInView(view: ClientView, entityId: string, dir: Dir): StepCheck {
  const e = view.entities.find((x) => x.id === entityId);
  if (!e) return { kind: 'unknown' };
  if (view.role === 'player') {
    if (e.ownerId !== view.playerId) return { kind: 'blocked', reason: "That's not your character", quiet: false };
    if (view.frozen) return { kind: 'blocked', reason: 'The DM has frozen movement', quiet: false };
  }

  const to = step(e.pos, dir);
  const { width, height, tiles } = view.map;
  if (to.x < 0 || to.y < 0 || to.x >= width || to.y >= height) return { kind: 'blocked', reason: 'Blocked', quiet: true };
  const tile = tiles[to.y * width + to.x];
  if (tile == null) return { kind: 'unknown' };
  if (!TILE_PROPS[tile].walkable) return { kind: 'blocked', reason: 'Blocked', quiet: true };
  const obj = view.objects.find((o) => samePos(o.pos, to));
  if (obj && objectBlocksMovement(obj, obj)) return { kind: 'blocked', reason: 'Blocked', quiet: true };
  if (view.entities.some((x) => samePos(x.pos, to))) return { kind: 'blocked', reason: 'Occupied', quiet: true };

  const c = view.combat;
  if (c?.phase === 'deploy') {
    if (e.kind !== 'pc') return { kind: 'blocked', reason: 'Enemies are placed by the encounter', quiet: false };
    if (!view.map.deploy.some((p) => samePos(p, to))) {
      return { kind: 'blocked', reason: 'Stay inside the deployment zone', quiet: true };
    }
  } else if (c?.phase === 'battle') {
    if (sideOf(e) !== c.side) return { kind: 'blocked', reason: `It's the ${c.side} phase`, quiet: false };
    if ((c.movementLeft[e.id] ?? 0) < 1) return { kind: 'blocked', reason: 'No movement left this turn', quiet: true };
  }
  return { kind: 'ok' };
}

/** Movement cost of a step in the given view (mirrors `decide`). */
export function stepCost(view: ClientView): number {
  return view.combat?.phase === 'battle' ? 1 : 0;
}
