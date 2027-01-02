import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";

import { environmentWithoutScreen } from "@melodic-software/browser-launcher/without-screen.ts";

const folder = mkdtempSync(join(tmpdir(), "command-"));
after(() => rmSync(folder, { recursive: true, force: true }));

const exampleOfRequest = join(
  import.meta.dirname,
  "../schemas/examples/feedback-request.approve.example.json",
);
type More = Readonly<Record<string, string>>;
const commandMilliseconds = 15_000;

function run(words: readonly string[], input = "", more: More = {}) {
  const { INIT_CWD: _own, ...env } = environmentWithoutScreen;
  const own = { XDG_STATE_HOME: join(folder, "state"), XDG_CONFIG_HOME: join(folder, "config") };
  const command = [join(import.meta.dirname, "screen-feedback.ts"), ...words];
  const { status, stdout, error } = spawnSync(process.execPath, command, {
    cwd: folder,
    env: { ...env, ...own, ...more },
    timeout: commandMilliseconds,
    input,
    encoding: "utf8",
  });
  if (error) {
    throw error;
  }
  return { status, stdout };
}

test("a wrong request says what is right, before anything starts", () => {
  for (const [words, says, input] of [
    [["lisen"], /--help/],
    [["listen", "--until", "3"], /--until/],
    [["reply", "-"], /looks like/, "[null]"],
  ] as const) {
    const { status, stdout } = run(words, input);
    assert.equal(status, 2, words.join(" "));
    assert.match(JSON.parse(stdout).refused, says, words.join(" "));
  }
});

const open = ["open", "http://127.0.0.1:9/", "--store"];
test("a store whose path is too long is refused in one sentence, and nothing is made", () => {
  const long = join(folder, "a".repeat(120));
  const { status, stdout } = run([...open, long]);
  assert.equal(status, 1);
  const { refused } = JSON.parse(stdout);
  assert.match(
    refused,
    /^The path of the store ".*" has \d+ bytes, and at most \d+ are possible: /,
  );
  assert.ok(refused.includes(long));
  assert.equal(existsSync(long), false);
});

test("a session that does not start says why and where the whole error is", () => {
  const store = join(folder, "other");
  mkdirSync(store);
  const database = new DatabaseSync(join(store, "feedback.sqlite"));
  database.exec("PRAGMA user_version = 99");
  database.close();
  const brokenAtOnce = `--import=data:text/javascript,${encodeURIComponent(
    'if (process.argv[1]?.endsWith("/process.ts")) throw new TypeError("It is broken.")',
  )}`;
  for (const [more, says] of [
    [{}, /^The session did not start: ".*" is a store of version 99\. /],
    [{ NODE_OPTIONS: brokenAtOnce }, /^The session did not start: It is broken\. /],
  ] as const) {
    const { status, stdout } = run([...open, store], "", more);
    assert.equal(status, 1);
    const { refused } = JSON.parse(stdout);
    assert.match(refused, says);
    const notes = join(store, "errors.txt");
    assert.ok(refused.endsWith(`The whole error is in "${notes}".`), refused);
    assert.doesNotMatch(refused, /\n|node:|\.ts:\d/);
    assert.match(readFileSync(notes, "utf8"), /\n\s+at /, "the trace is in the file");
  }
});

test("without a session nothing waits", () => {
  for (const words of [
    ["listen"],
    ["ack", "x"],
    ["reply", "c1", "done"],
    ["reply", "cards-1", "done"],
    ["request", exampleOfRequest],
    ["withdraw", "cards-1"],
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
  set("radius", "9");
  const { note, settings } = set("theme", "High contrast");
  assert.match(note, /kept as the theme "Neutral modified"/);
  assert.equal(settings.theme.now, "High contrast");
  assert.match(settings.theme.allowed, /^Neutral, .*, Neutral modified$/);
  assert.match(set("theme", "Neon").refused, /It can be: Neutral, .*, Neutral modified\./);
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
  run(["set", "windows.panel.position", "left"]);
  const set = JSON.parse(run(["set", "windows.panel.sideWidth", "30.5"]).stdout);
  assert.deepEqual(set.windows, { panel: { position: "left", sideWidth: 30.5 } });
  const { status, stdout } = run(["set", "windows.panel.position", "middle"]);
  assert.equal(status, 1);
  assert.match(JSON.parse(stdout).refused, /bottom-right, bottom-left/);
  assert.deepEqual(JSON.parse(run(["set", "windows.panel"]).stdout).windows, {});
});

test("started by npm, the folder of the caller counts, and below another program its own", () => {
  const caller = mkdtempSync(join(folder, "caller-"));
  const storeOf = (from: string, startedFor = folder): string => {
    const npm = { INIT_CWD: from, npm_package_json: join(startedFor, "package.json") };
    return JSON.parse(run(["comments"], "", npm).stdout).store;
  };
  const own = JSON.parse(run(["comments"]).stdout).store;
  assert.notEqual(storeOf(caller), own);
  assert.equal(storeOf(folder), own);
  assert.equal(storeOf(caller, caller), own);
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
