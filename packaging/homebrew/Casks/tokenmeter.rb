cask "tokenmeter" do
  version "0.3.0"
  sha256 "5c7c8845f60064d65931f7a890d6231945b4f38aafcd64372252c3b30f126767"

  url "https://github.com/lteawoo/TokenMeter/releases/download/v#{version}/TokenMeter_#{version}_aarch64.dmg"
  name "TokenMeter"
  desc "Local-first desktop app for understanding Codex usage"
  homepage "https://github.com/lteawoo/TokenMeter"

  app "TokenMeter.app"
end
