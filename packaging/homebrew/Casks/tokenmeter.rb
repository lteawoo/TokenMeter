cask "tokenmeter" do
  version "0.3.0"
  sha256 "274654f16dd86024812a548e56a80239e52669533a09f57671ad1b688d1cff8f"

  url "https://github.com/lteawoo/TokenMeter/releases/download/v#{version}/TokenMeter_#{version}_aarch64.dmg"
  name "TokenMeter"
  desc "Local-first desktop app for understanding Codex usage"
  homepage "https://github.com/lteawoo/TokenMeter"

  app "TokenMeter.app"
end
