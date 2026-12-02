import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { sampleCampaign } from '@d8d/content';
import type { Actor, ClientMsg, LobbyInfo, ServerMsg } from '@d8d/engine';
import { type WebSocket, WebSocketServer } from 'ws';
import { isHostRequest, lanAddresses } from './host';
import { RoomRegistry } from './registry';
import type { Room } from './room';
import { FileStore } from './store';

const PORT = Number(process.env.PORT ?? 3001);
const DATA_DIR = resolve(process.env.D8D_DATA_DIR ?? resolve(import.meta.dirname, '../../../data'));
const HEARTBEAT_MS = 15_000;
const IDLE_UNLOAD_MS = 10 * 60_000;

const store = new FileStore(DATA_DIR);
// The sample campaign is code-owned and rewritten on every start. Copy it to a new id to customize.
store.saveCampaign(sampleCampaign);
const registry = new RoomRegistry(store);

function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

const http = createServer((req, res) => {
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.url === '/health') return json(200, { ok: true });
  if (req.url === '/api/lobby' && req.method === 'GET') {
    const isHost = isHostRequest(req);
    const body: LobbyInfo = {
      isHost,
      campaigns: store.listCampaigns(),
      sessions: isHost ? registry.summaries() : [],
    };
    return json(200, body);
  }
  json(404, { error: 'not found' });
});

const wss = new WebSocketServer({ server: http, path: '/ws' });
const alive = new WeakMap<WebSocket, boolean>();

wss.on('connection', (ws, req) => {
  // The browser connects through Vite's proxy, so the Host header carries the port players should use.
  const port = req.headers.host?.split(':')[1] ?? '5173';
  const joinUrls = lanAddresses().map((ip) => `http://${ip}:${port}`);
  const isHost = isHostRequest(req);
  let bound: { room: Room; actor: Actor } | null = null;

  alive.set(ws, true);
  ws.on('pong', () => alive.set(ws, true));

  const enter = (room: Room, actor: Actor, token: string) => {
    bound = { room, actor };
    send(ws, {
      t: 'welcome',
      code: room.code,
      role: actor.role,
      token,
      playerId: actor.role === 'player' ? actor.playerId : null,
      joinUrls,
    });
    room.attach(ws, actor);
  };
  const fail = (message: string, fatal = true) => send(ws, { t: 'error', message, fatal });

  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw)) as ClientMsg;
    } catch {
      return fail('Malformed message', false);
    }

    try {
      if (bound) {
        if (msg.t !== 'cmd' || (msg.cmd as { type?: string })?.type === 'join') {
          return fail('Already in a session', false);
        }
        bound.room.handle(ws, msg.cmd, Number(msg.seq) || 0);
        return;
      }

      switch (msg.t) {
        case 'create': {
          if (!isHost) return fail('Only the computer running d8d can host');
          const room = registry.create(String(msg.campaignId));
          return enter(room, { role: 'dm' }, room.dmToken);
        }
        case 'host': {
          if (!isHost) return fail('Only the computer running d8d can host');
          const room = registry.get(msg.code);
          if (!room) return fail('No saved session with that code');
          return enter(room, { role: 'dm' }, room.dmToken);
        }
        case 'join': {
          const room = registry.get(msg.code);
          if (!room) return fail('No session with that code');
          const playerId = randomUUID();
          const actor: Actor = { role: 'player', playerId };
          const result = room.dispatch(actor, { type: 'join', playerId, name: msg.name, color: msg.color });
          if (!result.ok) return fail(result.reason);
          return enter(room, actor, room.issueToken(actor));
        }
        case 'resume': {
          const room = registry.get(msg.code);
          const actor = room?.actorForToken(String(msg.token));
          if (!room || !actor) return fail('That session has ended');
          return enter(room, actor, String(msg.token));
        }
        default:
          return fail('Join or create a session first', false);
      }
    } catch (err) {
      console.error(err);
      fail('Server error', false);
    }
  });

  ws.on('close', () => {
    const b = bound as { room: Room } | null;
    b?.room.detach(ws);
  });
});

// Drop connections that stop answering pings (laptop lid closed, Wi-Fi dropped) so presence stays honest.
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.get(ws)) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    ws.ping();
  }
}, HEARTBEAT_MS);

const evictor = setInterval(() => registry.evictIdle(IDLE_UNLOAD_MS), 60_000);

function shutdown(signal: string): void {
  console.log(`\n${signal}: saving sessions…`);
  clearInterval(heartbeat);
  clearInterval(evictor);
  registry.flushAll();
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

http.listen(PORT, () => {
  console.log(`d8d server listening on :${PORT} (WebSocket at /ws)`);
  console.log(`  data: ${DATA_DIR}`);
  for (const ip of lanAddresses()) console.log(`  players on your network: http://${ip}:5173`);
});
