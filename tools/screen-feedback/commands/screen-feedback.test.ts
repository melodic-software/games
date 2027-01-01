import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { setTimeout } from "node:timers/promises";

import { environmentWithoutScreen } from "@melodic-software/browser-launcher/without-screen.ts";

const folder = mkdtempSync(join(tmpdir(), "command-"));
after(() => rmSync(folder, { recursive: true, force: true }));

type More = Readonly<Record<string, string>>;
const commandMilliseconds = 15_000;

function howToRun(words: readonly string[], more: More = {}) {
  const { INIT_CWD: _own, ...env } = environmentWithoutScreen;
  const own = { XDG_STATE_HOME: join(folder, "state"), XDG_CONFIG_HOME: join(folder, "config") };
  return {
    words: [join(import.meta.dirname, "screen-feedback.ts"), ...words],
    given: { cwd: folder, env: { ...env, ...own, ...more }, timeout: commandMilliseconds },
  };
}
function run(asked: readonly string[], input = "", more: More = {}) {
  const { words, given } = howToRun(asked, more);
  const options = { ...given, input, encoding: "utf8" } as const;
  const { status, stdout, error } = spawnSync(process.execPath, words, options);
  if (error) {
    throw error;
  }
  return { status, stdout };
}

test("a wrong request says what is right, before anything starts", () => {
  const wrong: readonly (readonly [readonly string[], RegExp, string?])[] = [
    [["reply", "c1"], /in-progress, done, declined, question/],
    [["reply", "c1", "finished"], /in-progress, done, declined, question/],
    [["reply", "2", "done"], /key, such as c1, not "2"/],
    [["progress", " "], /Say what you do/],
    [["reply", "c1", "done", "It", "is", "wider"], /in quotes/],
    [["reply", "-"], /\[\{"comment":"c1"/, '[{"comment":"c1","status":"done"},{"comment":"c2"}'],
    [["reply", "-"], /with c2/, '[{"comment":"c1","status":"done"},{"comment":"c2"}]'],
    [["reply", "-"], /no "words"/, '[{"comment":"c1","status":"done","words":"It is wider"}]'],
    [["reply", "-"], /looks like/, "[null]"],
    [["ack"], /in the answer of listen/],
    [["open"], /http:\/\/localhost/],
    [["open", "localhost:5173"], /http:\/\/localhost/],
    [["listen", "--timeout", "soon"], /--timeout is a whole number/],
    [["listen", "--until", "3"], /--until/],
    [["set"], /set textSize 120/],
    [["set", "font", "page", "--scope", "page"], /repository, user/],
    [["lisen"], /--help/],
  ];
  for (const [words, says, input] of wrong) {
    const { status, stdout } = run(words, input);
    assert.equal(status, 2, words.join(" "));
    assert.match(JSON.parse(stdout).refused, says, words.join(" "));
  }
});

test("without a session nothing waits", () => {
  for (const words of [
    ["listen"],
    ["ack", "x"],
    ["reply", "c1", "done"],
    ["comments"],
    ["close"],
  ]) {
    const { status, stdout } = run(words);
    assert.equal(status, 1);
    assert.match(JSON.parse(stdout).refused, /Open a page first/);
  }
});

test("settings can be read and set before a page is open", () => {
  run(["set", "textSize", "90"]);
  const covered = JSON.parse(run(["set", "textSize", "130", "--scope", "repository"]).stdout);
  assert.match(covered.note, /does not show/);
  const back = JSON.parse(run(["set", "textSize"]).stdout);
  assert.deepEqual([back.settings.textSize.now, back.settings.textSize.from], [130, "repository"]);

  for (const [words, says] of [
    [["set", "textSize", "96"], /80 to 160 in steps of 5/],
    [["set", "size", "90"], /There are: theme, enter/],
  ] as const) {
    const { status, stdout } = run(words);
    assert.equal(status, 1);
    assert.match(JSON.parse(stdout).refused, says);
  }
});

test("a theme is set by its name, and what was changed before is kept and named", () => {
  const more = { XDG_CONFIG_HOME: join(folder, "themes of its own") };
  const set = (...words: string[]) => JSON.parse(run(["set", ...words], "", more).stdout);
  set("corners", "9");
  const { note, settings } = set("theme", "High contrast");
  assert.match(note, /kept as the theme "Neutral changed"/);
  assert.equal(settings.theme.now, "High contrast");
  assert.match(settings.theme.allowed, /^Neutral, .*, Neutral changed$/);
  assert.match(set("theme", "Neon").refused, /It can be: Neutral, .*, Neutral changed\./);
  assert.equal(set("surface", "#102030").settings.surface.now, "#102030");
  assert.match(set("surface", "navy").refused, /auto, or a color in small letters/);
});

test("the help names every look value and where own themes stand", () => {
  const { stdout } = run(["--help"]);
  for (const words of ["palette, colorScheme", "opacity\n", ".screen-feedback/themes/*.json"]) {
    assert.ok(stdout.includes(words), words);
  }
  assert.ok(stdout.includes(join(folder, "config", "screen-feedback", "themes")));
});

test("where a window stands can be set before a page is open", () => {
  run(["set", "windows.panel.place", "left"]);
  const set = JSON.parse(run(["set", "windows.panel.sideWidth", "30.5"]).stdout);
  assert.deepEqual(set.windows, { panel: { place: "left", sideWidth: 30.5 } });
  const { status, stdout } = run(["set", "windows.panel.place", "middle"]);
  assert.equal(status, 1);
  assert.match(JSON.parse(stdout).refused, /bottom-right, bottom-left/);
  assert.deepEqual(JSON.parse(run(["set", "windows.panel"]).stdout).windows, {});
});

test("what another program is just setting is not lost", async () => {
  const path = join(folder, ".screen-feedback", "settings.json");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.new`, '{ "font": "page" }');
  const { words, given } = howToRun(["set", "textSize", "90", "--scope", "repository"]);
  const second = spawn(process.execPath, words, given);
  const ended = once(second, "exit");
  await setTimeout(500);
  renameSync(`${path}.new`, path);
  assert.deepEqual(await ended, [0, null]);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { font: "page", textSize: 90 });
});

test("started through npm, the folder of the caller counts", () => {
  const caller = mkdtempSync(join(folder, "caller-"));
  const storeOf = (from?: string): string =>
    JSON.parse(run(["comments"], "", from ? { INIT_CWD: from } : {}).stdout).store;
  assert.notEqual(storeOf(caller), storeOf());
  assert.equal(storeOf(folder), storeOf());
});

test("without a browser the agent learns that something is missing here", () => {
  const { status, stdout } = run(["open", "http://127.0.0.1:1"], "", {
    PLAYWRIGHT_BROWSERS_PATH: folder,
    XDG_STATE_HOME: join(folder, "without"),
  });
  run(["close"], "", { XDG_STATE_HOME: join(folder, "without") });
  assert.equal(status, 3);
  assert.match(JSON.parse(stdout).refused, /not (?:installed|on PATH).* --attach /);
});

test("a question leaves nothing behind", () => {
  run(["comments"]);
  assert.equal(existsSync(join(folder, "state")), false);
});
