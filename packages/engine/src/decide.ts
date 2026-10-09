import type { Actor, Command, Decision, Event } from './commands';
import { type Pos, isDir, posKey, samePos, step, DIRS } from './geometry';
import { type GameMap, inBounds, isWalkableTile } from './map';
import { type Combat, type Entity, type SessionState, activeMap, entityAt, sideOf } from './state';

export const PC_SPEED = 6;
export const PC_VISION = 8;
const DEFAULT_COLOR = '#d94f4f';

const ok = (...events: Event[]): Decision => ({ ok: true, events });
const reject = (reason: string, quiet = false): Decision => ({ ok: false, reason, quiet });

export function decide(state: SessionState, actor: Actor, cmd: Command): Decision {
  switch (cmd.type) {
    case 'join':
      return decideJoin(state, actor, cmd);
    case 'move':
      return decideMove(state, actor, cmd);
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
    default:
      return reject('Unknown command');
  }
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
  if (!isWalkableTile(map, to)) return reject('Blocked', true);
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
  const free = (p: Pos) => isWalkableTile(map, p) && !occupied.has(posKey(p));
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
