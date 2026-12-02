# TokenMeter Dashboard

The dashboard package serves two local runtime targets:

- Browser preview for development through Vite and the local API in `apps/server`
- Native desktop runtime through Tauri for the shipped application

The browser path is a local development surface. TokenMeter is not intended to be deployed as a hosted web service.

## Prerequisites

- `pnpm`
- `Node.js 20+`
- Rust toolchain (`rustup`, `cargo`, `rustc`)
- Xcode Command Line Tools on macOS

## Development Workflows

### Browser preview

Run the browser workflow from the workspace root:

```bash
pnpm dev
```

This starts:

- Vite on `http://localhost:5173`
- The local API on `http://localhost:3001`

The browser preview loads the selected scope from `/api/providers/:provider/overview`, which accepts `all`, `codex`, or `antigravity`.
Use `TOKENMETER_CODEX_ROOT` for a Codex sessions directory and
`TOKENMETER_ANTIGRAVITY_ROOT` for an Antigravity data directory. For example:

```bash
TOKENMETER_CODEX_ROOT=/absolute/path/to/.codex/sessions pnpm dev
TOKENMETER_ANTIGRAVITY_ROOT=/absolute/path/to/.gemini/antigravity-cli pnpm dev
```

The browser preview keeps settings for the current session. Antigravity workspace
and parent conversation metadata use Node's built-in SQLite module when available.

### Desktop app

Run the native desktop shell from the workspace root:

```bash
pnpm dev:desktop
```

This starts the Vite frontend for Tauri and launches a native window. In desktop mode, the dashboard reads provider overview data through a Tauri command. The Node API supports the browser preview.
The Tauri dev/build workflow injects `VITE_TOKENMETER_RUNTIME=desktop` so the shared frontend selects the desktop data path from the first render.
The Tauri dev workflow prefers `http://localhost:5173`, then automatically selects another free local port when `5173` is already busy. To force a specific port:

```bash
TOKENMETER_DASHBOARD_DEV_PORT=5174 pnpm dev:desktop
```

The desktop app also creates a menu bar icon:

- Left click opens the compact summary window
- `Open Dashboard` restores and focuses the window
- `Refresh Tray` refreshes the menu bar status directly without reloading windows
- `Check for Updates` checks GitHub Releases for a newer version
- `Quit TokenMeter` exits the app

Desktop settings are available from both the dashboard and the compact panel. They control:

- Codex and Antigravity root paths for desktop overview loading
- Theme mode (`system`, `dark`, or `light`)
- Tray source (`All`, `Codex`, or `Antigravity`), independent of the dashboard and compact panel selection
- Tray metric (`5H`, `Weekly`, `Both`, or `Today`) for Codex and All. All uses available Codex plan limits. Antigravity shows the current local day’s token total.
- Tray presentation (`Icon + text` or `Text only`). Each source has its own monochrome menu bar icon.

Build the desktop app with:

```bash
pnpm build:desktop
```

## Runtime Architecture

- Shared UI lives in `apps/dashboard`
- Browser preview data uses `/api/providers/:provider/overview`
- Desktop runtime data uses `get_provider_overview`
- The frontend selects the transport in `src/lib/provider-overview.ts`
- Desktop provider implementations live in `src-tauri/src/providers/`

## Release Position

TokenMeter should be treated as a local-first Tauri desktop app.
The browser runtime is useful for development and debugging, but the release artifact is the desktop bundle produced by `pnpm build:desktop`.

## Current Scope

The first desktop milestone covers:

- Native Tauri window shell
- Codex and Antigravity overview cards, charts, and session ledger
- All combines token usage by workspace and local date, shows each provider’s share for the selected period, and labels Codex rate limits and each session’s provider.
- Web and desktop data-source parity for the current dashboard contract

Deferred follow-up work:

- Auto-launch and background startup
- Live filesystem watching instead of refresh-driven loading
- Packaging, signing, and release polish
