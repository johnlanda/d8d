import type { Actor, Command, Decision, Event, Rng } from './commands';
import { type Pos, isDir, posKey, samePos, step, DIRS } from './geometry';
import { type GameMap, type Interactable, inBounds, isWalkableTile } from './map';
import {
  type Audience,
  CHAT_MAX_LENGTH,
  type Combat,
  type Entity,
  type SessionState,
  activeMap,
  entityAt,
  isPassable,
  objectAt,
  sideOf,
} from './state';

export const PC_SPEED = 6;
export const PC_VISION = 8;
const DEFAULT_COLOR = '#d94f4f';

const ok = (...events: Event[]): Decision => ({ ok: true, events });
const reject = (reason: string, quiet = false): Decision => ({ ok: false, reason, quiet });

export function decide(state: SessionState, actor: Actor, cmd: Command, rng: Rng = Math.random): Decision {
  switch (cmd.type) {
    case 'join':
      return decideJoin(state, actor, cmd);
    case 'move':
      return decideMove(state, actor, cmd);
    case 'interact':
      return decideInteract(state, actor, cmd, rng);
    case 'resolveRequest':
      return decideResolve(state, actor, cmd);
    case 'setFrozen':
      if (actor.role !== 'dm') return reject('Only the DM can freeze the table');
      return ok({ type: 'frozenSet', frozen: Boolean(cmd.frozen) });
    case 'beginBattle':
      if (actor.role !== 'dm') return reject('Only the DM can start the battle');
      if (state.combat?.phase !== 'deploy') return reject('Not in deployment');
      return ok({ type: 'battleBegan' });
    case 'endPhase':
      return decideEndPhase(state, actor);
    case 'endEncounter':
      return decideEndEncounter(state, actor);
    case 'chat':
      return decideChat(state, actor, cmd);
    default:
      return reject('Unknown command');
  }
}

function decideChat(state: SessionState, actor: Actor, cmd: Extract<Command, { type: 'chat' }>): Decision {
  let fromName = 'DM';
  if (actor.role === 'player') {
    if (!Object.prototype.hasOwnProperty.call(state.players, actor.playerId)) {
      return reject('You are not in this session');
    }
    fromName = state.players[actor.playerId]!.name;
  }
  const text = typeof cmd.text === 'string' ? cmd.text.trim() : '';
  if (!text) return reject('Type a message first');
  if (text.length > CHAT_MAX_LENGTH) return reject(`Messages are limited to ${CHAT_MAX_LENGTH} characters`);

  const raw: unknown = cmd.to;
  let to: Audience;
  if (raw === 'all') to = 'all';
  else if (raw === 'dm') {
    if (actor.role === 'dm') return reject("You can't whisper to yourself");
    to = 'dm';
  } else if (typeof raw === 'object' && raw !== null && typeof (raw as { playerId?: unknown }).playerId === 'string') {
    const playerId = (raw as { playerId: string }).playerId;
    if (actor.role === 'player' && actor.playerId === playerId) return reject("You can't whisper to yourself");
    if (!Object.prototype.hasOwnProperty.call(state.players, playerId)) return reject('That player is not in the session');
    to = { playerId };
  } else return reject('Unknown recipient');

  return ok({ type: 'chatSent', from: actor, fromName, to, text });
}

function decideJoin(
  state: SessionState,
  actor: Actor,
  cmd: Extract<Command, { type: 'join' }>,
): Decision {
  if (actor.role !== 'player' || actor.playerId !== cmd.playerId) return reject('Not allowed');
  if (state.players[cmd.playerId]) return reject('Already joined');

  const map = activeMap(state);
  const pos = findFreeTile(map, occupiedKeys(state), state.combat ? map.deploy : map.spawns);
  if (!pos) return reject('No room on the map');

  const name = String(cmd.name ?? '').trim().slice(0, 24) || 'Adventurer';
  const color = /^#[0-9a-f]{6}$/i.test(String(cmd.color)) ? cmd.color : DEFAULT_COLOR;
  const entity: Entity = {
    id: `pc:${cmd.playerId}`,
    kind: 'pc',
    name,
    color,
    pos,
    speed: PC_SPEED,
    vision: PC_VISION,
    ownerId: cmd.playerId,
  };
  return ok({ type: 'playerJoined', player: { id: cmd.playerId, name }, entity });
}

