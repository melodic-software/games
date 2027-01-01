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

import type { Theme } from "../core/built-in.ts";
import { memorySettings } from "../core/fixtures/memory-settings.ts";
import { openSettings } from "../core/open-settings.ts";
import { readTheme, textOfTheme } from "../core/theme-file.ts";
import { settingsPlaceSuite } from "./conformance/settings-place.ts";
import { settingsFiles } from "./settings-files.ts";

function newFolder(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "settings-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  return folder;
}

settingsPlaceSuite("in files", (t) => {
  const folder = newFolder(t);
  return () => settingsFiles(folder);
});
settingsPlaceSuite("in memory", () => {
  const place = memorySettings();
  return () => place;
});

function openIn(t: TestContext, begin: (path: string) => void = () => undefined) {
  const folder = newFolder(t);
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

test("names that this version does not know are told, and everything else holds and stays", (t) => {
  const given = {
    letters: false,
    marks: false,
    mainColor: "opposite",
    windows: { panel: { place: "loose", isFolded: false, sideWidth: 30 } },
  };
  const { settings, path } = openIn(t, (file) => writeFileSync(file, JSON.stringify(given)));
  const { now, windows } = settings.now();
  assert.equal(now.marks, false);
  assert.deepEqual(windows["panel"], { sideWidth: 30 });
  const mistakes = settings.mistakes().join("\n");
  for (const name of ["letters", "mainColor", "windows.panel"]) {
    assert.match(mistakes, new RegExp(name));
  }
  settings.set("repository", "windows.panel", { isCollapsed: false });
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), {
    ...given,
    windows: { panel: { ...given.windows.panel, isCollapsed: false } },
  });
});

test("the line that tells an editor where the rules are is no mistake, and stays", (t) => {
  const rules = "./feedback-settings.schema.json";
  const { settings, path } = openIn(t, (file) =>
    writeFileSync(file, JSON.stringify({ $schema: rules, theme: "Light" })),
  );
  assert.deepEqual(settings.mistakes(), []);
  settings.set("repository", "textSize", 120);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), {
    $schema: rules,
    theme: "Light",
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

function openThemes(t: TestContext) {
  const { path, ...others } = openIn(t);
  const ofUser = join(process.env.XDG_CONFIG_HOME ?? "", "screen-feedback", "themes");
  const ofRepository = join(dirname(path), "themes");
  return {
    ...others,
    ofUser,
    ofRepository,
    write(name: string, theme: Theme | string, folder = ofUser): void {
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, name), typeof theme === "string" ? theme : textOfTheme(theme));
    },
    read: (name: string): Theme | undefined =>
      readTheme(readFileSync(join(ofUser, name), "utf8"), name).theme,
  };
}
const themesOf = ({ now }: Pick<ReturnType<typeof openSettings>, "now">): string[] =>
  now()
    .themes.filter(({ from }) => from !== "tool")
    .map(({ name, from }) => `${name} of ${from}`);

test("a new theme gets a file named after it, and never takes the file of another", (t) => {
  const { settings, write, read, ofUser } = openThemes(t);
  const [other, broken] = [{ name: "Other", values: {} }, "{ broken"];
  write("neon-light.json", other);
  write("neon-light-2.json", broken);
  for (const name of ["Neon & light", "!!", "Über 2"]) {
    settings.keepTheme("user", { name, values: {} });
  }
  assert.deepEqual(readdirSync(ofUser).toSorted(), [
    "neon-light-2.json",
    "neon-light-3.json",
    "neon-light.json",
    "theme.json",
    "über-2.json",
  ]);
  assert.deepEqual(read("neon-light.json"), other);
  assert.equal(readFileSync(join(ofUser, "neon-light-2.json"), "utf8"), broken);
});

test("the name in the file counts, and the theme is written back into that file", (t) => {
  const { settings, write, read, ofUser } = openThemes(t);
  write("a.json", { name: "Neon", values: {} });
  settings.keepTheme("user", { name: "Neon", values: { radius: 9 } });
  assert.deepEqual(readdirSync(ofUser), ["a.json"]);
  assert.deepEqual(read("a.json"), { name: "Neon", values: { radius: 9 } });
});

test("the themes of the repository lie beside its settings, and are for everybody", (t) => {
  const { settings, write, ofRepository } = openThemes(t);
  settings.keepTheme("repository", { name: "Ours", values: {} });
  assert.deepEqual(readdirSync(ofRepository), ["ours.json"]);
  write("ours.json", { name: "Ours", values: {} });
  settings.readAgain();
  assert.deepEqual(themesOf(settings), ["Ours of user"], "that of the person covers it");
});

test("two files with one name are told, and the first counts", (t) => {
  const { settings, write } = openThemes(t);
  write("b.json", { name: "Neon", values: { radius: 2 } });
  write("a.json", { name: "Neon", values: { radius: 1 } });
  settings.readAgain();
  assert.deepEqual(settings.mistakes(), [
    'themes/a.json and themes/b.json have the same name, "Neon". The first one counts.',
  ]);
  settings.set("user", "theme", "Neon");
  assert.equal(settings.now().now.radius, 1);
});

test("a theme in the middle of an edit keeps what it said, and is not written over", (t) => {
  const { settings, write, ofUser } = openThemes(t);
  write("neon.json", { name: "Neon", values: { radius: 9 } });
  settings.set("user", "theme", "Neon");
  const half = textOfTheme({ name: "Neon", values: { radius: 99 } });
  write("neon.json", half);
  settings.readAgain();
  assert.equal(settings.now().now.radius, 9);
  assert.deepEqual(settings.mistakes(), [
    'themes/neon.json: "radius" cannot be 99. It can be: 0 to 20 in steps of 1.',
  ]);
  for (const change of [
    () => settings.keepTheme("user", { name: "Neon", values: {} }),
    () => settings.dropTheme("user", "Neon"),
  ]) {
    assert.throws(change, /neon\.json: .*Correct it first/);
  }
  assert.equal(readFileSync(join(ofUser, "neon.json"), "utf8"), half);
  rmSync(join(ofUser, "neon.json"));
  settings.readAgain();
  assert.deepEqual(themesOf(settings), [], "a file that is gone says nothing more");
});

test("themes are heard from folders that appear, go and come again, and none is made to watch it", async (t) => {
  await using cleanUp = new AsyncDisposableStack();
  const { files, settings, write, ofUser, ofRepository } = openThemes(t);
  const heard = new EventTarget();
  settings.onChange(() => heard.dispatchEvent(new Event("change")));
  rmSync(dirname(ofRepository), { recursive: true });
  files.watch(settings.readAgain, cleanUp);
  assert.deepEqual([dirname(ofUser), dirname(ofRepository)].map(existsSync), [false, false]);
  const neon = { name: "Neon", values: {} };
  for (const [change, wanted] of [
    [() => write("neon.json", neon, ofRepository), ["Neon of repository"]],
    [() => write("ours.json", { ...neon, name: "Ours" }, ofRepository), "Ours of repository"],
    [() => rmSync(ofRepository, { recursive: true }), []],
    [() => write("neon.json", neon, ofRepository), ["Neon of repository"]],
    [() => write("neon.json", neon, ofUser), ["Neon of user"]],
  ] as const) {
    await setTimeout(50);
    const signal = AbortSignal.timeout(5000);
    const isThere = (): boolean =>
      typeof wanted === "string"
        ? themesOf(settings).includes(wanted)
        : JSON.stringify(themesOf(settings)) === JSON.stringify(wanted);
    change();
    while (!isThere()) {
      await once(heard, "change", { signal });
    }
  }
});
