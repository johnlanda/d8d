import type { SessionSummary } from '@d8d/engine';
import { Room } from './room';
import type { FileStore } from './store';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I/O to avoid confusion with 1/0

/** Live rooms in memory, backed by the file store. Rooms load on first use and unload when idle. */
export class RoomRegistry {
  private readonly rooms = new Map<string, Room>();

  constructor(private readonly store: FileStore) {}

  create(campaignId: string): Room {
    const campaign = this.store.loadCampaign(campaignId);
    const room = Room.create(this.newCode(), campaign, this.store);
    this.rooms.set(room.code, room);
    console.log(`[${room.code}] created (${campaign.name})`);
    return room;
  }

  /** In memory, or loaded from disk. */
  get(rawCode: string): Room | undefined {
    const code = String(rawCode).toUpperCase().trim();
    const live = this.rooms.get(code);
    if (live) return live;
    const loaded = this.store.loadSession(code);
    if (!loaded) return undefined;
    try {
      const room = Room.restore(loaded, this.store.loadCampaign(loaded.meta.campaignId), this.store);
      this.rooms.set(code, room);
      console.log(`[${code}] restored from disk (${loaded.events.length} logged events)`);
      return room;
    } catch (err) {
      console.error(`[${code}] could not restore:`, err);
      return undefined;
    }
  }

  summaries(): SessionSummary[] {
    return this.store.listSessions().map((m) => ({
      code: m.code,
      campaignName: m.campaignName,
      updatedAt: m.updatedAt,
      players: m.players,
    }));
  }

  flushAll(): void {
    for (const room of this.rooms.values()) room.snapshot();
  }

  /** Snapshot and drop rooms nobody has been connected to for `maxIdleMs`. */
  evictIdle(maxIdleMs: number, nowMs = Date.now()): void {
    for (const [code, room] of this.rooms) {
      if (room.idleSince !== null && nowMs - room.idleSince > maxIdleMs) {
        room.snapshot();
        this.rooms.delete(code);
        console.log(`[${code}] unloaded (idle)`);
      }
    }
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('');
      if (!this.rooms.has(code) && !this.store.sessionExists(code)) return code;
    }
  }
}
