import {
  type ClientView,
  type Dir,
  type Entity,
  type Pos,
  DIRS,
  TILE_PROPS,
  floodReachable,
  objectBlocksMovement,
  posKey,
  samePos,
  sideOf,
  step,
} from '@d8d/engine';
import * as Phaser from 'phaser';
import { net } from '../net';
import { TILE, ensureCharTexture, generateObjectTextures, generateTileTextures, objectKey, tileKey } from './textures';

/** Minimum ms between steps while a key is held. */
const STEP_MS = 140;
const TWEEN_MS = 110;

interface Token {
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
}

/** Renders whatever ClientView the server last sent. Holds no game state of its own. */
export class WorldScene extends Phaser.Scene {
  private view: ClientView | null = null;
  private mapId: string | null = null;
  private tiles: Phaser.GameObjects.Image[] = [];
  private tokens = new Map<string, Token>();
  private overlay!: Phaser.GameObjects.Graphics;
  private fog!: Phaser.GameObjects.Graphics;
  private keys!: Record<Dir, Phaser.Input.Keyboard.Key[]>;
  private lastStep = 0;
  private followingId: string | null = null;
  private objects = new Map<string, Phaser.GameObjects.Image>();
  private tooltip!: Phaser.GameObjects.Text;
  /** Last direction pressed; E/Space interacts with the object in front. Client-only. */
  private facing: Dir = 'S';

  constructor() {
    super('world');
  }

