import assert from "node:assert/strict";
import { test } from "node:test";
import { dmgName, renderCask, renderTapReadme } from "./cask.mjs";

const sha = "a".repeat(64);

test("cask points at the release DMG with its checksum", () => {
  const c = renderCask({ version: "0.2.0", sha256: sha, owner: "kasun007", repo: "Spendly" });
  assert.match(c, /^cask "spendly" do\n  version "0\.2\.0"\n  sha256 "a{64}"/);
  assert.match(c, /url "https:\/\/github\.com\/kasun007\/Spendly\/releases\/download\/v#\{version\}\/Spendly_#\{version\}_universal\.dmg"/);
  assert.match(c, /app "Spendly\.app"/);
  assert.ok(c.endsWith("end\n"));
  assert.equal(dmgName("0.2.0"), "Spendly_0.2.0_universal.dmg");
});

test("cask inputs are checked", () => {
  assert.throws(() => renderCask({ version: "v0.2", sha256: sha, owner: "o", repo: "r" }));
  assert.throws(() => renderCask({ version: "0.2.0", sha256: "abc", owner: "o", repo: "r" }));
});

test("tap README has the install command", () => {
  assert.match(renderTapReadme({ owner: "kasun007", repo: "homebrew-spendly", appRepo: "Spendly" }), /brew tap kasun007\/spendly\nbrew trust kasun007\/spendly\nbrew install --cask spendly/);
});
