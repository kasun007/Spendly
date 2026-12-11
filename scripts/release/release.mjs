#!/usr/bin/env node
// Spendly release automation.
//
//   npm run release                    # decide the version with Claude, update files, changelog, commit, tag
//   npm run release -- --dry-run       # show what would happen; change nothing
//   npm run release -- --push --github-release
//
// Steps: read the commits since the last vX.Y.Z tag → ask Claude for the semantic-version bump and
// a user-facing changelog entry (structured JSON) → bump the version everywhere it's stored → prepend
// the entry to CHANGELOG.md → commit "chore(release): vX.Y.Z" → annotated tag vX.Y.Z → optionally
// push and publish a GitHub Release. See --help for every option.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  RELEASE_SCHEMA,
  SECTIONS,
  githubUrl,
  insertEntry,
  nextVersion,
  parseVersion,
  renderEntry,
  ruleBasedRelease,
  setCargoLockVersion,
  setCargoTomlVersion,
  setExpoVersion,
  setJsonVersion,
  setLockVersion,
  validateRelease,
} from "./lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MODEL = process.env.SPENDLY_RELEASE_MODEL ?? "claude-opus-5-5";

/** Every file that carries the app's version, and how to update it. Missing files are skipped. */
const VERSION_FILES = [
  ["package.json", setJsonVersion],
  ["package-lock.json", setLockVersion],
  ["desktop/package.json", setJsonVersion],
  ["desktop/package-lock.json", setLockVersion],
  ["desktop/src-tauri/tauri.conf.json", setJsonVersion],
  ["desktop/src-tauri/Cargo.toml", setCargoTomlVersion],
  ["desktop/src-tauri/Cargo.lock", (t, v) => setCargoLockVersion(t, "spendly", v)],
  ["mobile/package.json", setJsonVersion],
  ["mobile/package-lock.json", setLockVersion],
  ["mobile/app.json", setExpoVersion],
];

const HELP = `Spendly release

Usage: npm run release -- [options]

  --dry-run            Show the version and changelog entry; don't change any file, commit or tag.
  --bump <type>        Force major, minor or patch instead of letting Claude decide.
  --no-ai              Don't call Claude; use Conventional Commits rules (feat:, fix:, BREAKING CHANGE).
  --allow-major        Allow 0.x → 1.0.0. Otherwise a breaking change before 1.0 bumps the minor version.
  --push               Push the release commit and tag to origin.
  --github-release     Also publish a GitHub Release with the notes (needs the gh CLI; implies --push).
                       Pushing also syncs the GitHub About panel from .github/about.json.
  --branch <name>      Branch releases are made from (default: main).
  -h, --help           Show this help.

Claude needs credentials: ANTHROPIC_API_KEY, or a profile from \`ant auth login\`.
Model: ${MODEL} (override with SPENDLY_RELEASE_MODEL).`;

/* ---------- Small helpers ---------- */

function parseArgs(argv) {
  const o = { dryRun: false, bump: null, ai: true, allowMajor: false, push: false, githubRelease: false, branch: "main" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") o.dryRun = true;
    else if (a === "--bump") o.bump = argv[++i];
    else if (a === "--no-ai") o.ai = false;
    else if (a === "--allow-major") o.allowMajor = true;
    else if (a === "--push") o.push = true;
    else if (a === "--github-release") o.githubRelease = o.push = true;
    else if (a === "--branch") o.branch = argv[++i];
    else if (a === "-h" || a === "--help") o.help = true;
    else throw new Error(`Unknown option: ${a}\n\n${HELP}`);
  }
  if (o.bump && !["major", "minor", "patch"].includes(o.bump)) throw new Error("--bump must be major, minor or patch");
  return o;
}

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).trim();
const gitOk = (...args) => {
  try {
    return git(...args);
  } catch {
    return null;
  }
};
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
const step = (msg) => console.log(`\n▸ ${msg}`);
const today = () => new Date().toISOString().slice(0, 10);

