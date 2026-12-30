import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { environmentWithoutScreen } from "@melodic-software/browser-launcher/without-screen.ts";

const folder = mkdtempSync(join(tmpdir(), "command-"));
after(() => rmSync(folder, { recursive: true, force: true }));

function run(words: readonly string[], input = "", more: Readonly<Record<string, string>> = {}) {
  const command = join(import.meta.dirname, "screen-feedback.ts");
  const { INIT_CWD: _own, ...env } = environmentWithoutScreen;
  const { status, stdout } = spawnSync(process.execPath, [command, ...words], {
    cwd: folder,
    env: {
      ...env,
      XDG_STATE_HOME: join(folder, "state"),
      XDG_CONFIG_HOME: join(folder, "config"),
      ...more,
    },
    input,
    encoding: "utf8",
  });
  return { status, stdout };
}

test("a wrong request says what is right, before anything starts", () => {
  const wrong: readonly (readonly [readonly string[], RegExp, string?])[] = [
    [["answer", "c1"], /working, done, declined, question/],
    [["answer", "c1", "finished"], /working, done, declined, question/],
    [["answer", "2", "done"], /key, such as c1, not "2"/],
    [["answer", "c1", "done", "It", "is", "wider"], /in quotes/],
    [["answer", "-"], /\[\{"comment":"c1"/, '[{"comment":"c1","status":"done"},{"comment":"c2"}'],
    [["answer", "-"], /with c2/, '[{"comment":"c1","status":"done"},{"comment":"c2"}]'],
    [["answer", "-"], /no "text"/, '[{"comment":"c1","status":"done","text":"It is wider"}]'],
    [["answer", "-"], /looks like/, "[null]"],
    [["ack"], /in the answer of listen/],
    [["open"], /http:\/\/localhost/],
    [["open", "localhost:5173"], /http:\/\/localhost/],
    [["listen", "--for", "soon"], /--for is a whole number/],
    [["listen", "--fro", "3"], /--fro/],
    [["set"], /set theme own/],
    [["set", "theme", "own", "--in", "page"], /person, repository, session/],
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
    ["answer", "c1", "done"],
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
  const covered = JSON.parse(run(["set", "textSize", "130", "--in", "repository"]).stdout);
  assert.match(covered.note, /does not show/);
  const back = JSON.parse(run(["set", "textSize"]).stdout);
  assert.deepEqual([back.settings.textSize.now, back.settings.textSize.from], [130, "repository"]);

  for (const [words, says] of [
    [["set", "textSize", "95"], /80 to 160 in steps of 10/],
    [["set", "size", "90"], /There are: theme/],
    [["set", "theme", "own", "--in", "session"], /Open a page first/],
  ] as const) {
    const { status, stdout } = run(words);
    assert.equal(status, 1);
    assert.match(JSON.parse(stdout).refused, says);
  }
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
  assert.match(JSON.parse(stdout).refused, /not installed/);
});

test("a question leaves nothing behind", () => {
  run(["comments"]);
  assert.equal(existsSync(join(folder, "state")), false);
});
