import assert from "node:assert/strict";
import { once } from "node:events";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type TestContext, test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { openSettings } from "../core/open-settings.ts";
import { settingsFiles } from "./settings-files.ts";

function openIn(t: TestContext, begin: (path: string) => void = () => undefined) {
  const folder = mkdtempSync(join(tmpdir(), "settings-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const path = join(folder, ".screen-feedback", "settings.json");
  mkdirSync(dirname(path));
  begin(path);
  const files = settingsFiles(folder);
  return { files, settings: openSettings(files), path };
}

test("a file in the middle of an edit changes nothing, and is not written over", (t) => {
  const { settings, path } = openIn(t);
  settings.set("repository", "font", "page");
  const half = '{ "font": "page", "textSize": ';
  writeFileSync(path, half);
  settings.readAgain();
  assert.equal(settings.now().now.font, "page");
  assert.match(settings.mistakes().join(), /settings\.json is not an object in JSON/);
  assert.throws(() => settings.set("repository", "textSize", 120), /Correct it first/);
  assert.equal(readFileSync(path, "utf8"), half);
});

test("what another program is just setting is waited for, and both are kept", (t) => {
  const { settings, path } = openIn(t);
  writeFileSync(`${path}.new`, '{ "font": "page" }');
  const wait = t.mock.method(Atomics, "wait", () => {
    renameSync(`${path}.new`, path);
    return "timed-out";
  });
  settings.set("repository", "textSize", 90);
  assert.equal(wait.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { font: "page", textSize: 90 });
});

test("what a program left that was stopped while it set something is named, and stays", (t) => {
  const { settings, path } = openIn(t);
  writeFileSync(`${path}.new`, "");
  t.mock.method(Atomics, "wait", () => "timed-out");
  assert.throws(
    () => settings.set("repository", "textSize", 90),
    /settings\.json\.new is left from a program that was stopped/,
  );
  assert.deepEqual([existsSync(path), existsSync(`${path}.new`)], [false, true]);
});

function replace(path: string, text: string): void {
  writeFileSync(`${path}.tmp`, text);
  renameSync(`${path}.tmp`, path);
}

test("an edit by hand is told at once, also from an editor that puts a new file there", async (t) => {
  await using cleanUp = new AsyncDisposableStack();
  const { files, settings, path } = openIn(t, (file) => writeFileSync(file, "{}"));
  const heard = new EventTarget();
  settings.onChange(() => heard.dispatchEvent(new Event("change")));
  files.watch(settings.readAgain, cleanUp);
  for (const [save, size] of [
    [writeFileSync, 120],
    [replace, 130],
    [replace, 140],
  ] as const) {
    await setTimeout(50);
    const change = once(heard, "change", { signal: AbortSignal.timeout(5000) });
    save(path, JSON.stringify({ textSize: size }));
    await change;
    assert.equal(settings.now().now.textSize, size);
  }
});

test("a folder that comes, goes or comes again is followed, and none is made to watch it", async (t) => {
  await using cleanUp = new AsyncDisposableStack();
  const { files, settings, path } = openIn(t);
  const folder = dirname(path);
  rmSync(folder, { recursive: true });
  const heard = new EventTarget();
  settings.onChange(() => heard.dispatchEvent(new Event("change")));
  files.watch(settings.readAgain, cleanUp);
  assert.deepEqual(readdirSync(dirname(folder)), []);
  for (const size of [120, 130]) {
    const came = once(heard, "change", { signal: AbortSignal.timeout(5000) });
    mkdirSync(folder);
    writeFileSync(path, JSON.stringify({ textSize: size }));
    await came;
    assert.equal(settings.now().now.textSize, size);
    const went = once(heard, "change", { signal: AbortSignal.timeout(5000) });
    rmSync(folder, { recursive: true });
    await went;
    assert.equal(settings.now().now.textSize, 100);
  }
});

test("the line that tells an editor where the rules are is no mistake, and stays", (t) => {
  const rules = "./feedback-settings.schema.json";
  const { settings, path } = openIn(t, (file) =>
    writeFileSync(file, JSON.stringify({ $schema: rules, theme: "dark" })),
  );
  assert.deepEqual(settings.mistakes(), []);
  settings.set("repository", "textSize", 120);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), {
    $schema: rules,
    theme: "dark",
    textSize: 120,
  });
  assert.throws(() => settings.set("repository", "$schema", rules), /There is no setting/);
});

test("a file that is a link stays one, and what it leads to is written", (t) => {
  let real = "";
  const { settings, path } = openIn(t, (link) => {
    real = `${link}.real`;
    writeFileSync(real, '{ "font": "page" }');
    symlinkSync(real, link);
  });
  settings.set("repository", "textSize", 120);
  assert.equal(lstatSync(path).isSymbolicLink(), true);
  assert.deepEqual(JSON.parse(readFileSync(real, "utf8")), { font: "page", textSize: 120 });
});