/* ---------- Git ---------- */

function checkRepo(o) {
  const branch = git("rev-parse", "--abbrev-ref", "HEAD");
  if (branch !== o.branch) throw new Error(`Releases are made from "${o.branch}", but you're on "${branch}". Use --branch to override.`);
  const dirty = git("status", "--porcelain");
  if (dirty && !o.dryRun) throw new Error(`Commit or stash your changes first:\n${dirty}`);
  if (dirty) console.log("  (uncommitted changes present; fine for a dry run)");
  if (!o.dryRun && !gitOk("var", "GIT_COMMITTER_IDENT"))
    throw new Error('Git needs your name and email to commit: git config user.name "…" && git config user.email "…"');
  if (o.push) {
    git("fetch", "--quiet", "--tags", "origin", o.branch);
    const behind = Number(git("rev-list", "--count", `HEAD..origin/${o.branch}`));
    if (behind) throw new Error(`${o.branch} is ${behind} commit(s) behind origin. Pull first.`);
  }
}

/** The newest vX.Y.Z tag reachable from HEAD, or null before the first release. */
const lastTag = () => gitOk("describe", "--tags", "--abbrev=0", "--match", "v[0-9]*.[0-9]*.[0-9]*");

function commitsSince(tag) {
  const range = tag ? [`${tag}..HEAD`] : ["HEAD"];
  const raw = git("log", ...range, "--no-merges", "--format=%H%x1f%s%x1f%b%x1e");
  return raw
    .split("\x1e")
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [hash, subject, body] = r.split("\x1f");
      return { hash: hash.slice(0, 7), subject: subject.trim(), body: (body ?? "").replace(/\nCo-Authored-By:.*$/gim, "").trim() };
    });
}

/* ---------- Claude ---------- */

const SYSTEM = `You prepare releases for Spendly, an offline-first expense tracker: a macOS desktop app
(Tauri, React, Rust) that stores the records, and an Android companion app (React Native / Expo)
that captures receipts and expenses and syncs over local Wi-Fi.

From the commits and the list of changed files, decide the semantic-version bump and write the
changelog entry.

Bump rules (Semantic Versioning):
- major: a change that breaks existing users - data that no longer loads, a removed feature, or a
  phone/desktop API change that stops an older app version from working.
- minor: new user-visible features or capabilities, backwards compatible.
- patch: only fixes, internal changes, performance, documentation or build changes.

Changelog rules:
- Write for the people who use Spendly, not for developers: say what changed for them and why it
  matters, in plain words. No commit hashes, file paths, function names or library names unless a
  user would recognise them.
- One line per change, starting with a verb or the feature name. Combine related commits into one
  line; leave out purely internal changes (refactors, tests, tooling) unless that's all there is.
- Mark breaking changes with "**Breaking:**" at the start of the line.
- Put each line in exactly one section: ${SECTIONS.join(", ")}. Leave unused sections empty.
- summary: one or two sentences describing the release as a whole.`;

