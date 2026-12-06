# @d8d/client

The browser front end for d8d. It renders the `ClientView` that the server sends over a single
WebSocket connection, using React for the lobby, sidebar and dialog box and Phaser for the map.
It sends the player's commands back to the server and predicts the player's own steps locally
until the server acknowledges or rejects them. It imports shared types and rules from
`@d8d/engine`. The Vite dev server proxies `/ws` and `/api` to the server on port 3001.

## Main source files

- `src/main.tsx`: entry point; mounts `App` and resumes a saved session.
- `src/App.tsx`: shows `GameScreen` when a session is active, otherwise `Lobby`.
- `src/Lobby.tsx`: lobby screen, loads campaigns and sessions from `/api/lobby`.
- `src/GameScreen.tsx`: hosts the Phaser game, the dialog box and the reconnecting notice.
- `src/Sidebar.tsx`: session code, mode, chat and other side panel controls.
- `src/DialogBox.tsx`: textbox along the bottom of the map.
- `src/net.ts`: WebSocket connection and the store shared by React and Phaser.
- `src/prediction.ts`: tracks steps sent but not yet acknowledged.
- `src/chatTag.ts`: whisper tag shown after a chat sender's name.
- `src/game/createGame.ts`: creates the Phaser game.
- `src/game/WorldScene.ts`: Phaser scene that draws the current view.
- `src/game/textures.ts`: generates tile, object and character textures.

## Scripts

- `dev`: runs `vite`, the dev server on port 5173.
- `build`: runs `vite build`.
- `typecheck`: runs `tsc -p .`.
