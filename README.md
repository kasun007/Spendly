<p align="center">
  <img src="docs/brand/spendly-logo.png" alt="Spendly" width="260">
</p>

<p align="center"><b>A private, offline-first expense tracker for your Mac, with a phone companion for receipts on the go.</b></p>

Spendly keeps all your financial records on **your own computer**. The phone app captures receipts, expenses and income (even with no connection) and sends them to the desktop over your home or office **Wi-Fi**. Nothing goes through the internet or a cloud account.

---

## Contents

1. [What you get](#what-you-get)
2. [How it fits together](#how-it-fits-together)
3. [Install the desktop app (macOS)](#1-install-the-desktop-app-macos)
4. [Install the phone app (Android)](#2-install-the-phone-app-android)
5. [iPhone](#iphone)
6. [Connect the phone to the desktop](#3-connect-the-phone-to-the-desktop)
7. [Optional: better receipt reading](#optional-better-receipt-reading)
8. [Your data, backups and privacy](#your-data-backups-and-privacy)
9. [Updating](#updating)
10. [Troubleshooting](#troubleshooting)
11. [For developers](#for-developers)
12. [Project structure and docs](#project-structure-and-docs)
13. [Licence](#licence)

---

## What you get

**Desktop app (the main app, macOS)**

- **Expenses**: add, edit, filter, group and export; coloured summary cards; optional vendor (for rent, fees…); repeat weekly or monthly; **saved expenses** you can add again in one click; foreign currency with your own exchange rate.
- **Receipt scanner**: import a photo or PDF of a receipt; Spendly reads the shop, date, total, VAT and **each line item**; you check and approve. Item names can be corrected once and are remembered.
- **Income**, **vendors**, **categories** (add your own, including income categories), **budgets** (overall and per category), **projects**.
- **Reports**: monthly income vs expenses, spending by category and vendor, VAT by quarter, and **item prices over time**; export to CSV or PDF.
- **Phone inbox**: everything sent from the phone waits for your approval before it counts.
- Automatic daily backups, light and dark themes, keyboard shortcuts.

**Phone app (Android)**

- Home dashboard with your balance, this month's income and expenses, savings, budgets and charts.
- Scan receipts with the camera, add expenses and income in a few taps, and keep project costs (a trip, a renovation) together.
- Works **offline**: everything is queued on the phone and sent automatically when the desktop is reachable.
- Transactions with search and filters, budgets, reports, categories, and notifications when the desktop approves something.

## How it fits together

```
 ┌──────────────┐   same Wi-Fi (no internet)   ┌────────────────────────┐
 │  Phone app   │  ──── receipts, expenses ──▶ │  Desktop app (Mac)     │
 │  (capture)   │  ◀─── totals, budgets ────── │  your records live here│
 └──────────────┘                              └────────────────────────┘
```

- The **desktop is the source of truth**. Your records are saved in a database on the Mac.
- The phone keeps a queue. If the Mac is off or you're out, it waits and sends later.
- Nothing from the phone counts until you **approve** it on the desktop.

---

## 1. Install the desktop app (macOS)

**You need:** a Mac with a recent version of macOS (developed and tested on macOS 27). The installer is universal, so it runs natively on both Apple silicon and Intel Macs.

### Easiest: with Homebrew

If you use [Homebrew](https://brew.sh), add the Spendly tap and install:

```bash
brew tap kasun007/spendly
brew trust kasun007/spendly      # Homebrew asks you to trust a tap once before using it
brew install --cask spendly
```

Then do step 3 below once (macOS asks you to confirm an app that isn't from the App Store) and
continue with step 4. Later versions: `brew upgrade --cask spendly`. Remove it with
`brew uninstall --cask spendly`; your records stay unless you add `--zap`, which also deletes them.

### Or: download the installer

1. **Get the installer** `Spendly_0.1.0_universal.dmg`:
   - from the project's GitHub **Releases** page, if one has been published, or
   - by building it yourself (see [Build the installers](#build-the-installers)). It's created in
     `desktop/src-tauri/target/universal-apple-darwin/release/bundle/dmg/`.
2. **Double-click** the `.dmg`, then drag **Spendly** into the **Applications** folder.
3. **Open Spendly from Applications the first time like this:**
   the app isn't signed with an Apple Developer certificate yet, so macOS blocks a normal double-click.
   - **Right-click** (or Control-click) **Spendly** › **Open** › **Open**, or
   - if macOS only offers *Move to Bin*: open **System Settings › Privacy & Security**, scroll down to the
     message about Spendly and click **Open Anyway**.

   You only need to do this once.
4. Spendly opens with **sample data** so you can look around. When you're ready, go to
   **Settings › Your data** and click **Remove sample data** to start with only your own records
   (you can bring the samples back there at any time).

> **Updating?** Quit Spendly, then drag the new version into Applications and choose **Replace**.
> Your records are stored separately (see [Your data](#your-data-backups-and-privacy)) and are kept.

## 2. Install the phone app (Android)

**You need:** an Android phone (Android 7 or later, 64-bit; almost every phone from the last 8 years).

1. **Get the APK file** `spendly-0.1.0.apk`:
   - from the GitHub **Releases** page, if published, or
   - by building it (see [Build the installers](#build-the-installers)). It's created in `mobile/dist/`.
2. **Copy it to your phone**: AirDrop isn't available for Android, so use a USB cable, Google Drive,
   email to yourself, or `adb install mobile/dist/spendly-0.1.0.apk` if you use Android developer tools.
3. On the phone, **tap the APK** to install it.
   Android will ask you to allow installing apps from that source (for example *Files* or *Drive*).
   Tap **Settings**, turn on **Allow from this source**, go back and tap **Install**.
4. If **Play Protect** warns that the app is from an unknown developer, tap **More details › Install anyway**.
   (The APK is built by you and isn't published on the Play Store, so Google doesn't recognise it.)
5. Open **Spendly** and continue with [Connect the phone to the desktop](#3-connect-the-phone-to-the-desktop).

> **Updating?** Install the new APK over the old one. You stay connected and anything waiting to be
> sent stays in the queue.

## iPhone

A standalone iPhone app isn't built yet. Until then you have two options:

- **Expo Go (works today, free).** Install **Expo Go** from the App Store and run the app from your Mac
  (see [Run the phone app from source](#run-the-phone-app-from-source)). Your Mac has to be running the
  development server on the same Wi-Fi, so this suits trying it out rather than daily use.
- **Native build (planned).** Building and installing a real iPhone app needs Xcode, CocoaPods, about
  10 GB of free disk space and an Apple ID signed in to Xcode. With a free Apple ID the app must be
  reinstalled every 7 days; a paid Apple Developer account ($99/year) removes that limit and allows
  TestFlight.

## 3. Connect the phone to the desktop

Do this once per phone.

1. Make sure the **Mac and the phone are on the same Wi-Fi network**.
2. On the Mac, open Spendly and click **Mobile Devices** in the sidebar.
3. Turn on **Mobile connectivity**. A **pairing QR code** appears.
   If macOS asks whether Spendly may accept incoming network connections, click **Allow**.
4. On the phone, open Spendly and tap **Pair with desktop**, then point the camera at the QR code.
5. The phone shows **Connected to <your Mac's name>**, and the phone appears in the desktop's
   Mobile Devices list.

**Using it day to day**

- Scan a receipt or add an expense or income on the phone.
- On the desktop, it appears in **Receipt Scanner** (receipts) or **Expenses › Drafts** / **Income** (typed entries).
- Check it and click **Approve**. The phone is told and updates its status.

To stop a phone connecting, click **Revoke** next to it in **Mobile Devices**.

## Optional: better receipt reading

Spendly reads receipt text with **Tesseract**, a free text-recognition program. Without it, receipts
still upload and you fill in the details yourself.

1. Install [Homebrew](https://brew.sh) if you don't have it.
2. In **Terminal**, run:
   ```bash
   brew install tesseract            # English
   brew install tesseract-lang       # optional: more languages, including Sinhala
   ```
3. Quit and reopen Spendly. **Settings › Receipt scanning** shows *Text recognition is installed*.

**AI assist (optional, off by default).** In **Settings** you can add your own Anthropic API key so
receipts that are hard to read get a second pass. Only the recognised **text** of the receipt is sent,
never the photo, and only after you turn it on. The key is stored in the macOS Keychain.

## Your data, backups and privacy

| What | Where |
|---|---|
| Your records (expenses, income, categories, budgets…) | `~/Library/Application Support/com.spendly.app/ledger.db` |
| Receipts and phone uploads | `~/Library/Application Support/com.spendly.app/mobile/` |
| Automatic daily backups | `~/Library/Application Support/com.spendly.app/backups/` |

- **Back up** or **restore** at any time from **Settings › Your data**. A backup is a single JSON file you can keep anywhere.
- Spendly also makes an automatic backup once a day when it starts and keeps the last 7 days
  (restore one with **Restore from backup…**).
- The phone talks to the desktop **only on your local network**. Use trusted Wi-Fi: traffic on the local
  network isn't encrypted yet.
- The phone's access token is stored in the phone's secure storage. You can also lock the phone app with
  your fingerprint, face or PIN (**Profile › Lock Spendly**).

## Updating

**Installed with Homebrew?** Run `brew upgrade --cask spendly`. Then update the phone app as below.

**Built it yourself?**

1. Pull the latest code: `git pull`
2. Rebuild the installers (see [Build the installers](#build-the-installers)).
3. Install the new **DMG** on the Mac (choose **Replace**) and the new **APK** on the phone (installs over the old one).

Install both when you update: new phone features often need the matching desktop version.

## Troubleshooting

| Problem | What to do |
|---|---|
| **"Spendly can't be opened"** or **"Apple could not verify…"** on the Mac | Right-click the app › **Open**, or **System Settings › Privacy & Security › Open Anyway** (see step 3 of the desktop install). |
| **Phone says the desktop can't be reached** | Check both are on the **same Wi-Fi** (not a guest network). Make sure **Mobile connectivity** is on in the desktop's Mobile Devices page. In **System Settings › Network › Firewall › Options**, allow **Spendly** to accept incoming connections. |
| **The Mac's address changed** (new router, different network) | On the phone: **Profile › Scan a new pairing code**, then scan the code in the desktop's Mobile Devices page. |
| **Receipt details are empty** | Install Tesseract (see [Optional: better receipt reading](#optional-better-receipt-reading)), then reopen Spendly. Clear, flat, well-lit photos read best. |
| **Android won't install the APK** | Allow installing from the app you opened it with (step 3), and tap **Install anyway** if Play Protect warns. Uninstall an older copy first only if Android says the package conflicts. |
| **Something sent from the phone isn't in my totals** | It's waiting for approval. Approve it in **Receipt Scanner**, **Expenses › Drafts** or **Income** on the desktop. |
| **Items are missing on an older scanned bill** | They're recovered automatically from the saved receipt the next time Spendly starts. |
| **Building the DMG fails with "hdiutil: couldn't unmount … Resource busy"** | macOS kept the temporary disk image open. Eject the `dmg.…` volume in Finder (or `hdiutil detach /dev/diskN` for the Spendly image only) and run the build again. |

---

## For developers

### Requirements

| Tool | Used for |
|---|---|
| **Node.js 20+** and npm | both apps |
| **Rust** (stable) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS) | desktop |
| **Android Studio** (provides the JDK and Android SDK) | building the Android APK |
| **Expo Go** on a phone (optional) | running the phone app from source |

Each app has its own `node_modules` (no workspaces), so the phone and desktop can use different React versions.

### Run the desktop app from source

```bash
cd desktop
npm install
npm run tauri dev      # the desktop app with hot reload
npm run dev            # the UI only, in a browser at http://localhost:1420 (sample data, no phone features)
```

### Run the phone app from source

```bash
cd mobile
npm install
npx expo start         # scan the QR code with Expo Go (Android) or the Camera app (iPhone)
```

Then pair it with the desktop as described in [Connect the phone to the desktop](#3-connect-the-phone-to-the-desktop).
On iPhone, allow Expo Go to access the **local network** when asked.

### Build the installers

```bash
# Mac installer (universal: Apple silicon + Intel)
cd desktop
rustup target add aarch64-apple-darwin x86_64-apple-darwin   # first time only
npm run build:dmg
# → desktop/src-tauri/target/universal-apple-darwin/release/bundle/dmg/Spendly_<version>_universal.dmg

# Android app
cd mobile
npm run build:apk
# → mobile/dist/spendly-<version>.apk
```

The APK is signed with a debug key, which is fine for your own phones. For the Play Store, use
`eas build -p android` with a proper upload key. The `mobile/android/` folder is generated from
`mobile/app.json` on every build and isn't committed: change `app.json` instead.

### Checks

```bash
# desktop
cd desktop
npm run typecheck
npm test
cargo test --manifest-path src-tauri/Cargo.toml

# phone
cd mobile
npm run typecheck
npm test
```

From the repository root, `npm run desktop:test` and `npm run mobile:typecheck` run the same checks.

### Releasing a new version

Releases are automated by [`scripts/release/release.mjs`](scripts/release/release.mjs). One command:

1. finds the commits since the last release tag (`vX.Y.Z`);
2. asks **Claude** (`claude-opus-5-5`) to choose the [semantic version](https://semver.org/) bump
   (major / minor / patch) and write a user-friendly changelog entry;
3. sets the new version in every place it's stored: the `package.json` and `package-lock.json`
   files, `tauri.conf.json`, `Cargo.toml` / `Cargo.lock`, and `mobile/app.json` (whose Android
   `versionCode` also goes up, so the new APK installs over the old one);
4. adds the entry to the top of [`CHANGELOG.md`](CHANGELOG.md);
5. commits `chore(release): vX.Y.Z` and creates the annotated tag `vX.Y.Z`;
6. optionally pushes and publishes a GitHub Release with the notes.

**One-time setup**

```bash
npm install                          # in the repository root: installs the Anthropic SDK
export ANTHROPIC_API_KEY=sk-ant-...  # your key from https://platform.claude.com
```

**Make a release** (from an up-to-date `main` with no uncommitted changes):

```bash
npm run release:dry-run              # preview the version and changelog; changes nothing
npm run release                      # bump, changelog, commit and tag (local only)
npm run release -- --push --github-release   # …and push it and publish the GitHub Release
```

| Option | What it does |
|---|---|
| `--dry-run` | Show the version and changelog entry without changing anything |
| `--bump patch\|minor\|major` | Choose the bump yourself instead of Claude |
| `--no-ai` | Don't call Claude: decide from [Conventional Commits](https://www.conventionalcommits.org/) prefixes (`feat:`, `fix:`, `BREAKING CHANGE`) |
| `--allow-major` | Allow going from 0.x to 1.0.0 (before 1.0, a breaking change bumps the minor version) |
| `--push` / `--github-release` | Push the commit and tag / also publish a GitHub Release (uses the `gh` CLI) |

**From GitHub, with one click:** add your key as the repository secret `ANTHROPIC_API_KEY`
(**Settings › Secrets and variables › Actions**), then go to **Actions › Release › Run workflow**. Pick
*auto* to let Claude decide the bump, and tick *Dry run* first if you want a preview.

**Good to know**

- The first release keeps the current version (0.1.0) and lists everything so far; later releases bump it.
- If anything fails part-way (for example the commit), the script restores every file and removes its
  commit, so nothing is half-released.
- Only commit messages and the list of changed files are sent to Claude, never the code or your data.
- Build the installers for the new version afterwards (see [Build the installers](#build-the-installers))
  and attach them to the GitHub Release with `gh release upload vX.Y.Z <file>`.
- Publish the Mac app to Homebrew with `npm run brew:publish`. It uploads the DMG to the release
  (if it isn't there yet), takes the checksum of the copy GitHub serves, and updates
  `Casks/spendly.rb` in the tap repository [kasun007/homebrew-spendly](https://github.com/kasun007/homebrew-spendly).
  Add `--dry-run` to preview the cask. The first time, `--create-tap` creates that repository.
- Check the release logic with `npm run release:test`.

## Project structure and docs

| Folder | What | Stack |
|---|---|---|
| [`desktop/`](desktop) | The main app and source of truth for records; also runs the local server the phone talks to | Tauri v2, React 19, TypeScript, Rust, SQLite |
| [`mobile/`](mobile) | Phone companion: capture, offline queue, dashboard | React Native, Expo SDK 58, TypeScript |
| [`shared/`](shared) | The phone ↔ desktop API types and shared seed data | TypeScript, JSON |
| [`docs/`](docs) | Requirements, technical design, UI spec, phone companion design, brand assets | Markdown |

- [Requirements](docs/requirements.md)
- [Technical design](docs/design.md)
- [UI design spec](docs/design-spec.md)
- [Phone companion design](docs/mobile-companion.md)
- [Desktop README](desktop/README.md) · [Phone README](mobile/README.md)

## Licence

Copyright © 2026 Kasun Wickramanayake

Spendly is free software: you can redistribute it and/or modify it under the terms of the
**GNU General Public License** as published by the Free Software Foundation, either **version 3** of the
License, or (at your option) any later version.

Spendly is distributed in the hope that it will be useful, but **without any warranty**; without even the
implied warranty of merchantability or fitness for a particular purpose. See the
[GNU General Public License](LICENSE) for more details.

In short: you may use, study, share and change Spendly. If you distribute it, or a modified version, you
must do so under the same licence and make the source code available.

Third-party libraries keep their own licences (MIT, Apache-2.0, ISC and BSD; the bundled Inter font is
under the SIL Open Font License 1.1). All are compatible with the GPL.
