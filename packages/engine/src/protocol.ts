import type { Command } from './commands';
import type { ClientView } from './view';

/** Client → server. */
export type ClientMsg =
  | { t: 'create' }
  | { t: 'join'; code: string; name: string; color: string }
  | { t: 'resume'; code: string; token: string }
  | { t: 'cmd'; cmd: Exclude<Command, { type: 'join' }> };

/** Server → client. */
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
  | { t: 'view'; view: ClientView }
  | { t: 'rejected'; reason: string; quiet: boolean }
  | { t: 'error'; message: string; fatal: boolean };
