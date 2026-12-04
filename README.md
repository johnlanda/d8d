# d8d

An 8-bit, top-down tabletop for running D&D-style campaigns. The DM builds maps and stories; players join a live session on their own laptops and walk their sprites around the world. Voice stays at the table or on Discord; a simple text chat (to the group, or whispered to one player or the DM) is built in.

## Run it

```bash
pnpm install
pnpm dev
```

- DM (on the computer running `pnpm dev`): open http://localhost:5173, pick a campaign → **Host a new session**, or continue a saved one. You get a 4-letter code.
- Players (same Wi-Fi): open `http://<DM's LAN IP>:5173` (shown in the DM sidebar and the server log) → enter the code, a name, a color.
- Remote players (Discord): put everyone on [Tailscale](https://tailscale.com) and use the DM's Tailscale IP, or expose port 5173 with a Cloudflare Tunnel.

Sessions survive server restarts and page refreshes: everyone reconnects automatically.

Controls: arrow keys / WASD to move; **E / Space** to use the object in front of you (or click an adjacent one); E / Space / Enter also dismisses the textbox. The DM clicks a token (or its name in the sidebar) to select it and moves it with the same keys, or clicks an object to see its details, open/close doors, or send the party through a map link.

Chat (sidebar): pick **Everyone**, **DM** (players only) or a player, type, and press **Enter**. Whispers are marked "whisper to …" for the sender and "whisper to you" for the recipient, and only their sender and recipient receive them (not even the DM sees player-to-player whispers). Chat works while frozen and in battle. Keys typed in the chat box (WASD, arrows, E, Space, Enter) never reach the game.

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
            FileStore persists campaigns and sessions as plain files (see Data below).
  client/   React (lobby, sidebar) + Phaser 3 (map canvas). Renders the last view; holds no game state.
```

Key ideas:

- **Authored content vs session state.** `Campaign` (maps, encounters) is immutable; `SessionState` is the live layer on top. The Forge editor will produce Campaigns.
- **Commands → events → reducer.** All rules live in `decide`. Events carry everything needed, so `apply` is trivial and an event log could be replayed as a save file.
- **Server-side fog.** Players receive only explored tiles and visible monsters, so dev tools can't reveal secrets. Party members are always visible to each other.
- **Grid stepping.** One tile per step, 4 directions. Movement state stays discrete and cheap to sync.
- **Interactables.** Doors, chests, signs and map links are authored on the map; their changing state (open, looted) lives in the session. Each resolves as **Auto**, **Check** (the server rolls d20 vs DC; the roll is stored in the event so replays match) or **Ask DM** (a request lands in the DM's inbox to allow or deny with a note). The DM's own interactions always succeed. Closed doors block sight; every object except an open door blocks movement.
- **Notes.** One `noted` event feeds both the session log and private 8-bit textboxes (sign text, loot found, DM replies), each with an audience: everyone, the DM, or one player.
- **Chat.** A `chat` command becomes a `chatSent` event (sender, display name, recipient, text) stored in `SessionState.chat`, beside the log rather than in it: the DM sees every log note, but must not see player-to-player whispers. `buildView` sends each client only the lines it is a party to; older saves without `chat` load with it empty.
- **Client-side prediction.** `canStepInView` mirrors the movement rules against what the client can see, so your sprite moves on keypress. Each command carries a `seq`; views carry `ack`. Unacked steps are layered over the server view; a rejection rolls them back.

## Data

Everything lives in `data/` (gitignored; override with `D8D_DATA_DIR`):

```
data/campaigns/<id>/campaign.json   authored content (validated with zod on load)
data/sessions/<CODE>/meta.json      resume tokens, player names, timestamps
data/sessions/<CODE>/snapshot.json  full state every 100 events, on idle unload and on shutdown
data/sessions/<CODE>/events.ndjson  every event, append-only (future: session log / replay)
```

Loading a session = latest snapshot + replay of later events. If the DM edits a campaign between sessions, `rehydrate` repairs the save (tokens on new walls move to free tiles; a deleted active map sends the party to the start map).

The `sample` campaign is regenerated from code on every server start; copy its folder under a new id to customize it.

Hosting (creating or continuing a session as DM) is limited to the machine running the server; players can only join. Set `D8D_ALLOW_REMOTE_DM=1` to allow hosting from other devices.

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

`#` wall · `.` floor · `,` grass · `~` water · `T` tree · `S` PC spawn · `P` deploy tile · `M` enemy spawn · any char mapped in `encounters` = trigger tile · any char mapped in `objects` = that object (used exactly once)

## Roadmap

- [x] **Phase 0:** monorepo, engine, LAN sessions, grid movement, fog of war, encounter → battle map → back
- [x] **Phase 1:** persistence (campaign folder + session snapshot/event log), reconnect polish (backoff, heartbeat, presence, auto-resume), client-side step prediction
- [x] **Phase 2:** interactables (doors, chests, signs, map links) with Auto / Check / Ask DM, DM request inbox, session log, textboxes, basic pack
- [ ] **Phase 3:** character sheet, inventory, dice roller + shared event log
- [ ] **Phase 4:** Forge map editor (layers, brushes, auto-tiling, objects, regions)
- [ ] **Phase 5:** story beats, handouts, quests + journal, NPCs
- [ ] **Phase 6:** combat depth: HP/conditions, attack ranges, terrain cover, SRD stat blocks
- [ ] **Phase 7:** XP/level-up, sprite creator, audio, polish
