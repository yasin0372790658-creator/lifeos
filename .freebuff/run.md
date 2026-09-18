# LifeOS — Run & Preview

Vite + React 19 + Tailwind 4 app (also packages as an Electron desktop app, but the
web dev server is what preview uses).

## Reproduce artifacts (fresh checkout)

1. Install dependencies with the project's package manager:
   - `pnpm install` (pnpm 10, pinned via `packageManager` in package.json).
   - pnpm may not be on PATH; `corepack enable` (Node 24 ships corepack) provides it.
   - In this checkout `node_modules` is already installed — only redo this if
     `node_modules/.bin/vite` is missing.
2. No `.env*` files are used by the web app — nothing to copy from the main checkout.
   (`capacitor.config.json` and `electron/` are for the Android/desktop targets, not dev.)

## Run the dev server

1. `pnpm dev` (or `npm run dev`) — runs `vite`.
2. Server binds to loopback only on port **5173** (`server.port` in `vite.config.ts`,
   `strictPort: false` — if 5173 is busy, Vite picks the next free port and prints it).
3. Open `http://localhost:5173`.

For the preview automation in this workspace, the server is started detached via
PowerShell `Start-Process` on `npm.cmd run dev`, with stdout/stderr redirected to
`.freebuff/preview-<id>.log` and `.freebuff/preview-<id>.log.err` respectively.

Note (Windows quirk): the synchronous shell running the `Start-Process` launcher
may TIME OUT even though the server starts fine — npm.cmd keeps the launcher's
stdout handle busy. Don't trust the launcher exit; instead confirm by checking
the log tail (`VITE ... ready`) and `netstat -ano | findstr :5173`, then curl the
URL for HTTP 200.

Prefer the `http://localhost:5173/` origin (not `127.0.0.1`): all app data lives
in localStorage under the localhost origin, so 127.0.0.1 shows the fresh-install
welcome screen.
