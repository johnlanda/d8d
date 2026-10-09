import { type Campaign, TILE_KINDS } from '@d8d/engine';
import { z } from 'zod';

const pos = z.object({ x: z.number().int(), y: z.number().int() });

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
    for (const map of Object.values(c.maps)) {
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
