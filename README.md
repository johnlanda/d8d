# d8d

An 8-bit, top-down tabletop for running D&D-style campaigns. The DM builds maps and stories; players join a live session on their own laptops and walk their sprites around the world. Voice/chat stays at the table or on Discord.

## Run it

```bash
pnpm install
pnpm dev
```

- DM: open http://localhost:5173 → **Host a session**. You get a 4-letter code.
- Players (same Wi-Fi): open `http://<DM's LAN IP>:5173` (shown in the DM sidebar and the server log) → enter the code, a name, a color.
- Remote players (Discord): put everyone on [Tailscale](https://tailscale.com) and use the DM's Tailscale IP, or expose port 5173 with a Cloudflare Tunnel.

Controls: arrow keys / WASD. The DM clicks a token (or its name in the sidebar) to select it, then moves it with the same keys.

```bash
pnpm test        # engine, content and server tests
pnpm typecheck
```

## Architecture

```
packages/
  engine/   Pure, deterministic game rules. No I/O.
            decide(state, actor, command) → events | rejection
            apply(state, event) → state
            buildView(state, viewer) → what that viewer may see (fog of war, hidden monsters)
  content/  Campaign schemas (zod) + the hand-written sample campaign.
  server/   Node + ws. One Room per session, holding the only full copy of state.
            Clients send intents; the server decides, applies, and pushes a filtered view to each client.
  client/   React (lobby, sidebar) + Phaser 3 (map canvas). Renders the last view; holds no game state.
```

Key ideas:

- **Authored content vs session state.** `Campaign` (maps, encounters) is immutable; `SessionState` is the live layer on top. The Forge editor will produce Campaigns.
- **Commands → events → reducer.** All rules live in `decide`. Events carry everything needed, so `apply` is trivial and an event log could be replayed as a save file.
- **Server-side fog.** Players receive only explored tiles and visible monsters, so dev tools can't reveal secrets. Party members are always visible to each other.
- **Grid stepping.** One tile per step, 4 directions. Movement state stays discrete and cheap to sync.

## Gameplay decisions so far

| Area | Decision |
| --- | --- |
| Rules | Bookkeeping first (app tracks, DM adjudicates), grow into assisted rules |
| System | System-neutral core; 5e SRD (CC-BY-4.0) as first rules pack. No "D&D" branding/WotC art |
| Exploration | Free roam, grid-stepped, DM can freeze |
| Combat | Encounter trigger → dedicated battle map (Fire Emblem-style): deploy phase → side initiative (players phase / enemies phase) → return to the trigger tile |
| Grid | 32×32 tiles, 1 tile = 5 ft, 4-directional movement |
| Hosting | Local: DM's laptop runs the server. Cloud later |
| Interactions (planned) | Per object: Auto / Check / Ask DM. DM controls XP and items |

## Map legend (until the Forge editor exists)

Maps in `packages/content/src/sample.ts` are ASCII, parsed by `parseAsciiMap`:

`#` wall · `.` floor · `,` grass · `~` water · `T` tree · `S` PC spawn · `P` deploy tile · `M` enemy spawn · any char mapped in `encounters` = trigger tile

## Roadmap

- [x] **Phase 0:** monorepo, engine, LAN sessions, grid movement, fog of war, encounter → battle map → back
- [ ] **Phase 1:** persistence (campaign folder + session snapshot/event log), reconnect polish, client-side step prediction
- [ ] **Phase 2:** interactables (doors, chests, signs, map links) + DM request inbox
- [ ] **Phase 3:** character sheet, inventory, dice roller + shared event log
- [ ] **Phase 4:** Forge map editor (layers, brushes, auto-tiling, objects, regions)
- [ ] **Phase 5:** story beats, handouts, quests + journal, NPCs
- [ ] **Phase 6:** combat depth: HP/conditions, attack ranges, terrain cover, SRD stat blocks
- [ ] **Phase 7:** XP/level-up, sprite creator, audio, polish