async function askClaude(commits, diffstat, previousTag, currentVersion) {
  let Anthropic;
  try {
    ({ default: Anthropic } = await import("@anthropic-ai/sdk"));
  } catch {
    throw new Error("The Anthropic SDK isn't installed. Run `npm install` in the repository root, or use --no-ai.");
  }
  const client = new Anthropic();
  const log = commits.map((c) => `- ${c.subject}${c.body ? `\n  ${c.body.replace(/\n/g, "\n  ")}` : ""}`).join("\n");
  const user = `Current version: ${currentVersion}
${previousTag ? `Changes since ${previousTag}` : "This is the first tagged release; these are all the changes so far"} (${commits.length} commits, newest first):

<commits>
${log}
</commits>

<changed_files>
${diffstat}
</changed_files>`;

  let response;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // If a safety classifier declines, re-run on Anthropic's recommended fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      output_config: { effort: "medium", format: { type: "json_schema", schema: RELEASE_SCHEMA } },
      messages: [{ role: "user", content: user }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError)
      throw new Error("Claude rejected the credentials. Set ANTHROPIC_API_KEY (or run `ant auth login`), or use --no-ai.");
    if (e instanceof Anthropic.RateLimitError) throw new Error("Claude is rate-limiting requests; try again in a minute.");
    if (e instanceof Anthropic.APIConnectionError) throw new Error("Couldn't reach the Claude API. Check the internet connection, or use --no-ai.");
    if (e instanceof Anthropic.APIError) throw new Error(`Claude API error ${e.status}: ${e.message}`);
    if (/credentials|api key|apiKey/i.test(String(e?.message)))
      throw new Error("No Claude credentials found. Set ANTHROPIC_API_KEY (or run `ant auth login`), or use --no-ai.");
    throw e;
  }
  if (response.stop_reason === "refusal")
    throw new Error(`Claude declined to write these notes (${response.stop_details?.category ?? "no category"}). Use --no-ai.`);
  if (response.stop_reason === "max_tokens") throw new Error("Claude's answer was cut off (max_tokens). Try again.");
  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  return { ...validateRelease(JSON.parse(text)), model: response.model };
}

