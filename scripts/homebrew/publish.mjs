#!/usr/bin/env node
// Publish the macOS app to Homebrew, so people can install it with
//
//   brew tap kasun007/spendly && brew trust kasun007/spendly && brew install --cask spendly
//
// For the current version (desktop/src-tauri/tauri.conf.json) this:
//   1. checks the GitHub Release vX.Y.Z exists (made by `npm run release -- --push --github-release`);
//   2. uploads the DMG to it, unless it's already there;
//   3. downloads the DMG back from GitHub and takes its SHA-256, so the cask matches exactly
//      what users will download;
//   4. writes Casks/spendly.rb in the tap repository <owner>/homebrew-spendly (via the GitHub API,
//      no clone needed). With --create-tap it creates that repository first.
//
// Needs the GitHub CLI, logged in (`gh auth login`). Build the DMG first:
//   npm --prefix desktop run build:dmg

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { githubUrl } from "../release/lib.mjs";
import { dmgName, renderCask, renderTapReadme } from "./cask.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DMG_DIR = "desktop/src-tauri/target/universal-apple-darwin/release/bundle/dmg";
const CASK_PATH = "Casks/spendly.rb";

const HELP = `Usage: npm run brew:publish [-- options]

  --dry-run      Show the cask that would be published; change nothing
  --create-tap   Create the tap repository <owner>/homebrew-spendly if it doesn't exist
  --replace-dmg  Re-upload the DMG even if the release already has one
  --dmg <path>   DMG to upload (default: ${DMG_DIR}/Spendly_<version>_universal.dmg)
  -h, --help     This help`;

function parseArgs(argv) {
  const o = { dryRun: false, createTap: false, replaceDmg: false, dmg: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") o.dryRun = true;
    else if (a === "--create-tap") o.createTap = true;
    else if (a === "--replace-dmg") o.replaceDmg = true;
    else if (a === "--dmg") o.dmg = argv[++i];
    else if (a === "-h" || a === "--help") o.help = true;
    else throw new Error(`Unknown option ${a}\n\n${HELP}`);
  }
  return o;
}

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts })?.trim() ?? "";
const ok = (cmd, args) => {
  try {
    run(cmd, args);
    return true;
  } catch {
    return false;
  }
};
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const step = (msg) => console.log(`\n▸ ${msg}`);

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) return console.log(HELP);

  if (!ok("gh", ["auth", "status"])) throw new Error("The GitHub CLI isn't logged in. Run: gh auth login");
  const remote = githubUrl(run("git", ["remote", "get-url", "origin"]));
  if (!remote) throw new Error("origin isn't a GitHub repository");
  const [owner, repo] = remote.replace("https://github.com/", "").split("/");
  const appRepo = `${owner}/${repo}`;
  const tapRepo = `${owner}/homebrew-spendly`;

  const { version } = JSON.parse(readFileSync(path.join(ROOT, "desktop/src-tauri/tauri.conf.json"), "utf8"));
  const tag = `v${version}`;
  const asset = dmgName(version);
  const dmg = path.resolve(ROOT, o.dmg ?? path.join(DMG_DIR, asset));
  console.log(`Spendly ${version} → Homebrew tap ${tapRepo}`);

  step(`Release ${tag}`);
  let assets;
  try {
    assets = JSON.parse(run("gh", ["release", "view", tag, "-R", appRepo, "--json", "assets"])).assets.map((a) => a.name);
  } catch {
    const msg = `There's no GitHub Release ${tag} yet. Make one first: npm run release -- --push --github-release`;
    if (!o.dryRun) throw new Error(msg);
    console.log(`  ! ${msg}`);
    assets = [];
  }
  const hasDmg = assets.includes(asset);
  if (hasDmg && !o.replaceDmg) console.log(`  Already has ${asset}`);
  else {
    if (!existsSync(dmg)) throw new Error(`${path.relative(ROOT, dmg)} not found. Build it: npm --prefix desktop run build:dmg`);
    if (path.basename(dmg) !== asset) throw new Error(`The DMG must be named ${asset} (the cask's download URL uses that name)`);
    if (o.dryRun) console.log(`  Would upload ${path.relative(ROOT, dmg)}`);
    else {
      run("gh", ["release", "upload", tag, dmg, "-R", appRepo, ...(hasDmg ? ["--clobber"] : [])], { stdio: ["ignore", "inherit", "inherit"] });
      console.log(`  Uploaded ${asset}`);
    }
  }

  step("Checksum");
  let digest;
  if (o.dryRun && !hasDmg) {
    digest = sha256(dmg);
    console.log(`  ${digest} (local file; would be checked against GitHub's copy)`);
  } else {
    const tmp = mkdtempSync(path.join(tmpdir(), "spendly-brew-"));
    try {
      run("gh", ["release", "download", tag, "-R", appRepo, "-p", asset, "-D", tmp]);
      digest = sha256(path.join(tmp, asset));
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    console.log(`  ${digest} (of the DMG GitHub serves)`);
  }

  const cask = renderCask({ version, sha256: digest, owner, repo });
  if (o.dryRun) {
    console.log(`\n${"─".repeat(60)}\n${cask}${"─".repeat(60)}\nDry run: nothing was published.`);
    return;
  }

  step(`Tap ${tapRepo}`);
  if (!ok("gh", ["repo", "view", tapRepo, "--json", "name"])) {
    if (!o.createTap) throw new Error(`${tapRepo} doesn't exist. Run again with --create-tap to create it (a public repository).`);
    run("gh", ["repo", "create", tapRepo, "--public", "--description", "Homebrew tap for Spendly, the private expense tracker"]);
    console.log("  Created");
    putFile(tapRepo, "README.md", renderTapReadme({ owner, repo: "homebrew-spendly", appRepo: repo }), "Add the README");
  }
  const changed = putFile(tapRepo, CASK_PATH, cask, `spendly ${version}`);
  console.log(changed ? `  Updated ${CASK_PATH} to ${version}` : `  ${CASK_PATH} is already at ${version}`);

  console.log(`\n✓ Install with: brew tap ${owner}/spendly && brew trust ${owner}/spendly && brew install --cask spendly`);
}

/** Create or update a file in a GitHub repository through the contents API. False if unchanged. */
function putFile(repoName, file, content, message) {
  let existing = null;
  try {
    existing = JSON.parse(run("gh", ["api", `repos/${repoName}/contents/${file}`]));
  } catch {
    // new file
  }
  if (existing && Buffer.from(existing.content, "base64").toString("utf8") === content) return false;
  const body = { message, content: Buffer.from(content).toString("base64"), ...(existing ? { sha: existing.sha } : {}) };
  run("gh", ["api", "-X", "PUT", `repos/${repoName}/contents/${file}`, "--input", "-"], { input: JSON.stringify(body), stdio: ["pipe", "pipe", "pipe"] });
  return true;
}

main().catch((e) => {
  console.error(`\n✗ ${e.message}`);
  process.exit(1);
});
