import { describe, expect, it } from 'vitest';
import { type Actor, apply, buildView, dehydrate, rehydrate } from './index';
import { DM, alice, bob, campaign, reason, run, walkAliceToTrigger, withParty } from './testing';

const carol: Actor = { role: 'player', playerId: 'carol' };

function withThree() {
  return run(withParty(), carol, { type: 'join', playerId: 'carol', name: 'Carol', color: '#d9a84f' });
}

const chatFor = (s: ReturnType<typeof withThree>, viewer: Actor) =>
  buildView(s, viewer, new Set()).view.chat.map((l) => l.text);

describe('chat', () => {
  it('a group message is seen by everyone, with sender info', () => {
    const s = run(withThree(), alice, { type: 'chat', to: 'all', text: '  hello  ' });
    for (const v of [DM, alice, bob, carol]) expect(chatFor(s, v)).toEqual(['hello']);
    expect(s.chat[0]).toMatchObject({ from: alice, fromName: 'Alice', to: 'all', text: 'hello' });
  });

  it('a player whisper is seen only by sender and recipient, not the DM or a third player', () => {
    const s = run(withThree(), alice, { type: 'chat', to: { playerId: 'bob' }, text: 'psst' });
    expect(chatFor(s, alice)).toEqual(['psst']);
    expect(chatFor(s, bob)).toEqual(['psst']);
    expect(chatFor(s, DM)).toEqual([]);
    expect(chatFor(s, carol)).toEqual([]);
  });

  it('player → DM and DM → player whispers', () => {
    let s = run(withThree(), alice, { type: 'chat', to: 'dm', text: 'to dm' });
    s = run(s, DM, { type: 'chat', to: { playerId: 'bob' }, text: 'to bob' });
    expect(chatFor(s, DM)).toEqual(['to dm', 'to bob']);
    expect(chatFor(s, alice)).toEqual(['to dm']);
    expect(chatFor(s, bob)).toEqual(['to bob']);
    expect(chatFor(s, carol)).toEqual([]);
    expect(s.chat[1]).toMatchObject({ from: DM, fromName: 'DM' });
  });

  it('the DM can message the group', () => {
    const s = run(withThree(), DM, { type: 'chat', to: 'all', text: 'welcome' });
    for (const v of [DM, alice, bob, carol]) expect(chatFor(s, v)).toEqual(['welcome']);
  });

  it('rejects bad messages and recipients', () => {
    const s = withParty();
    expect(reason(s, alice, { type: 'chat', to: 'all', text: '   ' })).not.toBeNull();
    expect(reason(s, alice, { type: 'chat', to: 'all', text: 'x'.repeat(501) })).not.toBeNull();
    expect(reason(s, alice, { type: 'chat', to: 'all', text: 'x'.repeat(500) })).toBeNull();
    expect(reason(s, alice, { type: 'chat', to: { playerId: 'alice' }, text: 'me' })).not.toBeNull();
    expect(reason(s, alice, { type: 'chat', to: { playerId: 'nobody' }, text: 'hi' })).not.toBeNull();
    expect(reason(s, alice, { type: 'chat', to: { playerId: 'constructor' }, text: 'hi' })).not.toBeNull();
    expect(reason(s, DM, { type: 'chat', to: 'dm', text: 'me' })).not.toBeNull();
    expect(reason(s, DM, { type: 'chat', to: { playerId: 'nobody' }, text: 'hi' })).not.toBeNull();
    expect(reason(s, carol, { type: 'chat', to: 'all', text: 'hi' })).not.toBeNull(); // not in session
    for (const id of ['constructor', 'toString', '__proto__']) {
      expect(reason(s, { role: 'player', playerId: id }, { type: 'chat', to: 'all', text: 'hi' })).toMatch(/not in/);
    }
  });

  it('works while frozen and during an encounter, changing nothing else', () => {
    let s = run(withParty(), DM, { type: 'setFrozen', frozen: true });
    const before = { ...s, chat: [], nextChatId: 1 };
    s = run(s, alice, { type: 'chat', to: 'all', text: 'frozen hi' });
    expect({ ...s, chat: [], nextChatId: 1 }).toEqual(before);
    expect(s.chat).toHaveLength(1);

    const fight = walkAliceToTrigger(withParty());
    expect(fight.combat).not.toBeNull();
    const talked = run(fight, bob, { type: 'chat', to: 'all', text: 'help' });
    expect({ ...talked, chat: [], nextChatId: 1 }).toEqual({ ...fight, chat: [], nextChatId: 1 });
  });

  it('survives dehydrate/rehydrate, and an older save without chat still loads', () => {
    const s = run(withParty(), alice, { type: 'chat', to: 'all', text: 'kept' });
    expect(rehydrate(campaign, JSON.parse(JSON.stringify(dehydrate(s))))).toEqual(s);

    const old: Record<string, unknown> = JSON.parse(JSON.stringify(dehydrate(withParty())));
    delete old.chat;
    delete old.nextChatId;
    const loaded = rehydrate(campaign, old as unknown as ReturnType<typeof dehydrate>);
    expect(loaded.chat).toEqual([]);
    expect(loaded.nextChatId).toBe(1);
    const next = run(loaded, alice, { type: 'chat', to: 'all', text: 'works' });
    expect(next.chat.map((l) => l.id)).toEqual([1]);
  });

  it('apply is a plain append', () => {
    const s = apply(withParty(), { type: 'chatSent', from: DM, fromName: 'DM', to: 'all', text: 'x' });
    expect(s.chat).toEqual([{ id: 1, from: DM, fromName: 'DM', to: 'all', text: 'x' }]);
  });
});
