cask "tokenmeter" do
  version "0.3.0"
  sha256 "03ef8764a9a803502b91edb3fd17eafaa682a249a0bbe037faee4ca919831e49"

  url "https://github.com/lteawoo/TokenMeter/releases/download/v#{version}/TokenMeter_#{version}_aarch64.dmg"
  name "TokenMeter"
  desc "Local-first desktop app for understanding Codex usage"
  homepage "https://github.com/lteawoo/TokenMeter"

  app "TokenMeter.app"
end
