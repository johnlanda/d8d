import type { IncomingMessage } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The set of local interfaces is fixed by the tests, never read from the machine.
const nets = vi.hoisted(() => ({ current: {} as Record<string, unknown[]> }));
vi.mock('node:os', () => ({ networkInterfaces: () => nets.current }));

import { clientAddress, isHostRequest } from './host';

const req = (remoteAddress: string, forwarded?: string) =>
  ({
    socket: { remoteAddress },
    headers: forwarded === undefined ? {} : { 'x-forwarded-for': forwarded },
  }) as unknown as IncomingMessage;

const iface = (address: string, internal = false) => ({
  address,
  family: 'IPv4',
  internal,
});

describe('host authorization', () => {
  let savedFlag: string | undefined;

  beforeEach(() => {
    savedFlag = process.env.D8D_ALLOW_REMOTE_DM;
    delete process.env.D8D_ALLOW_REMOTE_DM;
    nets.current = { lo0: [iface('127.0.0.1', true)], en0: [iface('10.0.0.5')] };
  });

  afterEach(() => {
    if (savedFlag === undefined) delete process.env.D8D_ALLOW_REMOTE_DM;
    else process.env.D8D_ALLOW_REMOTE_DM = savedFlag;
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

  it('with D8D_ALLOW_REMOTE_DM=1 a remote address is a host request', () => {
    const r = req('192.168.1.50');
    expect(isHostRequest(r)).toBe(false);
    process.env.D8D_ALLOW_REMOTE_DM = '1';
    expect(isHostRequest(r)).toBe(true);
  });

  it('an address owned by this machine is the host, another LAN address is not', () => {
    nets.current = { en0: [iface('192.168.1.50')] };
    expect(isHostRequest(req('127.0.0.1', '192.168.1.50'))).toBe(true);
    expect(isHostRequest(req('127.0.0.1', '192.168.1.51'))).toBe(false);
  });
});