  create(): void {
    generateTileTextures(this);
    generateObjectTextures(this);
    this.overlay = this.add.graphics().setDepth(5);
    this.fog = this.add.graphics().setDepth(20);
    this.tooltip = this.add
      .text(0, 0, '', { fontFamily: 'monospace', fontSize: '11px', color: '#ffd84f', backgroundColor: '#000000c0', padding: { x: 4, y: 2 } })
      .setDepth(30)
      .setVisible(false);

    // No key capture: the sidebar has text inputs, and captured keys would never reach them.
    const kb = this.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    const key = (code: number) => kb.addKey(code, false);
    this.keys = {
      N: [key(K.UP), key(K.W)],
      S: [key(K.DOWN), key(K.S)],
      W: [key(K.LEFT), key(K.A)],
      E: [key(K.RIGHT), key(K.D)],
    };
    // Taps can start and end between frames, so step on keydown too, not only on held keys in update().
    for (const [dir, keys] of Object.entries(this.keys) as [Dir, Phaser.Input.Keyboard.Key[]][]) {
      for (const k of keys) k.on('down', () => this.tryStep(dir, this.time.now));
    }
    for (const code of [K.E, K.SPACE, K.ENTER]) key(code).on('down', () => this.onActionKey());

    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onPointer(p));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => this.onHover(p));
    this.scale.on('resize', () => this.fitCamera());

    const unsubscribe = net.subscribe(() => this.render(net.getState().view));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, unsubscribe);
    this.events.once(Phaser.Scenes.Events.DESTROY, unsubscribe);
    this.render(net.getState().view);
  }

  /** Held keys repeat at STEP_MS. */
  update(time: number): void {
    if (typing()) return;
    const dir = (Object.keys(this.keys) as Dir[]).find((d) => this.keys[d].some((k) => k.isDown));
    if (dir) this.tryStep(dir, time);
  }

  /** The token this client controls: the DM's selection, or the player's own character. */
  private controlledId(): string | null {
    const view = this.view;
    if (!view) return null;
    return view.role === 'dm' ? net.getState().selectedId : view.youEntityId;
  }

  private tryStep(dir: Dir, time: number): void {
    if (typing() || net.getState().dialog) return;
    this.facing = dir;
    const id = this.controlledId();
    if (!id || time - this.lastStep < STEP_MS) return;
    this.lastStep = time;
    net.move(id, dir);
  }

  /** E / Space / Enter: dismiss the textbox, or interact with what's in front of you. */
  private onActionKey(): void {
    if (typing()) return;
    if (net.getState().dialog) {
      net.dismissDialog();
      return;
    }
    // A focused sidebar button already handles Space/Enter itself.
    if (document.activeElement instanceof HTMLButtonElement) return;
    const view = this.view;
    if (!view) return;
    const id = this.controlledId();
    const me = view.entities.find((e) => e.id === id);
    if (!me) {
      // DM with an object selected but no token: work it directly (doors, links).
      const obj = view.objects.find((o) => o.id === net.getState().selectedObjectId);
      if (view.role === 'dm' && obj) net.interact(null, obj.pos);
      return;
    }
    const ahead = step(me.pos, this.facing);
    const candidates = [ahead, ...DIRS.map((d) => step(me.pos, d))];
    const target = candidates.find((p) => view.objects.some((o) => samePos(o.pos, p)));
    if (target) net.interact(me.id, target);
  }

  private onPointer(p: Phaser.Input.Pointer): void {
    const view = this.view;
    if (!view) return;
    const tile = { x: Math.floor(p.worldX / TILE), y: Math.floor(p.worldY / TILE) };
    const entity = view.entities.find((e) => samePos(e.pos, tile));
    const obj = view.objects.find((o) => samePos(o.pos, tile));

    if (view.role === 'dm') {
      if (entity) net.select(entity.id);
      else if (obj) net.selectObject(obj.id);
      else net.select(null);
      return;
    }
    // Players: click an adjacent object to use it.
    const me = view.entities.find((e) => e.id === view.youEntityId);
    if (me && obj && Math.abs(me.pos.x - tile.x) + Math.abs(me.pos.y - tile.y) <= 1) net.interact(me.id, obj.pos);
  }

  private onHover(p: Phaser.Input.Pointer): void {
    const view = this.view;
    const tile: Pos = { x: Math.floor(p.worldX / TILE), y: Math.floor(p.worldY / TILE) };
    const obj = view?.objects.find((o) => samePos(o.pos, tile));
    if (!obj) {
      this.tooltip.setVisible(false);
      return;
    }
    const state = obj.kind === 'door' ? (obj.open ? ' (open)' : '') : obj.kind === 'chest' && obj.looted ? ' (empty)' : '';
    this.tooltip
      .setText(obj.name + state)
      .setPosition(tile.x * TILE + TILE / 2, tile.y * TILE - 4)
      .setOrigin(0.5, 1)
      .setVisible(true);
  }

  private render(view: ClientView | null): void {
    // Selection changes re-render the overlay even when the view object is unchanged.
    if (!view) return;
    const fresh = view !== this.view;
    this.view = view;
    if (fresh) {
      if (view.map.id !== this.mapId) this.buildMap(view);
      else this.updateTiles(view);
      this.syncObjects(view);
      this.syncTokens(view);
      this.drawFog(view);
    }
    this.drawOverlay(view);
  }

  private buildMap(view: ClientView): void {
    const firstMap = this.mapId === null;
    this.mapId = view.map.id;
    for (const t of this.tiles) t.destroy();
    for (const tok of this.tokens.values()) {
      tok.sprite.destroy();
      tok.label.destroy();
    }
    this.tokens.clear();
    for (const o of this.objects.values()) o.destroy();
    this.objects.clear();
    this.followingId = null;

    const { width, tiles } = view.map;
    this.tiles = tiles.map((kind, i) =>
      this.add
        .image((i % width) * TILE, Math.floor(i / width) * TILE, tileKey(kind ?? 'floor'))
        .setOrigin(0)
        .setVisible(kind !== null),
    );
    this.fitCamera();
    // Map change mid-session = an encounter starting or ending. Make it feel like one.
    if (!firstMap) this.cameras.main.flash(300, 255, 255, 255);
  }

  private updateTiles(view: ClientView): void {
    view.map.tiles.forEach((kind, i) => {
      const img = this.tiles[i];
      if (!img) return;
      if (kind === null) img.setVisible(false);
      else img.setTexture(tileKey(kind)).setVisible(true);
    });
  }

  private syncTokens(view: ClientView): void {
    const seen = new Set<string>();
    for (const e of view.entities) {
      seen.add(e.id);
      const x = e.pos.x * TILE;
      const y = e.pos.y * TILE;
      let tok = this.tokens.get(e.id);
      if (!tok) {
        tok = {
          sprite: this.add.image(x, y, ensureCharTexture(this, e)).setOrigin(0).setDepth(10),
          label: this.add
            .text(x + TILE / 2, y - 2, e.name, { fontFamily: 'monospace', fontSize: '10px', color: '#ffffff' })
            .setOrigin(0.5, 1)
            .setDepth(11)
            .setStroke('#000000', 3),
        };
        this.tokens.set(e.id, tok);
      } else if (tok.sprite.x !== x || tok.sprite.y !== y) {
        this.tweens.add({ targets: tok.sprite, x, y, duration: TWEEN_MS });
        this.tweens.add({ targets: tok.label, x: x + TILE / 2, y: y - 2, duration: TWEEN_MS });
      }
    }
    for (const [id, tok] of this.tokens) {
      if (seen.has(id)) continue;
      tok.sprite.destroy();
      tok.label.destroy();
      this.tokens.delete(id);
    }

    const you = view.youEntityId && this.tokens.get(view.youEntityId);
    if (you && this.followingId !== view.youEntityId) {
      this.followingId = view.youEntityId;
      this.cameras.main.startFollow(you.sprite, true, 0.15, 0.15);
    }
  }

  private syncObjects(view: ClientView): void {
    const seen = new Set<string>();
    for (const o of view.objects) {
      seen.add(o.id);
      const key = objectKey(o);
      const img = this.objects.get(o.id);
      if (img) img.setTexture(key);
      else this.objects.set(o.id, this.add.image(o.pos.x * TILE, o.pos.y * TILE, key).setOrigin(0).setDepth(8));
    }
    for (const [id, img] of this.objects) {
      if (seen.has(id)) continue;
      img.destroy();
      this.objects.delete(id);
    }
  }

  private drawFog(view: ClientView): void {
    this.fog.clear();
    if (!view.visible) return;
    const visible = new Set(view.visible);
    const { width, tiles } = view.map;
    tiles.forEach((kind, i) => {
      if (visible.has(i)) return;
      this.fog.fillStyle(0x000000, kind === null ? 1 : 0.6);
      this.fog.fillRect((i % width) * TILE, Math.floor(i / width) * TILE, TILE, TILE);
    });
  }

  private drawOverlay(view: ClientView): void {
    const g = this.overlay;
    g.clear();
    const rect = (x: number, y: number) => g.fillRect(x * TILE, y * TILE, TILE, TILE);

    g.fillStyle(0x4f8fd9, 0.3);
    for (const p of view.map.deploy) rect(p.x, p.y);

    g.lineStyle(2, 0xe03030, 0.9);
    for (const p of view.map.triggers) g.strokeRect(p.x * TILE + 2, p.y * TILE + 2, TILE - 4, TILE - 4);

    const selectedId = net.getState().selectedId;
    const focusId = view.role === 'dm' ? selectedId : view.youEntityId;
    const focus = view.entities.find((e) => e.id === focusId);
    const c = view.combat;
    if (focus && c?.phase === 'battle' && sideOf(focus) === c.side) {
      const occupied = new Set([
        ...view.entities.map((e) => posKey(e.pos)),
        ...view.objects.filter((o) => objectBlocksMovement(o, o)).map((o) => posKey(o.pos)),
      ]);
      const passable = ({ x, y }: { x: number; y: number }) => {
        if (x < 0 || y < 0 || x >= view.map.width || y >= view.map.height) return false;
        const kind = view.map.tiles[y * view.map.width + x];
        return kind != null && TILE_PROPS[kind].walkable && !occupied.has(`${x},${y}`);
      };
      g.fillStyle(0x4f8fd9, 0.35);
      for (const p of floodReachable(focus.pos, c.movementLeft[focus.id] ?? 0, passable)) rect(p.x, p.y);
    }

    const sel: Entity | undefined = view.role === 'dm' ? view.entities.find((e) => e.id === selectedId) : undefined;
    const selObj = view.role === 'dm' ? view.objects.find((o) => o.id === net.getState().selectedObjectId) : undefined;
    g.lineStyle(2, 0xffd84f, 1);
    for (const p of [sel?.pos, selObj?.pos]) if (p) g.strokeRect(p.x * TILE + 1, p.y * TILE + 1, TILE - 2, TILE - 2);
  }

  private fitCamera(): void {
    const view = this.view;
    if (!view) return;
    const cam = this.cameras.main;
    const mapW = view.map.width * TILE;
    const mapH = view.map.height * TILE;
    if (view.role === 'dm') {
      // DM sees the whole map.
      const zoom = Math.min(cam.width / mapW, cam.height / mapH, 2);
      cam.setZoom(Math.max(zoom, 0.5));
      cam.removeBounds();
      cam.centerOn(mapW / 2, mapH / 2);
    } else {
      cam.setZoom(1.5);
      cam.setBounds(0, 0, mapW, mapH);
    }
  }
}

/** True while the user is typing in a form field, so game keys don't fire. */
function typing(): boolean {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}
