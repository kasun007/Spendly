// The Homebrew cask for Spendly, as text. Pure (no I/O) so it can be unit-tested; the
// publisher (publish.mjs) fills in the version and the DMG's checksum.

/** The DMG file name Tauri produces for a universal macOS build. */
export const dmgName = (version) => `Spendly_${version}_universal.dmg`;

/** Casks/spendly.rb for a version, given the SHA-256 of the DMG on the GitHub Release. */
export function renderCask({ version, sha256, owner, repo }) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Not a version: ${version}`);
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`Not a SHA-256: ${sha256}`);
  const home = `https://github.com/${owner}/${repo}`;
  return `cask "spendly" do
  version "${version}"
  sha256 "${sha256}"

  url "${home}/releases/download/v#{version}/Spendly_#{version}_universal.dmg"
  name "Spendly"
  desc "Private, offline-first expense tracker with an Android companion app"
  homepage "${home}"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on :macos

  app "Spendly.app"

  zap trash: [
    "~/Library/Application Support/com.spendly.app",
    "~/Library/Caches/com.spendly.app",
    "~/Library/Preferences/com.spendly.app.plist",
    "~/Library/Saved Application State/com.spendly.app.savedState",
    "~/Library/WebKit/com.spendly.app",
  ]

  caveats <<~EOS
    Spendly isn't signed with an Apple Developer ID yet, so the first time you open it
    macOS will refuse. Open System Settings › Privacy & Security, click "Open Anyway"
    next to Spendly, then open it again. You only need to do this once per version.
  EOS
end
`;
}

/** README for the tap repository (shown on its GitHub page). */
export function renderTapReadme({ owner, repo, appRepo }) {
  const tap = `${owner}/${repo.toLowerCase().replace(/^homebrew-/, "")}`; // brew drops the "homebrew-" prefix
  return `# Homebrew tap for Spendly

[Spendly](https://github.com/${owner}/${appRepo}) is a private, offline-first expense tracker for macOS.

\`\`\`sh
brew tap ${tap}
brew trust ${tap}
brew install --cask spendly
\`\`\`

Update with \`brew upgrade --cask spendly\`. Remove with \`brew uninstall --cask spendly\`
(add \`--zap\` to also delete your Spendly data; make a backup first).

The cask in \`Casks/spendly.rb\` is updated automatically by \`npm run brew:publish\` in the
Spendly repository whenever a new version is released. Don't edit it by hand.
`;
}
