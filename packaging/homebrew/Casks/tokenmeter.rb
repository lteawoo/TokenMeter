cask "tokenmeter" do
  version "0.3.0"
  sha256 "811857a26abb356fd6555fca885739f346d2ef7cd5e3ee2a6e1147f065851a2d"

  url "https://github.com/lteawoo/TokenMeter/releases/download/v#{version}/TokenMeter_#{version}_aarch64.dmg"
  name "TokenMeter"
  desc "Local-first desktop app for understanding Codex usage"
  homepage "https://github.com/lteawoo/TokenMeter"

  app "TokenMeter.app"
end
