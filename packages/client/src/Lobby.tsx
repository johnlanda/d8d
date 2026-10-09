import { type FormEvent, useState } from 'react';
import { loadSavedSession, net, useNet } from './net';

export const PARTY_COLORS = ['#d94f4f', '#4f8fd9', '#4fbf6a', '#d9b84f', '#a45fd9', '#d9884f', '#4fd9d0', '#e0e0e0'];

export function Lobby() {
  const { status, notice } = useNet();
  const saved = loadSavedSession();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [color, setColor] = useState(PARTY_COLORS[1]!);
  const busy = status === 'connecting' || status === 'reconnecting';

  const join = (e: FormEvent) => {
    e.preventDefault();
    net.connect({ t: 'join', code: code.trim().toUpperCase(), name: name.trim(), color });
  };

  return (
    <main className="lobby">
      <h1 className="logo">d8d</h1>
      <p className="tagline">an 8-bit table for your campaign</p>

      {saved && (
        <button
          className="btn wide"
          disabled={busy}
          onClick={() => net.connect({ t: 'resume', code: saved.code, token: saved.token })}
        >
          Rejoin {saved.code} as {saved.role === 'dm' ? 'DM' : 'player'}
        </button>
      )}

      <section className="card">
        <h2>Dungeon Master</h2>
        <p className="muted">Host a session on this computer. Players join with the code you get.</p>
        <button className="btn wide" disabled={busy} onClick={() => net.connect({ t: 'create' })}>
          Host a session
        </button>
      </section>

      <form className="card" onSubmit={join}>
        <h2>Player</h2>
        <label>
          Session code
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={4}
            placeholder="ABCD"
            className="code-input"
            required
          />
        </label>
        <label>
          Character name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Kira" required />
        </label>
        <div className="swatches" role="radiogroup" aria-label="Character color">
          {PARTY_COLORS.map((c) => (
            <button
              type="button"
              key={c}
              role="radio"
              aria-checked={c === color}
              aria-label={c}
              className={`swatch ${c === color ? 'on' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        <button className="btn wide" disabled={busy || code.length !== 4 || !name.trim()}>
          Join
        </button>
      </form>

      {busy && <p className="muted">Connecting…</p>}
      {notice && <p className="notice">{notice}</p>}
    </main>
  );
}
