import type { Audience, ChatLine, ClientView, Note, PendingRequest, ViewObject } from '@d8d/engine';
import { useEffect, useRef, useState } from 'react';
import { net, useNet } from './net';

function modeLabel(view: ClientView): string {
  const c = view.combat;
  if (!c) return view.frozen ? 'Exploring · frozen' : 'Exploring';
  if (c.phase === 'deploy') return 'Battle · deployment';
  return `Battle · round ${c.round} · ${c.side} phase`;
}

export function Sidebar() {
  const { session, view, notice, online, selectedId, selectedObjectId } = useNet();
  if (!session || !view) return null;
  const isDm = session.role === 'dm';
  const c = view.combat;
  const you = view.entities.find((e) => e.id === view.youEntityId);
  const selected = view.entities.find((e) => e.id === selectedId);
  const selectedObject = view.objects.find((o) => o.id === selectedObjectId);

  return (
    <aside className="sidebar">
      <header>
        <h1 className="logo small">d8d</h1>
        <div className="code" title="Session code">
          {session.code}
        </div>
      </header>

      <section className={`mode ${c ? 'combat' : ''}`}>
        <div className="label">{view.map.name}</div>
        <div>{modeLabel(view)}</div>
      </section>

      {isDm && (
        <section>
          <h2>DM controls</h2>
          <div className="buttons">
            <button className="btn" onClick={() => net.send({ type: 'setFrozen', frozen: !view.frozen })}>
              {view.frozen ? 'Unfreeze' : 'Freeze'} players
            </button>
            {c?.phase === 'deploy' && (
              <button className="btn" onClick={() => net.send({ type: 'beginBattle' })}>
                Begin battle
              </button>
            )}
            {c?.phase === 'battle' && (
              <button className="btn" onClick={() => net.send({ type: 'endPhase' })}>
                End {c.side} phase
              </button>
            )}
            {c && (
              <button className="btn danger" onClick={() => net.send({ type: 'endEncounter' })}>
                End encounter
              </button>
            )}
          </div>
          <p className="muted">
            {selected
              ? `Arrow keys move ${selected.name}.`
              : 'Click a token to select it, then use arrow keys / WASD.'}
          </p>
          {session.joinUrls.length > 0 && (
            <p className="muted">
              Players open {session.joinUrls.map((u) => <code key={u}>{u}</code>)} and enter <b>{session.code}</b>.
            </p>
          )}
        </section>
      )}

      {isDm && view.requests.length > 0 && <Inbox requests={view.requests} />}
      {isDm && selectedObject && <ObjectDetail obj={selectedObject} />}

      {!isDm && you && (
        <section>
          <h2>{you.name}</h2>
          {c?.phase === 'battle' ? (
            <p>
              Movement left: <b>{c.movementLeft[you.id] ?? 0}</b> / {you.speed}
            </p>
          ) : c?.phase === 'deploy' ? (
            <p className="muted">Arrange yourself in the blue deployment zone.</p>
          ) : (
            <p className="muted">Arrow keys / WASD to move. E / Space to use what's in front of you.</p>
          )}
          {view.requests.map((r) => (
            <p key={r.id} className="waiting">
              Waiting for the DM… ({r.label.replace(`${you.name} wants to `, '')})
            </p>
          ))}
          <h2 className="sub">Pack</h2>
          {you.inventory?.length ? (
            <ul className="pack">
              {you.inventory.map((i) => (
                <li key={i.name}>
                  <span>{i.name}</span>
                  {i.qty > 1 && <span className="muted">×{i.qty}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Empty.</p>
          )}
        </section>
      )}

      <section>
        <h2>On the map</h2>
        {!isDm && <p className="muted presence-line">DM {online.includes('dm') ? 'connected' : 'away'}</p>}
        <ul className="roster">
          {view.entities.map((e) => (
            <li key={e.id}>
              <button
                className={`roster-item ${e.id === selectedId ? 'on' : ''}`}
                disabled={!isDm}
                onClick={() => net.select(e.id)}
              >
                <span className="dot" style={{ background: e.color }} />
                {e.name}
                {e.ownerId && (
                  <span
                    className={`presence ${online.includes(e.ownerId) ? 'on' : ''}`}
                    title={online.includes(e.ownerId) ? 'connected' : 'away'}
                  />
                )}
                {c?.phase === 'battle' && <span className="muted"> · {c.movementLeft[e.id] ?? 0} mv</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <Chat view={view} />

      <Log notes={view.log} isDm={isDm} names={Object.fromEntries(view.players.map((p) => [p.id, p.name]))} />

      <footer>
        {notice && <p className="notice">{notice}</p>}
        <button className="btn ghost" onClick={() => net.leave()}>
          Leave session
        </button>
      </footer>
    </aside>
  );
}

function Inbox({ requests }: { requests: PendingRequest[] }) {
  return (
    <section className="inbox">
      <h2>Requests ({requests.length})</h2>
      {requests.map((r) => (
        <RequestItem key={r.id} request={r} />
      ))}
    </section>
  );
}

function RequestItem({ request }: { request: PendingRequest }) {
  const [note, setNote] = useState('');
  const resolve = (approve: boolean) => net.send({ type: 'resolveRequest', requestId: request.id, approve, note });
  return (
    <div className="request">
      <p>{request.label}</p>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note to the player" maxLength={280} />
      <div className="row">
        <button className="btn" onClick={() => resolve(true)}>
          Allow
        </button>
        <button className="btn danger" onClick={() => resolve(false)}>
          Deny
        </button>
      </div>
    </div>
  );
}

const MODE_LABEL = { auto: 'Auto', check: 'Check', ask: 'Ask DM' } as const;

function ObjectDetail({ obj }: { obj: ViewObject }) {
  const d = obj.detail;
  const state = obj.kind === 'door' ? (obj.open ? 'open' : 'closed') : obj.kind === 'chest' ? (obj.looted ? 'looted' : 'unopened') : null;
  return (
    <section className="object-detail">
      <h2>{obj.name}</h2>
      <p className="muted">
        {obj.kind}
        {state && ` · ${state}`}
        {d && ` · ${MODE_LABEL[d.mode]}`}
        {d?.check && ` (DC ${d.check.dc} ${d.check.ability})`}
      </p>
      {d?.text && <p className="quote">{d.text}</p>}
      {d?.loot && <p>Contains: {d.loot.map((i) => (i.qty > 1 ? `${i.qty} ${i.name}` : i.name)).join(', ')}</p>}
      {d?.link && <p>Leads to: {d.link.mapId}</p>}
      {(obj.kind === 'door' || obj.kind === 'link') && (
        <button className="btn" onClick={() => net.interact(null, obj.pos)}>
          {obj.kind === 'door' ? (obj.open ? 'Close door' : 'Open door') : 'Send the party through'}
        </button>
      )}
    </section>
  );
}

/** Recipient picker value: 'all', 'dm' or `p:<playerId>`. */
function parseTarget(v: string): Audience {
  return v === 'all' || v === 'dm' ? v : { playerId: v.slice(2) };
}

function chatTag(line: ChatLine, view: ClientView, names: Record<string, string>): string | null {
  if (line.to === 'all') return null;
  const mine =
    view.role === 'dm' ? line.from.role === 'dm' : line.from.role === 'player' && line.from.playerId === view.playerId;
  if (!mine) return `whisper from ${line.fromName}`;
  return `whisper to ${line.to === 'dm' ? 'DM' : (names[line.to.playerId] ?? 'player')}`;
}

function Chat({ view }: { view: ClientView }) {
  const [target, setTarget] = useState('all');
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const names = Object.fromEntries(view.players.map((p) => [p.id, p.name]));
  const others = view.players.filter((p) => p.id !== view.playerId);
  const value = target === 'all' || (target === 'dm' && view.role !== 'dm') || others.some((p) => `p:${p.id}` === target) ? target : 'all';

  // The view caps at 50 lines, so the length stops changing; the newest id always does.
  const lastChatId = view.chat.at(-1)?.id ?? 0;
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastChatId]);

  const send = () => {
    if (!text.trim()) return;
    // Keep the draft if the socket is down (reconnecting); net.send drops the command in that case.
    if (!net.send({ type: 'chat', to: parseTarget(value), text })) {
      net.notify('Not connected — your message was not sent');
      return;
    }
    setText('');
    inputRef.current?.focus();
  };

  return (
    <section className="chat">
      <h2>Chat</h2>
      <ol className="chat-lines" ref={listRef}>
        {view.chat.map((l) => {
          const tag = chatTag(l, view, names);
          return (
            <li key={l.id} className={tag ? 'whisper' : ''}>
              <b>{l.fromName}</b>
              {tag && <span className="muted"> ({tag})</span>}: {l.text}
            </li>
          );
        })}
      </ol>
      <select value={value} onChange={(e) => setTarget(e.target.value)} aria-label="Send to">
        <option value="all">Everyone</option>
        {view.role !== 'dm' && <option value="dm">DM</option>}
        {others.map((p) => (
          <option key={p.id} value={`p:${p.id}`}>
            {p.name}
          </option>
        ))}
      </select>
      <input
        ref={inputRef}
        value={text}
        maxLength={500}
        placeholder="Say something…"
        aria-label="Chat message"
        onChange={(e) => setText(e.target.value)}
        // Keep game keys (WASD, arrows, E, Space, Enter) from reaching the Phaser listeners on window.
        onKeyDown={(e) => {
          e.stopPropagation();
          // Enter that confirms an IME composition (Japanese, Chinese…) must not send the draft.
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            send();
          }
        }}
        // keyup is deliberately NOT stopped: if a movement key was held before focusing here, Phaser
        // must still see its release, or the key stays "down" and the sprite walks on leaving chat.
      />
    </section>
  );
}

function audienceTag(n: Note, names: Record<string, string>): string | null {
  if (n.audience === 'dm') return 'DM only';
  if (typeof n.audience === 'object') return `to ${names[n.audience.playerId] ?? 'player'}`;
  return null;
}

function Log({ notes, isDm, names }: { notes: Note[]; isDm: boolean; names: Record<string, string> }) {
  const recent = notes.slice(-8);
  if (recent.length === 0) return null;
  return (
    <section>
      <h2>Log</h2>
      <ol className="log">
        {recent.map((n) => {
          const tag = isDm ? audienceTag(n, names) : null;
          return (
            <li key={n.id} className={n.style}>
              {tag && <span className="muted">[{tag}] </span>}
              {n.title && <b>{n.title}: </b>}
              {n.text}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