/* ---------- Main ---------- */

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) return console.log(HELP);

  step("Checking the repository");
  checkRepo(o);
  const previousTag = lastTag();
  const currentVersion = JSON.parse(read("desktop/package.json")).version;
  parseVersion(currentVersion);
  console.log(`  Current version ${currentVersion}; last release ${previousTag ?? "none (this will be the first)"}`);
  // Point out files that drifted out of step; the release sets them all to the same version.
  for (const [rel] of VERSION_FILES) {
    if (!rel.endsWith(".json") || !existsSync(path.join(ROOT, rel))) continue;
    const data = JSON.parse(read(rel));
    const v = rel.endsWith("app.json") ? data.expo?.version : data.version;
    if (v !== currentVersion) console.log(`  ! ${rel} says ${v}; it will be set to the new version`);
  }

  const commits = commitsSince(previousTag);
  if (!commits.length) throw new Error(`Nothing to release: no commits since ${previousTag}.`);
  const diffstat = git("diff", "--stat=120", "--stat-graph-width=20", ...(previousTag ? [`${previousTag}..HEAD`] : [git("rev-list", "--max-parents=0", "HEAD").split("\n")[0], "HEAD"]));
  console.log(`  ${commits.length} commit(s) to release`);

  step(o.ai ? `Asking Claude (${MODEL}) for the version bump and changelog` : "Using commit-message rules (--no-ai)");
  const notes = o.ai ? await askClaude(commits, diffstat, previousTag, currentVersion) : ruleBasedRelease(commits);

  // The first release keeps the current version; later ones bump it.
  let version = currentVersion;
  if (previousTag) {
    const chosen = o.bump ?? notes.bump;
    const next = nextVersion(currentVersion, chosen, { allowMajor: o.allowMajor });
    version = next.version;
    console.log(`  Bump: ${chosen}${next.effective !== chosen ? ` → ${next.effective} (still before 1.0; --allow-major to go to 1.0.0)` : ""}${o.bump ? " (forced)" : ""}`);
    console.log(`  Why: ${notes.reason}`);
  } else if (o.bump) {
    console.log("  First release: keeping the current version; --bump is ignored.");
  }
  const tag = `v${version}`;
  if (gitOk("rev-parse", "-q", "--verify", `refs/tags/${tag}`)) throw new Error(`Tag ${tag} already exists.`);

  const entry = renderEntry({ version, date: today(), summary: notes.summary, sections: notes.sections });
  console.log(`\n${"─".repeat(60)}\n${entry}${"─".repeat(60)}`);

  if (o.dryRun) {
    console.log(`\nDry run: would release ${tag}. Nothing was changed.`);
    return;
  }

  // From here on files change; if anything fails, put them back so the tree is as it was.
  const touched = [];
  const changelogPath = path.join(ROOT, "CHANGELOG.md");
  const changelogExisted = existsSync(changelogPath);
  const startCommit = git("rev-parse", "HEAD");
  try {
    if (version !== currentVersion) {
      step(`Updating the version to ${version}`);
      for (const [rel, fn] of VERSION_FILES) {
        const file = path.join(ROOT, rel);
        if (!existsSync(file)) continue;
        const before = readFileSync(file, "utf8");
        const after = fn(before, version);
        if (after !== before) {
          writeFileSync(file, after);
          touched.push(rel);
          console.log(`  ${rel}`);
        }
      }
    }

    step("Updating CHANGELOG.md");
    const repoUrl = githubUrl(gitOk("remote", "get-url", "origin") ?? "");
    writeFileSync(changelogPath, insertEntry(changelogExisted ? readFileSync(changelogPath, "utf8") : "", entry, { version, previousTag, repoUrl }));
    touched.push("CHANGELOG.md");

    step(`Committing and tagging ${tag}`);
    git("add", "--", ...touched);
    git("commit", "--quiet", "-m", `chore(release): ${tag}`, "-m", notes.summary || `Release ${tag}.`);
    git("tag", "-a", tag, "-m", `Spendly ${tag}\n\n${entry}`);
    console.log(`  Commit ${git("rev-parse", "--short", "HEAD")} and tag ${tag} created`);
  } catch (e) {
    // Undo: drop the release commit if it was made (the tree was clean before), then restore files.
    if (git("rev-parse", "HEAD") !== startCommit) gitOk("reset", "--keep", startCommit);
    const tracked = touched.filter((f) => f !== "CHANGELOG.md" || changelogExisted);
    if (tracked.length) gitOk("checkout", "HEAD", "--", ...tracked);
    if (!changelogExisted) {
      gitOk("rm", "--cached", "--quiet", "--ignore-unmatch", "CHANGELOG.md");
      if (existsSync(changelogPath)) unlinkSync(changelogPath);
    }
    throw new Error(`${e.message}\n  The release was cancelled and the files were restored.`);
  }

  if (o.push) {
    step("Pushing to origin");
    git("push", "--quiet", "origin", `HEAD:${o.branch}`);
    git("push", "--quiet", "origin", tag);
    console.log(`  Pushed ${o.branch} and ${tag}`);
  }
  if (o.githubRelease) {
    step("Publishing the GitHub Release");
    const dir = mkdtempSync(path.join(tmpdir(), "spendly-release-"));
    const notesFile = path.join(dir, "notes.md");
    writeFileSync(notesFile, entry.split("\n").slice(2).join("\n")); // the heading is the release title
    execFileSync("gh", ["release", "create", tag, "--title", `Spendly ${tag}`, "--notes-file", notesFile, "--verify-tag"], { cwd: ROOT, stdio: "inherit" });
  }

  if (o.push) {
    // Keep the GitHub "About" panel (description, website, topics) in step with .github/about.json.
    step("Syncing the GitHub About panel");
    try {
      execFileSync("node", [path.join(ROOT, "scripts/github-about.mjs")], { cwd: ROOT, stdio: "inherit" });
    } catch {
      console.log("  ! Couldn't update the About panel (is `gh` logged in?). Run `npm run about:sync` later.");
    }
  }

  console.log(`\n✓ Released ${tag}.${o.push ? "" : ` Push it with: git push origin ${o.branch} ${tag}`}`);
  console.log("  Build the installers for it with: npm --prefix desktop run build:dmg && npm --prefix mobile run build:apk");
}

main().catch((e) => {
  console.error(`\n✗ ${e.message ?? e}`);
  process.exit(1);
});
