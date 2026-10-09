import type { Entity, TileKind } from '@d8d/engine';
import type * as Phaser from 'phaser';

export const TILE = 32;
/** Art is authored on a 16×16 grid and drawn at 2× for chunky 8-bit pixels. */
const PX = TILE / 16;

type Ctx = CanvasRenderingContext2D;

function canvasTexture(scene: Phaser.Scene, key: string, draw: (p: (x: number, y: number, w: number, h: number, c: string) => void) => void) {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, TILE, TILE);
  if (!tex) return;
  const ctx: Ctx = tex.getContext();
  draw((x, y, w, h, c) => {
    ctx.fillStyle = c;
    ctx.fillRect(x * PX, y * PX, w * PX, h * PX);
  });
  tex.refresh();
}

/** Deterministic PRNG so textures look the same on every client. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const tileKey = (k: TileKind) => `tile-${k}`;

export function generateTileTextures(scene: Phaser.Scene): void {
  canvasTexture(scene, tileKey('floor'), (p) => {
    p(0, 0, 16, 16, '#4a4a5c');
    for (const [x, y] of [[0, 0], [8, 0], [4, 8], [12, 8], [-4, 8]] as const) p(x, y, 8, 8, '#525266');
    p(0, 7, 16, 1, '#383848');
    p(0, 15, 16, 1, '#383848');
    p(7, 0, 1, 7, '#383848');
    p(3, 8, 1, 7, '#383848');
    p(11, 8, 1, 7, '#383848');
    const r = rng(1);
    for (let i = 0; i < 6; i++) p(Math.floor(r() * 16), Math.floor(r() * 16), 1, 1, '#5e5e74');
  });

  const grass = (p: Parameters<Parameters<typeof canvasTexture>[2]>[0], seed: number) => {
    p(0, 0, 16, 16, '#3c7a3c');
    const r = rng(seed);
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(r() * 16);
      const y = Math.floor(r() * 15);
      p(x, y, 1, 2, r() > 0.5 ? '#4f9a4a' : '#2f6630');
    }
  };
  canvasTexture(scene, tileKey('grass'), (p) => grass(p, 2));

  canvasTexture(scene, tileKey('wall'), (p) => {
    p(0, 0, 16, 16, '#3a261d');
    for (let row = 0; row < 4; row++) {
      const off = row % 2 ? 4 : 0;
      for (let col = -1; col < 2; col++) {
        p(col * 8 + off, row * 4, 7, 3, '#6b4636');
        p(col * 8 + off, row * 4, 7, 1, '#7d5544');
      }
    }
  });

  canvasTexture(scene, tileKey('water'), (p) => {
    p(0, 0, 16, 16, '#2b55a8');
    const r = rng(4);
    for (let i = 0; i < 6; i++) {
      const x = Math.floor(r() * 13);
      const y = Math.floor(r() * 16);
      p(x, y, 3, 1, '#5585d6');
    }
  });

  canvasTexture(scene, tileKey('tree'), (p) => {
    grass(p, 5);
    p(7, 11, 2, 4, '#5a3a1a');
    p(4, 2, 8, 9, '#1f5a2a');
    p(3, 4, 10, 5, '#1f5a2a');
    p(5, 3, 4, 3, '#2d7a38');
    p(4, 5, 2, 2, '#2d7a38');
    p(6, 14, 4, 1, '#25502a');
  });
}

const HUMAN = [
  '......HHHH......',
  '.....HHHHHH.....',
  '.....HSSSSH.....',
  '.....SKSSKS.....',
  '.....SSSSSS.....',
  '......SSSS......',
  '....BBBBBBBB....',
  '...SBBBBBBBBS...',
  '...SBBBBBBBBS...',
  '...S.BBBBBB.S...',
  '.....BBBBBB.....',
  '.....LL..LL.....',
  '.....LL..LL.....',
  '.....LL..LL.....',
  '....KKK..KKK....',
  '................',
];

const GOBLIN = [
  '................',
  '..G..........G..',
  '..GG.GGGGGG.GG..',
  '...GGGGGGGGGG...',
  '....GRGGGGRG....',
  '....GGGGGGGG....',
  '.....GKKKKG.....',
  '......GGGG......',
  '....BBBBBBBB....',
  '...GBBBBBBBBG...',
  '...G.BBBBBB.G...',
  '.....BBBBBB.....',
  '.....GG..GG.....',
  '.....GG..GG.....',
  '....KKK..KKK....',
  '................',
];

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

export const charKey = (e: Pick<Entity, 'kind' | 'color'>) => `char-${e.kind}-${e.color}`;

export function ensureCharTexture(scene: Phaser.Scene, e: Pick<Entity, 'kind' | 'color'>): string {
  const key = charKey(e);
  const pattern = e.kind === 'pc' ? HUMAN : GOBLIN;
  const palette: Record<string, string> = {
    H: '#4a2e1a',
    S: '#f0c08a',
    K: '#141414',
    R: '#e03030',
    G: '#6aa84f',
    B: e.color,
    L: shade(e.color, 0.6),
  };
  canvasTexture(scene, key, (p) => {
    pattern.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        const c = palette[ch];
        if (c) p(x, y, 1, 1, c);
      }),
    );
  });
  return key;
}
