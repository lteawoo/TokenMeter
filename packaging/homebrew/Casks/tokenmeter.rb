cask "tokenmeter" do
  version "0.5.0"
  sha256 "9ebe46d1341ad94eb14e2a24a829d864ecde6b61628c4d721a468e4a8bc2b636"

  url "https://github.com/lteawoo/TokenMeter/releases/download/v#{version}/TokenMeter_#{version}_aarch64.dmg"
  name "TokenMeter"
  desc "Local-first desktop app for understanding Codex usage"
  homepage "https://github.com/lteawoo/TokenMeter"

  depends_on :macos

  app "TokenMeter.app"

  postflight_steps do
    if_path_exists "TokenMeter.app", base: :appdir do
      run "/usr/bin/xattr",
          args:         ["-dr", "com.apple.quarantine", "{{appdir}}/TokenMeter.app"],
          must_succeed: false,
          print_stderr: false
    end
  end

  caveats <<~EOS
    TokenMeter is ad-hoc signed and not notarized by Apple.
    To allow launching without Gatekeeper errors, this cask clears the macOS quarantine attribute during installation.
    If macOS still blocks launch after install or upgrade, run:
      xattr -dr com.apple.quarantine "#{appdir}/TokenMeter.app"
    Or try opening TokenMeter, open System Settings, select Privacy & Security, and click Open Anyway.
  EOS
end
