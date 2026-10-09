import type { Dir, Pos } from './geometry';
import type { Combat, Entity, Player, Side } from './state';

export type Actor = { role: 'dm' } | { role: 'player'; playerId: string };

/** Intents. Validated by `decide`; never trusted. */
export type Command =
  | { type: 'join'; playerId: string; name: string; color: string }
  | { type: 'move'; entityId: string; dir: Dir }
  | { type: 'setFrozen'; frozen: boolean }
  | { type: 'beginBattle' }
  | { type: 'endPhase' }
  | { type: 'endEncounter' };

/** Facts. Applied by `apply`; carry everything needed so the reducer stays trivial. */
export type Event =
  | { type: 'playerJoined'; player: Player; entity: Entity }
  | { type: 'moved'; entityId: string; to: Pos; cost: number }
  | { type: 'frozenSet'; frozen: boolean }
  | {
      type: 'encounterStarted';
      mapId: string;
      placements: Record<string, Pos>;
      monsters: Entity[];
      combat: Combat;
    }
  | { type: 'battleBegan' }
  | { type: 'phaseEnded'; side: Side; round: number; movementLeft: Record<string, number> }
  | {
      type: 'encounterEnded';
      encounterId: string;
      mapId: string;
      placements: Record<string, Pos>;
      removed: string[];
    };

export type Decision =
  | { ok: true; events: Event[] }
  /** `quiet` rejections (bumping a wall) shouldn't be surfaced to the user. */
  | { ok: false; reason: string; quiet: boolean };
