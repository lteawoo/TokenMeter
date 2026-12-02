cask "tokenmeter" do
  version "0.4.0"
  sha256 "0cf611c6d40debbfb43aacee6ddf78a8f941a9175147a350425e6473b17c44d8"

  url "https://github.com/lteawoo/TokenMeter/releases/download/v#{version}/TokenMeter_#{version}_aarch64.dmg"
  name "TokenMeter"
  desc "Local-first desktop app for understanding Codex usage"
  homepage "https://github.com/lteawoo/TokenMeter"

  app "TokenMeter.app"
end
