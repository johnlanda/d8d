# @d8d/server

This package runs live d8d sessions. It keeps each session as a `Room` in memory, applies commands through the `@d8d/engine` package, and sends each connected client its view of the state over a WebSocket at `/ws`. It also answers `/health` and `/api/lobby` over HTTP. Campaigns and sessions are stored as files in a data directory, and rooms are loaded from those files when first needed and unloaded after sitting idle. The sample campaign from `@d8d/content` is written to the data directory on every start.

## Main source files

- `src/index.ts`: entry point; creates the HTTP and WebSocket servers and routes client messages to rooms.
- `src/room.ts`: the `Room` class, one live session with its state, connected peers, event log and snapshots.
- `src/registry.ts`: the `RoomRegistry` class, which creates, loads, lists and unloads rooms.
- `src/store.ts`: the `FileStore` class, which reads and writes campaigns, session metadata, snapshots and events.
- `src/host.ts`: `lanAddresses` and `isHostRequest`, helpers used to list local addresses and to identify host requests.

## Scripts

- `dev`: runs `tsx watch src/index.ts`, which starts the server and restarts it when files change.
- `start`: runs `tsx src/index.ts`, which starts the server once.
- `typecheck`: runs `tsc -p .` to type-check the package.
