cask "tokenmeter" do
  version "0.4.1"
  sha256 "e81c32ec5b913a38f683307f9dec48c91ec962a37da0f6608634ae33b02b806b"

  url "https://github.com/lteawoo/TokenMeter/releases/download/v#{version}/TokenMeter_#{version}_aarch64.dmg"
  name "TokenMeter"
  desc "Local-first desktop app for understanding Codex usage"
  homepage "https://github.com/lteawoo/TokenMeter"

  depends_on :macos

  app "TokenMeter.app"

  caveats <<~EOS
    TokenMeter is ad-hoc signed and not notarized by Apple.
    If macOS Gatekeeper blocks launch after install or upgrade, allow it once:
      xattr -dr com.apple.quarantine "#{appdir}/TokenMeter.app"
    Or try opening TokenMeter, open System Settings, select Privacy & Security, and click Open Anyway.
  EOS
end
