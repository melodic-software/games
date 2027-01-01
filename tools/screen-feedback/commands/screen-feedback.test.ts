import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  const wrong: readonly (readonly [readonly string[], RegExp, string?])[] = [
    [["reply", "c1"], /in-progress, done, declined, question/],
    [["reply", "c1", "finished"], /in-progress, done, declined, question/],
    [["reply", "2", "done"], /key, such as c1, not "2"/],
    [["progress", " "], /Say what you do/],
    [["reply", "c1", "done", "It", "is", "wider"], /in quotes/],
    [["reply", "-"], /\[\{"comment":"c1"/, '[{"comment":"c1","status":"done"},{"comment":"c2"}'],
    [["reply", "-"], /with c2/, '[{"comment":"c1","status":"done"},{"comment":"c2"}]'],
    [["reply", "-"], /no "words"/, '[{"comment":"c1","status":"done","words":"It is wider"}]'],
    [["reply", "-"], /text for c1/, '[{"comment":"c1","status":"done","text":["It is wider"]}]'],
    [["reply", "-"], /looks like/, "[null]"],
    [["ack"], /in the answer of listen/],
    [["open"], /http:\/\/localhost/],
    [["open", "localhost:5173"], /http:\/\/localhost/],
    [["listen", "--timeout", "soon"], /--timeout is a whole number/],
    [["listen", "--until", "3"], /--until/],
    [["set"], /set textSize 120/],
    [["set", "font", "page", "--scope", "page"], /repository, user/],
    [["lisen"], /--help/],
    [["withdraw"], /Say which request/],
    [["withdraw", "c1 c2"], /called by its id/],
    [["request"], /feedback-request\.choose/],
    [["request", "-"], /Nothing was shown.*title: It is missing.*steps: It is missing/s, "{}"],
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
    [["set", "textSize", "95"], /80 to 160 in steps of 10/],
    [["set", "size", "90"], /There are: textSize/],
  ] as const) {
    const { status, stdout } = run(words);
    assert.equal(status, 1);
    assert.match(JSON.parse(stdout).refused, says);
  }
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
