import type { IncomingMessage } from 'node:http';
import { networkInterfaces } from 'node:os';

export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
}

function isLoopback(addr: string): boolean {
  return addr === '127.0.0.1' || addr === '::1';
}

/**
 * The real client address. Requests normally arrive through Vite's proxy (configured with `xfwd`),
 * which appends the address it saw to X-Forwarded-For; take the last entry so a client
 * can't spoof it by sending its own header. The header is only honoured when the TCP peer is
 * the local proxy: the server listens on all interfaces, so a LAN client connecting to it
 * directly could otherwise claim to be 127.0.0.1 and be admitted as the DM.
 */
export function clientAddress(req: IncomingMessage): string {
  const peer = normalize(req.socket.remoteAddress ?? '');
  if (!isLoopback(peer)) return peer;
  const header = req.headers['x-forwarded-for'];
  const forwarded = (Array.isArray(header) ? header.join(',') : (header ?? ''))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return normalize(forwarded.at(-1) ?? peer);
}

function normalize(addr: string): string {
  return addr.startsWith('::ffff:') ? addr.slice(7) : addr;
}

/**
 * Hosting (creating or taking over a session as DM) is limited to the machine running the
 * server. Hobby-grade trust model for a LAN; set D8D_ALLOW_REMOTE_DM=1 to disable.
 */
export function isHostRequest(req: IncomingMessage): boolean {
  if (process.env.D8D_ALLOW_REMOTE_DM === '1') return true;
  const addr = clientAddress(req);
  return addr === '127.0.0.1' || addr === '::1' || lanAddresses().includes(addr);
}
