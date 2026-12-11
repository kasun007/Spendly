import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CHANGELOG_HEADER,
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

test("semantic version bumps", () => {
  assert.deepEqual(parseVersion("v1.2.3"), { major: 1, minor: 2, patch: 3 });
  assert.throws(() => parseVersion("1.2"));
  assert.equal(nextVersion("1.2.3", "patch").version, "1.2.4");
  assert.equal(nextVersion("1.2.3", "minor").version, "1.3.0");
  assert.equal(nextVersion("1.2.3", "major").version, "2.0.0");
  // Before 1.0, breaking changes bump the minor version unless 1.0 is wanted.
  assert.deepEqual(nextVersion("0.4.2", "major"), { version: "0.5.0", effective: "minor" });
  assert.equal(nextVersion("0.4.2", "major", { allowMajor: true }).version, "1.0.0");
  assert.throws(() => nextVersion("1.0.0", "huge"));
});

test("version files keep their formatting", () => {
  const pkg = '{\n  "name": "spendly",\n  "version": "0.1.0",\n  "dependencies": { "x": "1.0.0" }\n}\n';
  assert.equal(setJsonVersion(pkg, "0.2.0"), pkg.replace('"version": "0.1.0"', '"version": "0.2.0"'));

  const lock = JSON.stringify({ name: "s", version: "0.1.0", packages: { "": { version: "0.1.0" }, "node_modules/x": { version: "9.9.9" } } });
  const l = JSON.parse(setLockVersion(lock, "0.2.0"));
  assert.equal(l.version, "0.2.0");
  assert.equal(l.packages[""].version, "0.2.0");
  assert.equal(l.packages["node_modules/x"].version, "9.9.9");

  const app = JSON.parse(setExpoVersion(JSON.stringify({ expo: { version: "0.1.0", android: { package: "p" }, ios: { buildNumber: "4" } } }), "0.2.0"));
  assert.equal(app.expo.version, "0.2.0");
  assert.equal(app.expo.android.versionCode, 2); // Android needs a higher code to install over the old APK
  assert.equal(app.expo.ios.buildNumber, "5");
  const app2 = JSON.parse(setExpoVersion(JSON.stringify({ expo: { version: "0.2.0", android: { versionCode: 7 } } }), "0.3.0"));
  assert.equal(app2.expo.android.versionCode, 8);

  const toml = '[package]\nname = "spendly"\nversion = "0.1.0"\n\n[dependencies]\nserde = { version = "1.0.0" }\nversion = "x"\n';
  const t = setCargoTomlVersion(toml, "0.2.0");
  assert.match(t, /\[package\]\nname = "spendly"\nversion = "0\.2\.0"/);
  assert.match(t, /serde = \{ version = "1\.0\.0" \}/);

  const cargoLock = '[[package]]\nname = "serde"\nversion = "1.0.0"\n\n[[package]]\nname = "spendly"\nversion = "0.1.0"\n';
  assert.match(setCargoLockVersion(cargoLock, "spendly", "0.2.0"), /name = "spendly"\nversion = "0\.2\.0"/);
  assert.match(setCargoLockVersion(cargoLock, "spendly", "0.2.0"), /name = "serde"\nversion = "1\.0\.0"/);
});

test("changelog entries: newest first, with compare links", () => {
  const e1 = renderEntry({ version: "0.1.0", date: "2026-12-01", summary: "First release.", sections: { Added: ["Expenses"], Fixed: [] } });
  assert.equal(e1, "## [0.1.0] - 2026-12-01\n\nFirst release.\n\n### Added\n\n- Expenses\n");
  const url = "https://github.com/kasun007/Spendly";
  const c1 = insertEntry("", e1, { version: "0.1.0", previousTag: null, repoUrl: url });
  assert.ok(c1.startsWith(CHANGELOG_HEADER));
  assert.match(c1, /\[0\.1\.0\]: https:\/\/github\.com\/kasun007\/Spendly\/releases\/tag\/v0\.1\.0/);

  const e2 = renderEntry({ version: "0.2.0", date: "2026-12-11", summary: "", sections: { Changed: ["Faster"] } });
  const c2 = insertEntry(c1, e2, { version: "0.2.0", previousTag: "v0.1.0", repoUrl: url });
  assert.ok(c2.indexOf("## [0.2.0]") < c2.indexOf("## [0.1.0]"));
  assert.ok(c2.indexOf("[0.2.0]: ") < c2.indexOf("[0.1.0]: "));
  assert.match(c2, /compare\/v0\.1\.0\.\.\.v0\.2\.0/);
  assert.throws(() => insertEntry(c2, e2, { version: "0.2.0", previousTag: "v0.1.0", repoUrl: url }), /already has/);
});

test("GitHub URLs from remotes", () => {
  assert.equal(githubUrl("https://github.com/kasun007/Spendly.git"), "https://github.com/kasun007/Spendly");
  assert.equal(githubUrl("git@github.com:kasun007/Spendly.git"), "https://github.com/kasun007/Spendly");
  assert.equal(githubUrl("https://gitlab.com/a/b.git"), null);
});

test("rule-based release from Conventional Commits", () => {
  const r = ruleBasedRelease([
    { subject: "feat(mobile): budgets tab", body: "" },
    { subject: "fix: totals off by one", body: "" },
    { subject: "Redesign the phone app", body: "" },
    { subject: "chore(release): v0.1.0", body: "" },
  ]);
  assert.equal(r.bump, "minor");
  assert.deepEqual(r.sections.Added, ["Budgets tab"]);
  assert.deepEqual(r.sections.Fixed, ["Totals off by one"]);
  assert.deepEqual(r.sections.Changed, ["Redesign the phone app"]);
  assert.equal(ruleBasedRelease([{ subject: "feat!: new storage format", body: "" }]).bump, "major");
  assert.equal(ruleBasedRelease([{ subject: "refactor: x", body: "BREAKING CHANGE: y" }]).bump, "major");
  assert.throws(() => ruleBasedRelease([]));
});

test("Claude's answer is validated", () => {
  const sections = { Added: ["A"], Changed: [], Fixed: [], Removed: [], Security: [], Documentation: [] };
  assert.ok(validateRelease({ bump: "minor", reason: "r", summary: "s", sections }));
  assert.throws(() => validateRelease({ bump: "huge", reason: "r", summary: "s", sections }));
  assert.throws(() => validateRelease({ bump: "minor", reason: "r", summary: "s", sections: { ...sections, Added: [] } }), /no entries/);
  assert.throws(() => validateRelease({ bump: "minor", reason: "r", summary: "s", sections: { Added: ["A"] } }));
});
