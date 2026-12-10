# Homebrew Tap Plan

## Recommendation

Use the shared tap repository:

- Repository: `lteawoo/homebrew-tap`
- Install command:

```bash
brew install --cask lteawoo/tap/tokenmeter
```

The cask clears `com.apple.quarantine` automatically during installation (`postflight_steps`). If macOS still blocks launch, allow it manually once:

```bash
xattr -dr com.apple.quarantine /Applications/TokenMeter.app
```

Update command:

```bash
brew update
brew upgrade --cask tokenmeter
```

This keeps the app source repository and the Homebrew packaging repository separate.
The current repository includes a ready-to-publish cask at [packaging/homebrew/Casks/tokenmeter.rb](../packaging/homebrew/Casks/tokenmeter.rb).
The tap repository is now published at `lteawoo/homebrew-tap`.

## Why A Separate Tap Repo

- Homebrew tap updates stay isolated from product code changes
- Cask-only maintenance is simpler
- The repository naming matches Homebrew conventions for shorter tap commands
- GitHub Releases in `lteawoo/TokenMeter` can remain the source of release DMG artifacts

## Ad-Hoc Signing And Gatekeeper Notes

Current TokenMeter releases use ad-hoc signing (`signingIdentity: "-"`) and are not notarized by Apple.

- Modern Homebrew attaches `com.apple.quarantine` to downloaded casks and no longer provides `--no-quarantine`.
- The cask clears `com.apple.quarantine` in declarative `postflight_steps` and documents this transparently in `caveats` along with the manual `xattr` and **System Settings** fallbacks.
- Users who want an install path without a Gatekeeper prompt can use the root [install.sh](../install.sh) script documented in [README.md](../README.md).

## Recommended Repository Layout

```text
homebrew-tap/
  Casks/
    tokenmeter.rb
  README.md
```

## Current Cask

The current cask lives at [packaging/homebrew/Casks/tokenmeter.rb](../packaging/homebrew/Casks/tokenmeter.rb).
It points at the latest published GitHub Release DMG asset and its SHA256.

## Notes For The Cask

- The final DMG filename must match the actual Tauri release artifact
- `sha256` must be updated for every release
- If you ship multiple macOS architectures, decide whether to use:
  - one universal artifact
  - architecture-specific `on_arm` and `on_intel` blocks
- If TokenMeter needs extra uninstall or zap steps later, add them only after real user data paths are confirmed

## Release Flow

1. Publish a GitHub Release in `lteawoo/TokenMeter`.
2. Update `Casks/tokenmeter.rb` in `lteawoo/homebrew-tap`.
3. Commit and push the tap repository.
4. Validate with:

```bash
brew uninstall --cask tokenmeter || true
brew install --cask lteawoo/tap/tokenmeter
brew upgrade --cask tokenmeter
```

## Open Questions

- Will the release artifact be universal, arm64-only, or dual-arch
- Whether Homebrew should stay on a custom tap permanently or later target a broader cask submission