function decideMove(
  state: SessionState,
  actor: Actor,
  cmd: Extract<Command, { type: 'move' }>,
): Decision {
  const e = state.entities[cmd.entityId];
  if (!e) return reject('No such token');
  if (!isDir(cmd.dir)) return reject('Bad direction');
  if (actor.role === 'player' && e.ownerId !== actor.playerId) return reject("That's not your character");
  if (actor.role === 'player' && state.frozen) return reject('The DM has frozen movement');

  const map = activeMap(state);
  const to = step(e.pos, cmd.dir);
  if (!isPassable(state, map, to)) return reject('Blocked', true);
  if (entityAt(state, to)) return reject('Occupied', true);

  const c = state.combat;
  if (!c) {
    const moved: Event = { type: 'moved', entityId: e.id, to, cost: 0 };
    const trigger =
      e.kind === 'pc'
        ? map.triggers.find(
            (t) => samePos(t.pos, to) && !state.resolvedEncounters.includes(t.encounterId),
          )
        : undefined;
    const started = trigger ? startEncounter(state, trigger.encounterId, { [e.id]: to }) : null;
    return started ? ok(moved, started) : ok(moved);
  }

  if (c.phase === 'deploy') {
    if (e.kind !== 'pc') return reject('Enemies are placed by the encounter');
    if (!map.deploy.some((p) => samePos(p, to))) return reject('Stay inside the deployment zone', true);
    return ok({ type: 'moved', entityId: e.id, to, cost: 0 });
  }

  if (sideOf(e) !== c.side) return reject(`It's the ${c.side} phase`);
  if ((c.movementLeft[e.id] ?? 0) < 1) return reject('No movement left this turn', true);
  return ok({ type: 'moved', entityId: e.id, to, cost: 1 });
}

function startEncounter(
  state: SessionState,
  encounterId: string,
  posOverrides: Record<string, Pos>,
): Event | null {
  const enc = state.campaign.encounters[encounterId];
  const battle = enc && state.campaign.maps[enc.battleMapId];
  if (!enc || !battle) return null;

  const pcs = Object.values(state.entities)
    .filter((e) => e.kind === 'pc')
    .sort((a, b) => a.id.localeCompare(b.id));

  const taken = new Set<string>();
  const placements: Record<string, Pos> = {};
  const returnPositions: Record<string, Pos> = {};
  for (const [i, pc] of pcs.entries()) {
    const preferred = battle.deploy[i];
    const pos =
      preferred && !taken.has(posKey(preferred))
        ? preferred
        : findFreeTile(battle, taken, battle.deploy);
    if (!pos) continue;
    taken.add(posKey(pos));
    placements[pc.id] = pos;
    returnPositions[pc.id] = posOverrides[pc.id] ?? pc.pos;
  }

  const monsters: Entity[] = [];
  for (const [i, m] of enc.monsters.entries()) {
    const preferred = battle.enemySpawns[i];
    const pos =
      preferred && !taken.has(posKey(preferred))
        ? preferred
        : findFreeTile(battle, taken, battle.enemySpawns);
    if (!pos) continue;
    taken.add(posKey(pos));
    monsters.push({
      id: `${enc.id}:${i}`,
      kind: 'monster',
      name: m.name,
      color: m.color,
      pos,
      speed: m.speed,
      vision: PC_VISION,
    });
  }

  const movementLeft: Record<string, number> = {};
  for (const e of [...pcs, ...monsters]) movementLeft[e.id] = e.speed;

  const combat: Combat = {
    encounterId,
    phase: 'deploy',
    side: 'players',
    round: 1,
    movementLeft,
    returnMapId: state.activeMapId,
    returnPositions,
  };
  return { type: 'encounterStarted', mapId: battle.id, placements, monsters, combat };
}

function decideEndPhase(state: SessionState, actor: Actor): Decision {
  if (actor.role !== 'dm') return reject('Only the DM can end a phase');
  const c = state.combat;
  if (c?.phase !== 'battle') return reject('Not in battle');
  const side = c.side === 'players' ? 'enemies' : 'players';
  const round = side === 'players' ? c.round + 1 : c.round;
  const movementLeft: Record<string, number> = {};
  for (const e of Object.values(state.entities)) movementLeft[e.id] = e.speed;
  return ok({ type: 'phaseEnded', side, round, movementLeft });
}

