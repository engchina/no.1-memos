# No.1 Memos Desktop

Tauri 2 desktop shell for memos. The Go server is bundled as a Tauri
[sidecar](https://v2.tauri.app/develop/sidecar/): on launch the app picks a free
loopback port, starts `memos --addr 127.0.0.1 --port <port> --data <app-data-dir>`,
shows a loading screen, and navigates the webview to the local server once it
accepts connections. Closing the app terminates the server.

## Layout

- `src-tauri/` — Rust shell (window, sidecar lifecycle, zoom commands).
- `src-tauri/init/zoom.js` — initialization script injected into every page;
  implements browser-style zoom shortcuts without touching the web frontend.
- `loading/` — static splash page shown while the server boots.
- `scripts/build-sidecar.mjs` — builds the web frontend (embedded into the Go
  binary) and compiles `cmd/memos` to
  `src-tauri/binaries/memos-<rust-triple>[.exe]`, the naming
  `bundle.externalBin` expects.

## Prerequisites

- Rust (stable), Node.js >= 20, pnpm, Go (version from `../go.mod`).
- Platform Tauri prerequisites: <https://v2.tauri.app/start/prerequisites/>

## Develop

```sh
cd desktop
pnpm install
pnpm build:sidecar   # builds web frontend + Go sidecar for the host platform
pnpm dev
```

`tauri dev`/`tauri build` run `build-sidecar.mjs --if-missing` automatically, so
after changing server or web code re-run `pnpm build:sidecar` to refresh the
sidecar binary.

## Build installers

```sh
cd desktop
pnpm build
```

Bundles land in `src-tauri/target/release/bundle/` (or
`src-tauri/target/<target>/release/bundle/` when `--target` is passed).

## No registration / login

The sidecar runs with `--desktop`: on startup the server auto-provisions a
local admin user (`memos`, random unused password) so the instance is never
"uninitialized", and the public `RefreshToken` endpoint transparently issues a
session for that admin whenever the frontend has no (or an expired) refresh
token. The web frontend is unchanged — it simply never sees a logged-out
state. This is only safe because the desktop server binds to 127.0.0.1.

## Zoom shortcuts

`Ctrl`/`Cmd` + `=`/`+` zooms in, `Ctrl`/`Cmd` + `-` zooms out,
`Ctrl`/`Cmd` + `0` resets, `Ctrl` + mouse wheel also works. The factor follows
Chrome's zoom ladder (25%–500%), is applied via the native webview zoom, and is
persisted in the app config directory across restarts.

## CI

`.github/workflows/desktop-release.yml` builds installers for Windows
(msi/nsis), macOS (dmg, Apple Silicon + Intel), and Linux (deb/rpm/AppImage) on
every push, uploads them as workflow artifacts, and attaches them to the GitHub
release when a `v*.*.*` tag is pushed.

## Data location

The desktop app stores its SQLite database in the per-user app data directory
(e.g. `%APPDATA%\com.no1.memos` on Windows, `~/Library/Application
Support/com.no1.memos` on macOS, `~/.local/share/com.no1.memos` on Linux).
