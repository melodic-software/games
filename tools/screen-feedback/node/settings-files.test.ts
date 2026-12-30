import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";

import { openSettings } from "../core/open-settings.ts";
import { settingsFiles } from "./settings-files.ts";

function openIn(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "settings-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const files = settingsFiles(folder);
  return { files, settings: openSettings(files), path: join(folder, "screen-feedback.json") };
}

test("a file in the middle of an edit changes nothing, and is not written over", (t) => {
  const { settings, path } = openIn(t);
  settings.set("repository", "theme", "own");
  const half = '{ "theme": "own", "textSize": ';
  writeFileSync(path, half);
  settings.readAgain();
  assert.equal(settings.with({}).now.theme, "own");
  assert.match(settings.mistakesWith({}).join(), /screen-feedback\.json is not an object in JSON/);
  assert.throws(() => settings.set("repository", "textSize", 120), /Correct it first/);
  assert.equal(readFileSync(path, "utf8"), half);
});

test("an edit by hand is told at once", async (t) => {
  await using cleanUp = new AsyncDisposableStack();
  const { files, settings, path } = openIn(t);
  const heard = new EventTarget();
  settings.onChange(() => heard.dispatchEvent(new Event("change")));
  files.watch(settings.readAgain, cleanUp);
  const change = once(heard, "change", { signal: AbortSignal.timeout(5000) });
  writeFileSync(path, '{ "textSize": 120 }');
  await change;
  assert.equal(settings.with({}).from.textSize, "repository");
});
