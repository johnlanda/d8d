import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { sampleCampaign } from '@d8d/content';
import type { Actor, ClientMsg, ServerMsg } from '@d8d/engine';
import { type WebSocket, WebSocketServer } from 'ws';
import { Room } from './room';

const PORT = Number(process.env.PORT ?? 3001);
const rooms = new Map<string, Room>();

function newRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O to avoid confusion with 1/0
  for (;;) {
    const code = Array.from({ length: 4 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    if (!rooms.has(code)) return code;
  }
}

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
}

function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

const http = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
  res.writeHead(404).end();
});

const wss = new WebSocketServer({ server: http, path: '/ws' });

wss.on('connection', (ws, req) => {
  // The browser connects through Vite's proxy, so the Host header carries the port players should use.
  const port = req.headers.host?.split(':')[1] ?? '5173';
  const joinUrls = lanAddresses().map((ip) => `http://${ip}:${port}`);
  let bound: { room: Room; actor: Actor } | null = null;

  const welcome = (room: Room, actor: Actor, token: string) =>
    send(ws, {
      t: 'welcome',
      code: room.code,
      role: actor.role,
      token,
      playerId: actor.role === 'player' ? actor.playerId : null,
      joinUrls,
    });

  ws.on('message', (raw) => {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(String(raw)) as ClientMsg;
    } catch {
      send(ws, { t: 'error', message: 'Malformed message', fatal: false });
      return;
    }

    try {
      if (bound) {
        if (msg.t !== 'cmd' || (msg.cmd as { type?: string })?.type === 'join') {
          send(ws, { t: 'error', message: 'Already in a session', fatal: false });
          return;
        }
        const result = bound.room.dispatch(bound.actor, msg.cmd);
        if (!result.ok) send(ws, { t: 'rejected', reason: result.reason, quiet: result.quiet });
        return;
      }

      switch (msg.t) {
        case 'create': {
          const room = new Room(newRoomCode(), sampleCampaign);
          rooms.set(room.code, room);
          const actor: Actor = { role: 'dm' };
          bound = { room, actor };
          welcome(room, actor, room.dmToken);
          room.attach(ws, actor);
          console.log(`[${room.code}] created`);
          return;
        }
        case 'join': {
          const room = rooms.get(String(msg.code).toUpperCase().trim());
          if (!room) {
            send(ws, { t: 'error', message: 'No session with that code', fatal: true });
            return;
          }
          const playerId = randomUUID();
          const actor: Actor = { role: 'player', playerId };
          const result = room.dispatch(actor, { type: 'join', playerId, name: msg.name, color: msg.color });
          if (!result.ok) {
            send(ws, { t: 'error', message: result.reason, fatal: true });
            return;
          }
          bound = { room, actor };
          welcome(room, actor, room.issueToken(actor));
          room.attach(ws, actor);
          return;
        }
        case 'resume': {
          const room = rooms.get(String(msg.code).toUpperCase());
          const actor = room?.actorForToken(String(msg.token));
          if (!room || !actor) {
            send(ws, { t: 'error', message: 'That session has ended', fatal: true });
            return;
          }
          bound = { room, actor };
          welcome(room, actor, String(msg.token));
          room.attach(ws, actor);
          return;
        }
        default:
          send(ws, { t: 'error', message: 'Join or create a session first', fatal: false });
      }
    } catch (err) {
      console.error(err);
      send(ws, { t: 'error', message: 'Server error', fatal: false });
    }
  });

  ws.on('close', () => bound?.room.detach(ws));
});

http.listen(PORT, () => {
  console.log(`d8d server listening on :${PORT} (WebSocket at /ws)`);
  for (const ip of lanAddresses()) console.log(`  players on your network: http://${ip}:5173`);
});
