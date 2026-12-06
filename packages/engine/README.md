# @d8d/engine

The game rules for a tabletop-style session, written as plain TypeScript with no I/O. Given the current session state, an actor (the DM or a player) and a command, `decide` either rejects the command or returns events (dice results included, with randomness injected). `apply` is a pure reducer that folds those events into the next state. The package also holds the shared types for maps, campaigns and session state, field-of-view, per-viewer views that hide what a client may not know, save/restore of session state, client-side move prediction, and the WebSocket and lobby message types. It is imported by the `client`, `server` and `content` packages.

## Main modules (`src/`)

- `index.ts` – re-exports the public modules below (`testing.ts` is not exported).
- `geometry.ts` – positions, 4-way directions, stepping and flood-fill reachability.
- `map.ts` – tile kinds, abilities, interactables, encounters, `GameMap` and `Campaign` types.
- `ascii.ts` – `parseAsciiMap`, builds a map from hand-written ASCII rows.
- `fov.ts` – `computeFov`, shadowcasting field of view.
- `state.ts` – `SessionState`, entities, chat lines and notes, and `createSession`.
- `commands.ts` – the `Command`, `Event` and `Decision` types.
- `decide.ts` – validates a command against the state and produces events.
- `apply.ts` – the reducer that applies events to the state.
- `view.ts` – `buildView`, the per-viewer `ClientView`.
- `persist.ts` – `dehydrate` and `rehydrate` for saved sessions.
- `predict.ts` – `canStepInView` and `stepCost`, client-side movement prediction.
- `protocol.ts` – `ClientMsg`, `ServerMsg` and lobby types.
- `testing.ts` – shared fixtures for the tests.

## Running the tests

From the repository root:

```sh
pnpm test packages/engine
```

This runs Vitest on the `*.test.ts` files in `packages/engine/src`. `pnpm test` with no argument runs every package's tests, and `pnpm typecheck` type-checks all packages.
