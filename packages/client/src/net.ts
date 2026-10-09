import type { ClientMsg, ClientView, Command, ServerMsg } from '@d8d/engine';
import { useSyncExternalStore } from 'react';

export interface Session {
  code: string;
  role: 'dm' | 'player';
  token: string;
  playerId: string | null;
  joinUrls: string[];
}

export interface NetState {
  status: 'idle' | 'connecting' | 'open' | 'reconnecting';
  session: Session | null;
  view: ClientView | null;
  notice: string | null;
  /** DM-only local UI state: the token arrow keys control. */
  selectedId: string | null;
}

const STORAGE_KEY = 'd8d.session';

export function loadSavedSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session | null): void {
  try {
    if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // storage unavailable (private mode); resume just won't work
  }
}

type SessionCommand = Exclude<Command, { type: 'join' }>;

/** Single WebSocket connection + tiny external store for React and Phaser. */
class Net {
  private ws: WebSocket | null = null;
  private hello: ClientMsg | null = null;
  private listeners = new Set<() => void>();
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private state: NetState = { status: 'idle', session: null, view: null, notice: null, selectedId: null };

  getState = (): NetState => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  private set(patch: Partial<NetState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  connect(hello: ClientMsg): void {
    this.hello = hello;
    this.open();
  }

  send(cmd: SessionCommand): void {
    this.raw({ t: 'cmd', cmd });
  }

  select(id: string | null): void {
    this.set({ selectedId: id });
  }

  leave(): void {
    saveSession(null);
    this.hello = null;
    this.set({ session: null, view: null, status: 'idle', selectedId: null });
    this.ws?.close();
  }

  private raw(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private open(): void {
    this.set({ status: this.state.session ? 'reconnecting' : 'connecting' });
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => this.hello && ws.send(JSON.stringify(this.hello));
    ws.onmessage = (ev) => this.handle(JSON.parse(String(ev.data)) as ServerMsg);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      const s = this.state.session;
      if (!s) {
        this.set({ status: 'idle' });
        return;
      }
      this.hello = { t: 'resume', code: s.code, token: s.token };
      this.set({ status: 'reconnecting' });
      setTimeout(() => this.ws === ws && this.open(), 1000);
    };
  }

  private handle(msg: ServerMsg): void {
    switch (msg.t) {
      case 'welcome': {
        const session: Session = {
          code: msg.code,
          role: msg.role,
          token: msg.token,
          playerId: msg.playerId,
          joinUrls: msg.joinUrls,
        };
        saveSession(session);
        this.set({ session, status: 'open' });
        return;
      }
      case 'view':
        this.set({ view: msg.view });
        return;
      case 'rejected':
        if (!msg.quiet) this.flash(msg.reason);
        return;
      case 'error':
        this.flash(msg.message);
        if (msg.fatal) {
          saveSession(null);
          this.hello = null;
          this.set({ session: null, view: null, status: 'idle' });
          const ws = this.ws;
          this.ws = null;
          ws?.close();
        }
        return;
    }
  }

  private flash(notice: string): void {
    clearTimeout(this.noticeTimer);
    this.set({ notice });
    this.noticeTimer = setTimeout(() => this.set({ notice: null }), 2500);
  }
}

export const net = new Net();

export function useNet(): NetState {
  return useSyncExternalStore(net.subscribe, net.getState);
}
