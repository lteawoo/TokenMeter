cask "tokenmeter" do
  version "0.5.0"
  sha256 "9ebe46d1341ad94eb14e2a24a829d864ecde6b61628c4d721a468e4a8bc2b636"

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
