import type { ChatLine } from '@d8d/engine';
import { describe, expect, it } from 'vitest';
import { chatTag } from './chatTag';

const names = { p1: 'Alice', p2: 'Bob' };
const player = (id: string) => ({ role: 'player' as const, playerId: id });
const line = (over: Partial<ChatLine>): ChatLine => ({
  id: 1,
  from: player('p1'),
  fromName: 'Alice',
  to: 'all',
  text: 'hi',
  ...over,
});

describe('chatTag', () => {
  it('has no tag for a group message', () => {
    expect(chatTag(line({}), { role: 'player', playerId: 'p2' }, names)).toBeNull();
  });

  it('labels a whisper you sent to a player', () => {
    expect(chatTag(line({ to: { playerId: 'p2' } }), { role: 'player', playerId: 'p1' }, names)).toBe('whisper to Bob');
  });

  it('labels a whisper you sent to the DM', () => {
    expect(chatTag(line({ to: 'dm' }), { role: 'player', playerId: 'p1' }, names)).toBe('whisper to DM');
  });

  it('labels a whisper you received as a player', () => {
    expect(chatTag(line({ from: { role: 'dm' }, fromName: 'DM', to: { playerId: 'p2' } }), { role: 'player', playerId: 'p2' }, names)).toBe(
      'whisper to you',
    );
  });

  it('labels a whisper you received as the DM', () => {
    expect(chatTag(line({ to: 'dm' }), { role: 'dm', playerId: 'dm' }, names)).toBe('whisper to you');
  });
});
