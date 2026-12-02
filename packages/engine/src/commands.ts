import type { Dir, Pos } from './geometry';
import type { ItemStack } from './map';
import type { Audience, ChatSender, Combat, Entity, PendingRequest, Player, Side } from './state';

export type Actor = { role: 'dm' } | { role: 'player'; playerId: string };

/** Intents. Validated by `decide`; never trusted. */
export type Command =
  | { type: 'join'; playerId: string; name: string; color: string }
  | { type: 'move'; entityId: string; dir: Dir }
  /** `entityId` null = the DM acting directly (doors and map links only). */
  | { type: 'interact'; entityId: string | null; target: Pos }
  | { type: 'resolveRequest'; requestId: string; approve: boolean; note?: string }
  | { type: 'setFrozen'; frozen: boolean }
  | { type: 'beginBattle' }
  | { type: 'endPhase' }
  | { type: 'endEncounter' }
  /** Chat; allowed at any time (frozen, in combat). `to`: 'all', 'dm' or `{ playerId }`. */
  | { type: 'chat'; to: Audience; text: string };

/** Facts. Applied by `apply`; carry everything needed so the reducer stays trivial (dice results included). */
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
    }
  | { type: 'doorSet'; objectId: string; open: boolean }
  | { type: 'chestLooted'; objectId: string; entityId: string; items: ItemStack[] }
  | { type: 'partyTraveled'; mapId: string; placements: Record<string, Pos> }
  | { type: 'requestOpened'; request: PendingRequest }
  | { type: 'requestClosed'; requestId: string }
  | { type: 'chatSent'; from: ChatSender; fromName: string; to: Audience; text: string }
  | { type: 'noted'; audience: Audience; style: 'log' | 'dialog'; text: string; title?: string };

export type Decision =
  | { ok: true; events: Event[] }
  /** `quiet` rejections (bumping a wall) shouldn't be surfaced to the user. */
  | { ok: false; reason: string; quiet: boolean };

/** Source of randomness for dice. Injected so tests are deterministic; results land in events. */
export type Rng = () => number;
