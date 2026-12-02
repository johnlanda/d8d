import { posKey } from './geometry';
import { findFreeTile } from './decide';
import type { Campaign } from './map';
import { type Entity, type SessionState, isPassable } from './state';

/** Session state as written to disk. Campaign content is stored separately and referenced by id. */
export type PersistedState = Omit<SessionState, 'campaign'>;

export function dehydrate(state: SessionState): PersistedState {
  const { campaign: _campaign, ...rest } = state;
  return rest;
}

/**
 * Re-attach a saved session to (possibly edited) campaign content.
 *
 * The DM may change maps between game nights, so this repairs anything that no longer fits:
 * if the active map is gone the party returns to the start map, and tokens standing on tiles
 * that are now walls are moved to the nearest free tile.
 */
export function rehydrate(campaign: Campaign, saved: PersistedState): SessionState {
  // Saves from older versions lack later fields.
  const legacy = saved as Partial<PersistedState>;
  let state: SessionState = {
    ...saved,
    objects: legacy.objects ?? {},
    requests: legacy.requests ?? [],
    log: legacy.log ?? [],
    nextNoteId: legacy.nextNoteId ?? 1,
    chat: legacy.chat ?? [],
    nextChatId: legacy.nextChatId ?? 1,
    campaign,
  };

  const combatBroken = state.combat && !campaign.maps[state.combat.returnMapId];
  if (!campaign.maps[state.activeMapId] || combatBroken) {
    const pcs = Object.fromEntries(Object.entries(state.entities).filter(([, e]) => e.kind === 'pc'));
    state = { ...state, activeMapId: campaign.startMapId, combat: null, entities: pcs };
  }

  const map = campaign.maps[state.activeMapId];
  if (!map) throw new Error(`campaign ${campaign.id}: start map ${campaign.startMapId} not found`);
  const candidates = state.combat ? map.deploy : map.spawns;

  const occupied = new Set<string>();
  const entities: Record<string, Entity> = {};
  for (const e of Object.values(state.entities).sort((a, b) => a.id.localeCompare(b.id))) {
    const fits = isPassable(state, map, e.pos) && !occupied.has(posKey(e.pos));
    const pos = fits ? e.pos : findFreeTile(map, occupied, candidates);
    if (!pos) continue;
    occupied.add(posKey(pos));
    entities[e.id] = fits ? e : { ...e, pos };
  }
  return { ...state, entities };
}
