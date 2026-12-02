import {
  type ClientMsg,
  type ClientView,
  type Command,
  type Dir,
  type Note,
  type Pos,
  type ServerMsg,
  canStepInView,
  step,
  stepCost,
} from '@d8d/engine';
import { useSyncExternalStore } from 'react';
import { Prediction } from './prediction';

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
  /** Last server view with our own in-flight moves applied. */
  view: ClientView | null;
  /** Connected player ids, plus 'dm'. */
  online: string[];
  notice: string | null;
  /** DM-only local UI state: the token arrow keys control. */
  selectedId: string | null;
  /** DM-only: object whose details the sidebar shows. */
  selectedObjectId: string | null;
  /** Textbox currently shown (sign text, loot found, DM replies). */
  dialog: Note | null;
}

const STORAGE_KEY = 'd8d.session';
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000];

/**
 * sessionStorage is per tab (so a DM tab and a player tab on one machine don't clobber each other);
 * localStorage is the fallback so a player who closes the browser can still get back in.
 */
export function loadSavedSession(): Session | null {
  for (const storage of storages()) {
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as Session;
    } catch {
      // storage unavailable (private mode); resume just won't work
    }
  }
  return null;
}

function saveSession(s: Session | null): void {
  for (const storage of storages()) {
    try {
      if (s) storage.setItem(STORAGE_KEY, JSON.stringify(s));
      else storage.removeItem(STORAGE_KEY);
    } catch {
      // ignore, see above
    }
  }
}

function storages(): Storage[] {
  try {
    return [sessionStorage, localStorage];
  } catch {
    return [];
  }
}

type SessionCommand = Exclude<Command, { type: 'join' }>;

/** Single WebSocket connection + tiny external store for React and Phaser. */
class Net {
  private ws: WebSocket | null = null;
  private hello: ClientMsg | null = null;
  private listeners = new Set<() => void>();
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private seq = 0;
  private serverView: ClientView | null = null;
  private readonly prediction = new Prediction();
  private dialogQueue: Note[] = [];
  /** Highest note id already seen; null until the first view (history isn't replayed as popups). */
  private lastNoteId: number | null = null;
  private state: NetState = {
    status: 'idle',
    session: null,
    view: null,
    online: [],
    notice: null,
    selectedId: null,
    selectedObjectId: null,
    dialog: null,
  };

  constructor() {
    // Coming back to a sleeping tab: don't wait out the backoff.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.state.status === 'reconnecting') this.retryNow();
      });
    }
  }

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
    this.attempt = 0;
    this.open();
  }

  /** Returns false when the socket isn't open and the command was dropped. */
  send(cmd: SessionCommand): boolean {
    return this.raw({ t: 'cmd', cmd, seq: ++this.seq });
  }

  /** Surface a short message in the sidebar notice. */
  notify(notice: string): void {
    this.flash(notice);
  }

  /** Move with client-side prediction: our sprite steps now, the server confirms or corrects. */
  move(entityId: string, dir: Dir): void {
    const view = this.state.view;
    if (!view || this.ws?.readyState !== WebSocket.OPEN) return;
    const check = canStepInView(view, entityId, dir);
    if (check.kind === 'blocked') {
      if (!check.quiet) this.flash(check.reason);
      return;
    }
    const seq = ++this.seq;
    if (check.kind === 'ok') {
      const e = view.entities.find((x) => x.id === entityId)!;
      this.prediction.push({ seq, entityId, mapId: view.map.id, to: step(e.pos, dir), cost: stepCost(view) });
      this.refreshView();
    }
    this.raw({ t: 'cmd', cmd: { type: 'move', entityId, dir }, seq });
  }

  interact(entityId: string | null, target: Pos): void {
    this.send({ type: 'interact', entityId, target });
  }

  select(id: string | null): void {
    this.set({ selectedId: id, selectedObjectId: null });
  }

  selectObject(id: string | null): void {
    this.set({ selectedObjectId: id });
  }

  dismissDialog(): void {
    this.dialogQueue.shift();
    this.set({ dialog: this.dialogQueue[0] ?? null });
  }

  leave(): void {
    saveSession(null);
    this.hello = null;
    clearTimeout(this.retryTimer);
    this.prediction.clear();
    this.serverView = null;
    this.dialogQueue = [];
    this.lastNoteId = null;
    this.set({ session: null, view: null, online: [], status: 'idle', selectedId: null, selectedObjectId: null, dialog: null });
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private raw(msg: ClientMsg): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private refreshView(): void {
    this.set({ view: this.serverView && this.prediction.apply(this.serverView) });
  }

  private retryNow(): void {
    clearTimeout(this.retryTimer);
    this.open();
  }

  private open(): void {
    clearTimeout(this.retryTimer);
    this.set({ status: this.state.session ? 'reconnecting' : 'connecting' });
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws?.close();
    this.ws = ws;
    ws.onopen = () => this.hello && ws.send(JSON.stringify(this.hello));
    ws.onmessage = (ev) => this.handle(JSON.parse(String(ev.data)) as ServerMsg);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.prediction.clear();
      const s = this.state.session;
      if (!s) {
        this.set({ status: 'idle' });
        return;
      }
      // Keep trying while we have a session; the server may just be restarting.
      this.hello = { t: 'resume', code: s.code, token: s.token };
      const delay = BACKOFF_MS[Math.min(this.attempt, BACKOFF_MS.length - 1)]!;
      this.attempt++;
      this.set({ status: 'reconnecting', online: [] });
      this.retryTimer = setTimeout(() => this.ws === ws && this.open(), delay);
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
        this.attempt = 0;
        this.seq = 0; // the server tracks acks per connection
        this.set({ session, status: 'open' });
        return;
      }
      case 'view':
        this.queueDialogs(msg.view);
        this.serverView = msg.view;
        this.prediction.ack(msg.ack);
        this.state = { ...this.state, online: msg.online };
        this.refreshView();
        return;
      case 'rejected':
        this.prediction.reject();
        this.refreshView();
        if (!msg.quiet) this.flash(msg.reason);
        return;
      case 'error':
        this.flash(msg.message);
        if (msg.fatal) {
          saveSession(null);
          this.hello = null;
          this.serverView = null;
          this.set({ session: null, view: null, status: 'idle' });
          const ws = this.ws;
          this.ws = null;
          ws?.close();
        }
        return;
    }
  }

  /** New dialog-style notes addressed specifically to me become popups. */
  private queueDialogs(view: ClientView): void {
    const latest = view.log.at(-1)?.id ?? 0;
    if (this.lastNoteId === null) {
      this.lastNoteId = latest;
      return;
    }
    const since = this.lastNoteId;
    this.lastNoteId = Math.max(since, latest);
    const mine = view.log.filter(
      (n) =>
        n.id > since &&
        n.style === 'dialog' &&
        (view.role === 'dm' ? n.audience === 'dm' : typeof n.audience === 'object' && n.audience.playerId === view.playerId),
    );
    if (mine.length === 0) return;
    this.dialogQueue.push(...mine);
    this.state = { ...this.state, dialog: this.dialogQueue[0] ?? null };
  }

  private flash(notice: string): void {
    clearTimeout(this.noticeTimer);
    this.set({ notice });
    this.noticeTimer = setTimeout(() => this.set({ notice: null }), 2500);
  }
}

export const net = new Net();

// Dev-only handle for poking at state from the browser console.
if (import.meta.env.DEV) (globalThis as { d8d?: Net }).d8d = net;

export function useNet(): NetState {
  return useSyncExternalStore(net.subscribe, net.getState);
}
