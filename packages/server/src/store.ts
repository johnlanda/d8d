import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCampaign } from '@d8d/content';
import type { Actor, Campaign, Event, PersistedState } from '@d8d/engine';

export interface EventRecord {
  seq: number;
  at: string;
  actor: Actor;
  event: Event;
}

export interface Snapshot {
  /** Last event seq included in `state`. */
  seq: number;
  savedAt: string;
  state: PersistedState;
  /** actorKey → mapId → explored tile indices. */
  explored: Record<string, Record<string, number[]>>;
}

export interface SessionMeta {
  code: string;
  campaignId: string;
  campaignName: string;
  createdAt: string;
  updatedAt: string;
  players: string[];
  /** Resume token → actor. Includes the DM token. */
  tokens: Record<string, Actor>;
}

/** What a Room needs to persist itself. */
export interface RoomStorage {
  saveMeta(meta: SessionMeta): void;
  appendEvents(code: string, records: EventRecord[]): void;
  saveSnapshot(code: string, snapshot: Snapshot): void;
}

export interface LoadedSession {
  meta: SessionMeta;
  snapshot: Snapshot | null;
  events: EventRecord[];
}

/**
 * Plain files on the DM's machine:
 *
 *   <root>/campaigns/<id>/campaign.json   authored content
 *   <root>/sessions/<CODE>/meta.json      tokens, timestamps
 *   <root>/sessions/<CODE>/snapshot.json  periodic full state
 *   <root>/sessions/<CODE>/events.ndjson  every event, append-only
 *
 * Loading = snapshot + replay of events after it. Sync I/O keeps ordering trivial and
 * the files are small; revisit if sessions get large.
 */
export class FileStore implements RoomStorage {
  constructor(readonly root: string) {
    mkdirSync(join(root, 'campaigns'), { recursive: true });
    mkdirSync(join(root, 'sessions'), { recursive: true });
  }

  // ── campaigns ──────────────────────────────────────────────

  saveCampaign(campaign: Campaign): void {
    const dir = join(this.root, 'campaigns', campaign.id);
    mkdirSync(dir, { recursive: true });
    writeAtomic(join(dir, 'campaign.json'), JSON.stringify(campaign, null, 2));
  }

  /** Throws if missing or invalid. */
  loadCampaign(id: string): Campaign {
    if (!isSafeName(id)) throw new Error(`bad campaign id ${id}`);
    return parseCampaign(readJson(join(this.root, 'campaigns', id, 'campaign.json')));
  }

  listCampaigns(): { id: string; name: string }[] {
    return subdirs(join(this.root, 'campaigns')).flatMap((id) => {
      try {
        const c = this.loadCampaign(id);
        return [{ id: c.id, name: c.name }];
      } catch (err) {
        console.warn(`skipping campaign ${id}: ${(err as Error).message}`);
        return [];
      }
    });
  }

  // ── sessions ───────────────────────────────────────────────

  sessionExists(code: string): boolean {
    return isSafeName(code) && existsSync(join(this.sessionDir(code), 'meta.json'));
  }

  listSessions(): SessionMeta[] {
    return subdirs(join(this.root, 'sessions'))
      .filter((code) => this.sessionExists(code))
      .map((code) => readJson(join(this.sessionDir(code), 'meta.json')) as SessionMeta)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  loadSession(code: string): LoadedSession | null {
    if (!this.sessionExists(code)) return null;
    const dir = this.sessionDir(code);
    const meta = readJson(join(dir, 'meta.json')) as SessionMeta;
    const snapPath = join(dir, 'snapshot.json');
    const snapshot = existsSync(snapPath) ? (readJson(snapPath) as Snapshot) : null;
    const logPath = join(dir, 'events.ndjson');
    const events = existsSync(logPath)
      ? readFileSync(logPath, 'utf8')
          .split('\n')
          .filter((line) => line.trim())
          .flatMap((line) => {
            try {
              return [JSON.parse(line) as EventRecord];
            } catch {
              return []; // a torn final line from a crash mid-write
            }
          })
      : [];
    return { meta, snapshot, events };
  }

  saveMeta(meta: SessionMeta): void {
    writeAtomic(join(this.writableSessionDir(meta.code), 'meta.json'), JSON.stringify(meta, null, 2));
  }

  appendEvents(code: string, records: EventRecord[]): void {
    if (records.length === 0) return;
    appendFileSync(join(this.writableSessionDir(code), 'events.ndjson'), records.map((r) => JSON.stringify(r) + '\n').join(''));
  }

  saveSnapshot(code: string, snapshot: Snapshot): void {
    writeAtomic(join(this.writableSessionDir(code), 'snapshot.json'), JSON.stringify(snapshot));
  }

  private writableSessionDir(code: string): string {
    const dir = this.sessionDir(code);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  private sessionDir(code: string): string {
    if (!isSafeName(code)) throw new Error(`bad session code ${code}`);
    return join(this.root, 'sessions', code);
  }
}

/** Ids and codes become directory names; never let them escape the data root. */
function isSafeName(s: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(s);
}

function subdirs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && isSafeName(d.name))
    .map((d) => d.name);
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** Write to a temp file then rename, so a crash never leaves a half-written file. */
function writeAtomic(path: string, data: string): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}
