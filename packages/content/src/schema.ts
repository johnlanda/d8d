import { ABILITIES, type Campaign, INTERACTABLE_KINDS, INTERACT_MODES, TILE_KINDS } from '@d8d/engine';
import { z } from 'zod';

const pos = z.object({ x: z.number().int(), y: z.number().int() });

export const interactableSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]+$/),
    kind: z.enum(INTERACTABLE_KINDS),
    name: z.string().min(1),
    pos,
    mode: z.enum(INTERACT_MODES),
    check: z.object({ ability: z.enum(ABILITIES), dc: z.number().int().min(1).max(30) }).optional(),
    text: z.string().optional(),
    loot: z.array(z.object({ name: z.string().min(1), qty: z.number().int().positive() })).optional(),
    link: z.object({ mapId: z.string().min(1), to: pos }).optional(),
  })
  .refine((o) => o.mode !== 'check' || o.check, 'check-mode objects need a check')
  .refine((o) => o.kind !== 'link' || o.link, 'links need a destination');

export const gameMapSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    tiles: z.array(z.enum(TILE_KINDS)),
    spawns: z.array(pos),
    deploy: z.array(pos),
    enemySpawns: z.array(pos),
    triggers: z.array(z.object({ pos, encounterId: z.string().min(1) })),
    // Optional so campaign files written before objects existed still load.
    objects: z.array(interactableSchema).default([]),
  })
  .refine((m) => m.tiles.length === m.width * m.height, 'tiles.length must equal width * height');

export const encounterSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  battleMapId: z.string().min(1),
  monsters: z.array(
    z.object({
      name: z.string(),
      color: z.string().regex(/^#[0-9a-f]{6}$/i),
      speed: z.number().int().nonnegative(),
    }),
  ),
});

export const campaignSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    startMapId: z.string().min(1),
    maps: z.record(z.string(), gameMapSchema),
    encounters: z.record(z.string(), encounterSchema),
  })
  .superRefine((c, ctx) => {
    if (!c.maps[c.startMapId]) ctx.addIssue({ code: 'custom', message: `start map ${c.startMapId} missing` });
    for (const enc of Object.values(c.encounters)) {
      if (!c.maps[enc.battleMapId]) {
        ctx.addIssue({ code: 'custom', message: `encounter ${enc.id}: battle map ${enc.battleMapId} missing` });
      }
    }
    const objectIds = new Set<string>();
    for (const map of Object.values(c.maps)) {
      for (const o of map.objects) {
        if (objectIds.has(o.id)) ctx.addIssue({ code: 'custom', message: `object id ${o.id} is used twice` });
        objectIds.add(o.id);
        const target = o.link && c.maps[o.link.mapId];
        if (o.link && !target) {
          ctx.addIssue({ code: 'custom', message: `object ${o.id}: links to unknown map ${o.link.mapId}` });
        }
      }
      for (const t of map.triggers) {
        if (!c.encounters[t.encounterId]) {
          ctx.addIssue({ code: 'custom', message: `map ${map.id}: trigger references unknown encounter ${t.encounterId}` });
        }
      }
    }
  });

// Compile-time guard: the schema must produce something the engine accepts.
type Assert<T extends true> = T;
export type _SchemaMatchesEngine = Assert<z.infer<typeof campaignSchema> extends Campaign ? true : false>;

export function parseCampaign(data: unknown): Campaign {
  return campaignSchema.parse(data);
}
