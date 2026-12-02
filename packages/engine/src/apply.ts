import type { Event } from './commands';
import type { Pos } from './geometry';
import { CHAT_LIMIT, type Entity, LOG_LIMIT, type SessionState, addItems } from './state';

/** Pure reducer. All decisions were made in `decide`; this only records facts. */
export function apply(state: SessionState, e: Event): SessionState {
  switch (e.type) {
    case 'playerJoined': {
      const combat = state.combat && {
        ...state.combat,
        movementLeft: { ...state.combat.movementLeft, [e.entity.id]: e.entity.speed },
      };
      return {
        ...state,
        players: { ...state.players, [e.player.id]: e.player },
        entities: { ...state.entities, [e.entity.id]: e.entity },
        combat,
      };
    }
    case 'moved': {
      const ent = state.entities[e.entityId];
      if (!ent) return state;
      const c = state.combat;
      const combat =
        c && e.cost > 0
          ? { ...c, movementLeft: { ...c.movementLeft, [ent.id]: (c.movementLeft[ent.id] ?? 0) - e.cost } }
          : c;
      return { ...state, entities: { ...state.entities, [ent.id]: { ...ent, pos: e.to } }, combat };
    }
    case 'frozenSet':
      return { ...state, frozen: e.frozen };
    case 'encounterStarted': {
      const entities = reposition(state.entities, e.placements);
      for (const m of e.monsters) entities[m.id] = m;
      return { ...state, activeMapId: e.mapId, entities, combat: e.combat };
    }
    case 'battleBegan':
      return state.combat ? { ...state, combat: { ...state.combat, phase: 'battle' } } : state;
    case 'phaseEnded':
      return state.combat
        ? {
            ...state,
            combat: { ...state.combat, side: e.side, round: e.round, movementLeft: e.movementLeft },
          }
        : state;
    case 'encounterEnded': {
      const kept = Object.fromEntries(
        Object.entries(state.entities).filter(([id]) => !e.removed.includes(id)),
      );
      return {
        ...state,
        activeMapId: e.mapId,
        entities: reposition(kept, e.placements),
        resolvedEncounters: [...state.resolvedEncounters, e.encounterId],
        combat: null,
      };
    }
    case 'doorSet':
      return { ...state, objects: { ...state.objects, [e.objectId]: { ...state.objects[e.objectId], open: e.open } } };
    case 'chestLooted': {
      const ent = state.entities[e.entityId];
      const objects = { ...state.objects, [e.objectId]: { ...state.objects[e.objectId], looted: true } };
      if (!ent) return { ...state, objects };
      const updated = { ...ent, inventory: addItems(ent.inventory, e.items) };
      return { ...state, objects, entities: { ...state.entities, [ent.id]: updated } };
    }
    case 'partyTraveled':
      return { ...state, activeMapId: e.mapId, entities: reposition(state.entities, e.placements) };
    case 'requestOpened':
      return { ...state, requests: [...state.requests, e.request] };
    case 'requestClosed':
      return { ...state, requests: state.requests.filter((r) => r.id !== e.requestId) };
    case 'chatSent': {
      const { type: _type, ...rest } = e;
      const chat = [...state.chat, { id: state.nextChatId, ...rest }].slice(-CHAT_LIMIT);
      return { ...state, chat, nextChatId: state.nextChatId + 1 };
    }
    case 'noted': {
      const { type: _type, ...rest } = e;
      const log = [...state.log, { id: state.nextNoteId, ...rest }].slice(-LOG_LIMIT);
      return { ...state, log, nextNoteId: state.nextNoteId + 1 };
    }
  }
}

function reposition(entities: Record<string, Entity>, placements: Record<string, Pos>): Record<string, Entity> {
  const out = { ...entities };
  for (const [id, pos] of Object.entries(placements)) {
    const ent = out[id];
    if (ent) out[id] = { ...ent, pos };
  }
  return out;
}
