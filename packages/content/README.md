# @d8d/content

Campaign content for the game. The package holds the zod schemas that
validate campaign data (maps, interactable objects, encounters and the
campaign that ties them together) and `sampleCampaign`, a hand-written
campaign built with `parseAsciiMap` from `@d8d/engine`. The schemas are
checked at compile time to produce something the engine's `Campaign` type
accepts.

## Modules

- `src/index.ts` — re-exports everything from `./schema` and `./sample`.
- `src/schema.ts` — `interactableSchema`, `gameMapSchema`, `encounterSchema`
  and `campaignSchema`, plus `parseCampaign(data)`, which returns a
  `Campaign`. `campaignSchema` also checks cross-references (start map,
  encounter battle maps, link targets, trigger encounters, unique object ids).
- `src/sample.ts` — `sampleCampaign` ("The Sunken Keep (sample)"), with the
  maps `ruin-approach`, `ruin-cellar` and `ruin-battle` and the
  `goblin-ambush` encounter.
- `src/content.test.ts` — checks that `sampleCampaign` passes
  `parseCampaign`, that battle maps have enough deploy and enemy spawns, and
  that a dangling `startMapId` is rejected.

## Used by

The package is exposed as `@d8d/content` (entry point `src/index.ts`) and is
a dependency of `packages/server`:

- `packages/server/src/index.ts` imports `sampleCampaign` and saves it with
  `store.saveCampaign`.
- `packages/server/src/store.ts` imports `parseCampaign` to validate the
  `campaign.json` it reads.
- `packages/server/src/room.test.ts` imports `sampleCampaign`.

It depends on `@d8d/engine` and `zod`.
