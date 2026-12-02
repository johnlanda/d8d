import type { ClientView, Pos } from '@d8d/engine';

export interface PendingStep {
  seq: number;
  entityId: string;
  mapId: string;
  to: Pos;
  cost: number;
}

/**
 * Steps sent to the server but not yet acknowledged. Layered on top of the last server view
 * so our own sprite moves immediately; the server's answer either confirms (ack) or
 * rolls everything back (reject).
 */
export class Prediction {
  private pending: PendingStep[] = [];

  get size(): number {
    return this.pending.length;
  }

  push(step: PendingStep): void {
    this.pending.push(step);
  }

  /** The server has processed everything up to and including `seq`. */
  ack(seq: number): void {
    this.pending = this.pending.filter((p) => p.seq > seq);
  }

  /** Later steps were predicted on top of the rejected one, so they're all suspect. */
  reject(): void {
    this.pending = [];
  }

  clear(): void {
    this.pending = [];
  }

  /** Server view with our in-flight steps applied. Returns the same object when nothing is pending. */
  apply(view: ClientView): ClientView {
    // A map change (encounter start/end) invalidates anything predicted on the old map.
    this.pending = this.pending.filter((p) => p.mapId === view.map.id);
    if (this.pending.length === 0) return view;

    const last = new Map<string, Pos>();
    const spent = new Map<string, number>();
    for (const p of this.pending) {
      last.set(p.entityId, p.to);
      spent.set(p.entityId, (spent.get(p.entityId) ?? 0) + p.cost);
    }

    const c = view.combat;
    return {
      ...view,
      entities: view.entities.map((e) => {
        const to = last.get(e.id);
        return to ? { ...e, pos: to } : e;
      }),
      combat: c && {
        ...c,
        movementLeft: Object.fromEntries(
          Object.entries(c.movementLeft).map(([id, left]) => [id, left - (spent.get(id) ?? 0)]),
        ),
      },
    };
  }
}
