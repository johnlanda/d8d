import type { Command } from './commands';
import type { ClientView } from './view';

/** Client → server (WebSocket). */
export type ClientMsg =
  /** Start a new session as DM. Host machine only. */
  | { t: 'create'; campaignId: string }
  /** Take over a saved session as DM. Host machine only. */
  | { t: 'host'; code: string }
  | { t: 'join'; code: string; name: string; color: string }
  | { t: 'resume'; code: string; token: string }
  /** `seq` increases per client; the server echoes the last one it processed as `ack`. */
  | { t: 'cmd'; cmd: Exclude<Command, { type: 'join' }>; seq: number };

/** Server → client (WebSocket). */
export type ServerMsg =
  | {
      t: 'welcome';
      code: string;
      role: 'dm' | 'player';
      token: string;
      playerId: string | null;
      /** LAN URLs players can open to join. */
      joinUrls: string[];
    }
  | {
      t: 'view';
      view: ClientView;
      /** Last command `seq` from this client the server has processed. */
      ack: number;
      /** Connected player ids, plus 'dm' when the DM is connected. */
      online: string[];
    }
  | { t: 'rejected'; reason: string; quiet: boolean; seq: number }
  | { t: 'error'; message: string; fatal: boolean };

export interface SessionSummary {
  code: string;
  campaignName: string;
  updatedAt: string;
  players: string[];
}

/** GET /api/lobby */
export interface LobbyInfo {
  /** True when the request comes from the machine running the server (the DM's). */
  isHost: boolean;
  campaigns: { id: string; name: string }[];
  /** Saved sessions; only listed for the host. */
  sessions: SessionSummary[];
}
