# TokenMeter

TokenMeter is a local-first macOS desktop app for tracking Codex and Antigravity usage on your machine.
It reads local session logs into a compact menu bar view and a desktop dashboard without sending usage data to an external hosted service.

<p align="center">
  <img src="./docs/menu-bar.png" alt="TokenMeter menu bar popover" width="31%" />
  <img src="./docs/dashboard.png" alt="TokenMeter desktop dashboard" width="66%" />
</p>

<p align="center">
  Compact menu bar check-ins and a desktop dashboard.
</p>

## Why TokenMeter

- Track Codex, Antigravity, or both together in the **All** view
- Filter by workspace to combine usage across providers working in the same directory
- Compare daily tokens by tool and select a date to see its model ranking. The Overview also shows the three most recent sessions.
- Configure the menu bar independently by source (`All`, `Codex`, or `Antigravity`), metric (`5H`, `Weekly`, `Both`, or `Today`), and style (`Icon + text` with per-source monochrome template icons, or `Text only`)
- Keep all data access and UI local to your machine

## What It Feels Like

TokenMeter is a lightweight developer utility rather than a hosted analytics service.
Click the menu bar item for a quick usage check. Right-click and choose **Open Dashboard** for daily trends, model rankings, and session details.

## Requirements

- macOS
- Local Codex (`~/.codex/sessions`) or Antigravity (`~/.gemini/antigravity-cli`) usage data on the same machine

## Installation

TokenMeter should be installed as a desktop app. Current release builds are ad-hoc signed for Apple Silicon macOS and are not notarized by Apple.

### Install Script (Recommended for Ad-Hoc Builds)

```bash
curl -fsSL https://raw.githubusercontent.com/lteawoo/TokenMeter/master/install.sh | sh
```

The script fetches the latest Apple Silicon DMG from GitHub Releases, checks its SHA-256 digest and bundle signature (`com.lteawoo.tokenmeter`), and installs `TokenMeter.app` into `/Applications`. Because `curl` does not attach `com.apple.quarantine`, the app launches without a Gatekeeper prompt.

To pin a release or change the destination directory, set `TOKENMETER_VERSION` or `TOKENMETER_INSTALL_DIR`:

```bash
curl -fsSL https://raw.githubusercontent.com/lteawoo/TokenMeter/master/install.sh \
  | TOKENMETER_VERSION=0.4.1 TOKENMETER_INSTALL_DIR="$HOME/Applications" sh
```

### Homebrew Tap

```bash
brew install --cask lteawoo/tokenmeter/tokenmeter
```

Because Homebrew attaches `com.apple.quarantine` to downloaded casks, allow the app once after installing or upgrading:

```bash
xattr -dr com.apple.quarantine /Applications/TokenMeter.app
```

Or install and allow in one line:

```bash
brew install --cask lteawoo/tokenmeter/tokenmeter && xattr -dr com.apple.quarantine /Applications/TokenMeter.app
```

If you prefer the GUI, try opening TokenMeter once, open **System Settings**, select **Privacy & Security**, and click **Open Anyway**.

To update an existing Homebrew installation:

```bash
brew update
brew upgrade --cask tokenmeter
```

The Homebrew tap lives in `lteawoo/homebrew-tokenmeter`.
The current cask installs the published Apple Silicon macOS build from GitHub Releases.

### OR GitHub Releases Download

Download the latest DMG from GitHub Releases and copy `TokenMeter.app` to `/Applications`:

```bash
open https://github.com/lteawoo/TokenMeter/releases/latest
```

Browser downloads also receive `com.apple.quarantine`, so use the same `xattr` or **Privacy & Security** step on first launch.

Current release artifact:

- `TokenMeter_0.4.1_aarch64.dmg`
- Apple Silicon macOS build

### Build From Source

If you want to run or package the app from this repository, you need:

- `pnpm`
- `Node.js 20+`
- Rust toolchain with `cargo`
- Xcode Command Line Tools on macOS

```bash
pnpm install
pnpm build:desktop
```

This produces the Tauri desktop bundle for TokenMeter.

### Run From Source In Development

```bash
pnpm dev:desktop
```

This starts the local desktop runtime for development.

## Notes

- TokenMeter is a desktop application, not an externally hosted web app
- The browser-based UI path exists for local development and debugging (`apps/dashboard/README.md`)
- Antigravity tracking reads local `transcript.jsonl` and `conversation_summaries.db` files and fetches 5H and Weekly quota groups in the background via `agy usage --json` when the `agy` CLI is available
- The Homebrew tap repository is `lteawoo/homebrew-tokenmeter`
- Release planning and distribution details live in [docs/release-strategy.md](./docs/release-strategy.md)
