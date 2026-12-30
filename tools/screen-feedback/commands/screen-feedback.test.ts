import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const folder = mkdtempSync(join(tmpdir(), "command-"));
after(() => rmSync(folder, { recursive: true, force: true }));

function run(words: readonly string[], input = "", caller?: string) {
  const command = join(import.meta.dirname, "screen-feedback.ts");
  const { INIT_CWD: _own, ...env } = process.env;
  const { status, stdout } = spawnSync(process.execPath, [command, ...words], {
    cwd: folder,
    env: { ...env, XDG_STATE_HOME: join(folder, "state"), ...(caller && { INIT_CWD: caller }) },
    input,
    encoding: "utf8",
  });
  return { status, stdout };
}

test("a wrong request says what is right, before anything starts", () => {
  const wrong: readonly (readonly [readonly string[], RegExp, string?])[] = [
    [["answer", "1"], /working, done, declined, question/],
    [["answer", "1", "finished"], /working, done, declined, question/],
    [["answer", "1", "question"], /words that say why/],
    [["answer", "0", "done"], /whole number/],
    [["answer", "1", "done", "It", "is", "wider"], /in quotes/],
    [["answer", "-"], /\[\{"number":1/, '[{"number":1,"status":"done"},{"number":2}'],
    [["answer", "-"], /comment 2/, '[{"number":1,"status":"done"},{"number":2}]'],
    [["ack"], /in the answer of listen/],
    [["open"], /http:\/\/localhost/],
    [["open", "localhost:5173"], /http:\/\/localhost/],
    [["listen", "--for", "soon"], /--for is a whole number/],
    [["listen", "--fro", "3"], /--fro/],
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
    ["answer", "1", "done"],
    ["comments"],
    ["close"],
  ]) {
    const { status, stdout } = run(words);
    assert.equal(status, 1);
    assert.match(JSON.parse(stdout).refused, /Open a page first/);
  }
});

test("started through npm, the folder of the caller counts", () => {
  const caller = mkdtempSync(join(folder, "caller-"));
  const storeOf = (from?: string): string => JSON.parse(run(["comments"], "", from).stdout).store;
  assert.notEqual(storeOf(caller), storeOf());
  assert.equal(storeOf(folder), storeOf());
});

test("a question leaves nothing behind", () => {
  run(["comments"]);
  assert.equal(existsSync(join(folder, "state")), false);
});