function decideEndEncounter(state: SessionState, actor: Actor): Decision {
  if (actor.role !== 'dm') return reject('Only the DM can end the encounter');
  const c = state.combat;
  if (!c) return reject('No encounter in progress');
  const returnMap = state.campaign.maps[c.returnMapId];
  if (!returnMap) return reject('Return map missing');

  const entities = Object.values(state.entities);
  const removed = entities.filter((e) => e.kind !== 'pc').map((e) => e.id);
  const taken = new Set<string>();
  const placements: Record<string, Pos> = {};
  for (const pc of entities.filter((e) => e.kind === 'pc')) {
    const back = c.returnPositions[pc.id];
    const pos = back && !taken.has(posKey(back)) ? back : findFreeTile(returnMap, taken, returnMap.spawns);
    if (!pos) continue;
    taken.add(posKey(pos));
    placements[pc.id] = pos;
  }
  return ok({ type: 'encounterEnded', encounterId: c.encounterId, mapId: returnMap.id, placements, removed });
}

function occupiedKeys(state: SessionState): Set<string> {
  return new Set(Object.values(state.entities).map((e) => posKey(e.pos)));
}

/** First free walkable candidate, else breadth-first search outward from the first candidate. */
export function findFreeTile(
  map: GameMap,
  occupied: ReadonlySet<string>,
  candidates: readonly Pos[],
): Pos | undefined {
  const free = (p: Pos) => isWalkableTile(map, p) && !occupied.has(posKey(p)) && !objectAt(map, p);
  const direct = candidates.find(free);
  if (direct) return direct;

  const start = candidates[0] ?? { x: Math.floor(map.width / 2), y: Math.floor(map.height / 2) };
  const seen = new Set<string>([posKey(start)]);
  const queue: Pos[] = [start];
  for (let p = queue.shift(); p; p = queue.shift()) {
    if (free(p)) return p;
    for (const d of DIRS) {
      const n = step(p, d);
      if (inBounds(map, n) && !seen.has(posKey(n))) {
        seen.add(posKey(n));
        queue.push(n);
      }
    }
  }
  return undefined;
}

// ── interactions ─────────────────────────────────────────────

const VERB: Record<Interactable['kind'], string> = { door: 'open', chest: 'open', sign: 'read', link: 'take' };

const note = (audience: Audience, text: string, style: 'log' | 'dialog' = 'log', title?: string): Event => ({
  type: 'noted',
  audience,
  style,
  text,
  ...(title ? { title } : {}),
});

/** Where a private message for this character goes: its player, or the DM for NPCs. */
const audienceFor = (ent: Entity | undefined): Audience => (ent?.ownerId ? { playerId: ent.ownerId } : 'dm');

function decideInteract(
  state: SessionState,
  actor: Actor,
  cmd: Extract<Command, { type: 'interact' }>,
  rng: Rng,
): Decision {
  const map = activeMap(state);
  const obj = cmd.target && objectAt(map, cmd.target);
  if (!obj) return reject('Nothing to interact with there', true);

  let ent: Entity | undefined;
  if (cmd.entityId) {
    ent = state.entities[cmd.entityId];
    if (!ent) return reject('No such token');
    if (actor.role === 'player' && ent.ownerId !== actor.playerId) return reject("That's not your character");
    if (Math.abs(ent.pos.x - obj.pos.x) + Math.abs(ent.pos.y - obj.pos.y) > 1) return reject('Too far away', true);
  } else if (actor.role !== 'dm') {
    return reject('Pick a character');
  }
  if (actor.role === 'player' && state.frozen) return reject('The DM has frozen the table');

  const c = state.combat;
  if (c?.phase === 'deploy') return reject('Not during deployment');
  if (c && obj.kind === 'link') return reject("You can't leave in the middle of a battle");
  if (c?.phase === 'battle' && ent && sideOf(ent) !== c.side) return reject(`It's the ${c.side} phase`);

  const st = state.objects[obj.id] ?? {};
  if (obj.kind === 'door' && st.open) {
    return ok({ type: 'doorSet', objectId: obj.id, open: false }, note('all', `${ent?.name ?? 'The DM'} closes the ${obj.name}.`));
  }
  if (obj.kind === 'chest' && st.looted) {
    return ok(note(actor.role === 'dm' ? 'dm' : audienceFor(ent), `The ${obj.name} is empty.`, 'dialog', obj.name));
  }
  if (!ent && (obj.kind === 'chest' || obj.kind === 'sign')) return reject('Select a character to do that');

  if (actor.role === 'dm') return ok(...effects(state, obj, ent));
  const who = ent!.name;

  switch (obj.mode) {
    case 'auto':
      return ok(...effects(state, obj, ent));
    case 'check': {
      const { ability, dc } = obj.check ?? { ability: 'STR', dc: 10 };
      const roll = 1 + Math.floor(rng() * 20);
      const success = roll >= dc;
      const rolled = note('all', `${who} tries to ${VERB[obj.kind]} the ${obj.name}: d20 ${roll} vs DC ${dc} ${ability} (${success ? 'success' : 'failure'})`);
      if (success) return ok(rolled, ...effects(state, obj, ent));
      return ok(rolled, note(audienceFor(ent), failureText(obj), 'dialog', obj.name));
    }
    case 'ask': {
      const id = `${obj.id}@${ent!.id}`;
      if (state.requests.some((r) => r.id === id)) return reject('Already waiting for the DM');
      const label = `${who} wants to ${VERB[obj.kind]} the ${obj.name}`;
      return ok({ type: 'requestOpened', request: { id, playerId: ent!.ownerId ?? null, entityId: ent!.id, objectId: obj.id, label } });
    }
  }
}

