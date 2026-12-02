import type { IncomingMessage } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { clientAddress, isHostRequest } from './host';

const req = (remoteAddress: string, forwarded?: string) =>
  ({
    socket: { remoteAddress },
    headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded },
  }) as unknown as IncomingMessage;

describe('host authorization', () => {
  afterEach(() => {
    delete process.env.D8D_ALLOW_REMOTE_DM;
  });

  it('a LAN client connecting directly cannot claim to be the host via X-Forwarded-For', () => {
    const r = req('192.168.1.50', '127.0.0.1');
    expect(clientAddress(r)).toBe('192.168.1.50');
    expect(isHostRequest(r)).toBe(false);
    expect(isHostRequest(req('::ffff:192.168.1.50', '::1'))).toBe(false);
  });

  it('through the local proxy, the forwarded address decides (last entry wins)', () => {
    expect(isHostRequest(req('127.0.0.1', '127.0.0.1'))).toBe(true);
    expect(isHostRequest(req('::ffff:127.0.0.1', '192.168.1.50'))).toBe(false);
    expect(isHostRequest(req('127.0.0.1', '127.0.0.1, 192.168.1.50'))).toBe(false);
  });

  it('a direct local connection is the host', () => {
    expect(isHostRequest(req('127.0.0.1'))).toBe(true);
    expect(isHostRequest(req('::1'))).toBe(true);
  });
});
