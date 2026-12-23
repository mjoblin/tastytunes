# Development

```bash
npm install
npm run dev        # run with HMR
npm run typecheck  # typecheck main + preload + renderer
npm run test       # run the unit tests (Vitest); test:watch reruns them on save
npm run check      # typecheck, lint (ESLint), format check (Prettier) and unit tests; what CI runs
npm run format     # format the source with Prettier
npm run build      # bundle to out/
npm run dist:mac   # package a dmg (also: dist:win, dist:linux)
```

Development happens on the `develop` branch; `main` tracks the latest
release. Pull requests should target `develop`.

Stack: Electron + electron-vite, React 19, TypeScript, Tailwind CSS v4,
Zustand, `ws` in the main process for the streamer socket.

- `src/main/` is where device I/O lives: SSDP discovery, the SMOIP WebSocket
  client (with the `Origin` header the streamer requires),
  reconnect/keepalive, command dispatch, the UPnP browser and library index,
  the MCP server, the scheduler and sleep timer, external-service fetchers,
  and the typed IPC push relay.
- `src/preload/` is the `window.tastytunes` bridge.
- `src/renderer/` is the React UI; a Zustand store fed exclusively by pushed state.
- `src/shared/` holds the SMOIP payload types and the IPC contract.

The streamer is the single source of truth: user actions send commands, the
streamer applies them and pushes new state, and the UI re-renders from the
push. Live state arrives over the streamer's SMOIP WebSocket
(`ws://<host>:80/smoip`); commands go over the same socket, with a couple of
queue/preset edits over SMOIP HTTP.
