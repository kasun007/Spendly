#!/usr/bin/env node
// Make the repository's GitHub "About" panel (description, website, topics) match
// .github/about.json. Edit that file, then run `npm run about:sync` (also run by releases).
// Uses the GitHub CLI's login (`gh auth login`); --dry-run shows the changes only.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dryRun = process.argv.includes("--dry-run");
const gh = (...args) => execFileSync("gh", args, { cwd: ROOT, encoding: "utf8" }).trim();

const want = JSON.parse(readFileSync(path.join(ROOT, ".github/about.json"), "utf8"));

// GitHub's rules: a description of up to 350 characters; up to 20 topics, each lowercase
// letters, digits and hyphens, at most 50 characters.
if (typeof want.description !== "string" || want.description.length > 350) throw new Error("description: up to 350 characters");
if (!Array.isArray(want.topics) || want.topics.length > 20) throw new Error("topics: up to 20");
for (const t of want.topics) if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(t)) throw new Error(`Invalid topic "${t}" (lowercase letters, digits and hyphens; max 50)`);

const have = JSON.parse(gh("repo", "view", "--json", "nameWithOwner,description,homepageUrl,repositoryTopics"));
const haveTopics = (have.repositoryTopics ?? []).map((t) => t.name ?? t.topic?.name).filter(Boolean);
const add = want.topics.filter((t) => !haveTopics.includes(t));
const remove = haveTopics.filter((t) => !want.topics.includes(t));

const args = [];
if (have.description !== want.description) args.push("--description", want.description);
if ((have.homepageUrl ?? "") !== (want.homepage ?? "")) args.push("--homepage", want.homepage ?? "");
for (const t of add) args.push("--add-topic", t);
for (const t of remove) args.push("--remove-topic", t);

console.log(`GitHub About for ${have.nameWithOwner}:`);
if (!args.length) {
  console.log("  already up to date");
  process.exit(0);
}
if (have.description !== want.description) console.log(`  description → ${want.description}`);
if ((have.homepageUrl ?? "") !== (want.homepage ?? "")) console.log(`  website     → ${want.homepage || "(none)"}`);
if (add.length) console.log(`  add topics  → ${add.join(", ")}`);
if (remove.length) console.log(`  remove      → ${remove.join(", ")}`);
if (dryRun) {
  console.log("Dry run: nothing changed.");
  process.exit(0);
}
gh("repo", "edit", have.nameWithOwner, ...args);
console.log("✓ Updated.");