function failureText(obj: Interactable): string {
  switch (obj.kind) {
    case 'door':
    case 'chest':
      return "It won't budge.";
    case 'sign':
      return "You can't make sense of it.";
    case 'link':
      return "You can't find a way through.";
  }
}

/** What happens when an interaction succeeds. */
function effects(state: SessionState, obj: Interactable, ent: Entity | undefined): Event[] {
  const who = ent?.name ?? 'The DM';
  switch (obj.kind) {
    case 'door':
      return [{ type: 'doorSet', objectId: obj.id, open: true }, note('all', `${who} opens the ${obj.name}.`)];
    case 'chest': {
      if (!ent) return [];
      const items = obj.loot ?? [];
      const list = items.length ? items.map((i) => (i.qty > 1 ? `${i.qty} ${i.name}` : i.name)).join(', ') : 'nothing';
      return [
        { type: 'chestLooted', objectId: obj.id, entityId: ent.id, items },
        note('all', `${who} opens the ${obj.name} and finds ${list}.`),
        note(audienceFor(ent), `You found: ${list}.`, 'dialog', obj.name),
      ];
    }
    case 'sign':
      return [
        note('all', `${who} reads the ${obj.name}.`),
        note(audienceFor(ent), obj.text ?? '...', 'dialog', obj.name),
      ];
    case 'link': {
      const target = obj.link && state.campaign.maps[obj.link.mapId];
      if (!obj.link || !target) return [note('dm', `The ${obj.name} leads nowhere (map missing).`)];
      const taken = new Set<string>();
      const placements: Record<string, Pos> = {};
      const pcs = Object.values(state.entities)
        .filter((e) => e.kind === 'pc')
        .sort((a, b) => (a.id === ent?.id ? -1 : b.id === ent?.id ? 1 : a.id.localeCompare(b.id)));
      for (const pc of pcs) {
        const pos = findFreeTile(target, taken, [obj.link.to]);
        if (!pos) continue;
        taken.add(posKey(pos));
        placements[pc.id] = pos;
      }
      return [
        { type: 'partyTraveled', mapId: target.id, placements },
        note('all', `${who} leads the party to ${target.name}.`),
      ];
    }
  }
}

function decideResolve(
  state: SessionState,
  actor: Actor,
  cmd: Extract<Command, { type: 'resolveRequest' }>,
): Decision {
  if (actor.role !== 'dm') return reject('Only the DM can answer requests');
  const req = state.requests.find((r) => r.id === cmd.requestId);
  if (!req) return reject('That request is gone');
  const closed: Event = { type: 'requestClosed', requestId: req.id };
  const ent = state.entities[req.entityId];
  const to = audienceFor(ent);
  const dmNote = String(cmd.note ?? '').trim().slice(0, 280);

  if (!cmd.approve) {
    return ok(closed, note(to, dmNote ? `The DM says no: ${dmNote}` : 'The DM says no.', 'dialog'), note('dm', `Denied: ${req.label}`));
  }

  const obj = activeMap(state).objects.find((o) => o.id === req.objectId);
  if (!obj || !ent) return ok(closed, note('dm', `Approved, but it no longer applies: ${req.label}`));
  const extra = dmNote ? [note(to, dmNote, 'dialog', 'The DM')] : [];
  const st = state.objects[obj.id] ?? {};
  const alreadyDone = (obj.kind === 'door' && st.open) || (obj.kind === 'chest' && st.looted);
  return ok(closed, ...extra, ...(alreadyDone ? [] : effects(state, obj, ent)));
}
