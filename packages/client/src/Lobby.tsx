import type { LobbyInfo } from '@d8d/engine';
import { type FormEvent, useEffect, useState } from 'react';
import { loadSavedSession, net, useNet } from './net';

export const PARTY_COLORS = ['#d94f4f', '#4f8fd9', '#4fbf6a', '#d9b84f', '#a45fd9', '#d9884f', '#4fd9d0', '#e0e0e0'];

function timeAgo(iso: string): string {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function useLobby(): LobbyInfo | null {
  const [info, setInfo] = useState<LobbyInfo | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/lobby')
      .then((r) => r.json() as Promise<LobbyInfo>)
      .then((data) => !cancelled && setInfo(data))
      .catch(() => !cancelled && setInfo({ isHost: false, campaigns: [], sessions: [] }));
    return () => {
      cancelled = true;
    };
  }, []);
  return info;
}

export function Lobby() {
  const { status, notice } = useNet();
  const lobby = useLobby();
  const saved = loadSavedSession();
  const [campaignId, setCampaignId] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [color, setColor] = useState(PARTY_COLORS[1]!);
  const busy = status === 'connecting' || status === 'reconnecting';
  const chosenCampaign = campaignId || lobby?.campaigns[0]?.id || '';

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

      {lobby?.isHost && (
        <section className="card">
          <h2>Dungeon Master</h2>
          <label>
            Campaign
            <select value={chosenCampaign} onChange={(e) => setCampaignId(e.target.value)}>
              {lobby.campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn wide"
            disabled={busy || !chosenCampaign}
            onClick={() => net.connect({ t: 'create', campaignId: chosenCampaign })}
          >
            Host a new session
          </button>

          {lobby.sessions.length > 0 && (
            <>
              <p className="muted">or continue a saved session:</p>
              <ul className="sessions">
                {lobby.sessions.map((s) => (
                  <li key={s.code}>
                    <button className="session-item" disabled={busy} onClick={() => net.connect({ t: 'host', code: s.code })}>
                      <span className="session-code">{s.code}</span>
                      <span>
                        {s.campaignName}
                        <span className="muted">
                          {' · '}
                          {s.players.length ? s.players.join(', ') : 'no players yet'} · {timeAgo(s.updatedAt)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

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

      {lobby && !lobby.isHost && <p className="muted">Hosting is available on the DM's computer.</p>}
      {busy && <p className="muted">Connecting…</p>}
      {notice && <p className="notice">{notice}</p>}
    </main>
  );
}
