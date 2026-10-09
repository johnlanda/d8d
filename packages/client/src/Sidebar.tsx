import type { ClientView } from '@d8d/engine';
import { net, useNet } from './net';

function modeLabel(view: ClientView): string {
  const c = view.combat;
  if (!c) return view.frozen ? 'Exploring · frozen' : 'Exploring';
  if (c.phase === 'deploy') return 'Battle · deployment';
  return `Battle · round ${c.round} · ${c.side} phase`;
}

export function Sidebar() {
  const { session, view, notice, status, selectedId } = useNet();
  if (!session || !view) return null;
  const isDm = session.role === 'dm';
  const c = view.combat;
  const you = view.entities.find((e) => e.id === view.youEntityId);
  const selected = view.entities.find((e) => e.id === selectedId);

  return (
    <aside className="sidebar">
      <header>
        <h1 className="logo small">d8d</h1>
        <div className="code" title="Session code">
          {session.code}
        </div>
      </header>

      {status === 'reconnecting' && <p className="notice">Reconnecting…</p>}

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
            <p className="muted">Arrow keys / WASD to move.</p>
          )}
        </section>
      )}

      <section>
        <h2>On the map</h2>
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
                {c?.phase === 'battle' && <span className="muted"> · {c.movementLeft[e.id] ?? 0} mv</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <footer>
        {notice && <p className="notice">{notice}</p>}
        <button className="btn ghost" onClick={() => net.leave()}>
          Leave session
        </button>
      </footer>
    </aside>
  );
}
