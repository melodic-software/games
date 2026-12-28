import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";

import { generate } from "../generate.ts";
import { house } from "../repository.ts";
import { askGit, run } from "../run.ts";

const check = "tools/repository-checks/commands/check.ts";
const list = "tools/repository-checks/commands/list.ts";
const toolbox = "tools/command-runner/commands/toolbox.ts";
const wrongRequest = 2;

const empty = mkdtempSync(join(tmpdir(), "quiet-"));
after(() => rmSync(empty, { recursive: true, force: true }));
askGit(empty, "init", "--quiet");
await generate(empty);

const say = (...words: string[]) => run(process.execPath, words, { cwd: house });

for (const words of [
  [check, "--help"],
  [check, "--files-only", "--root", empty],
  [list],
  [list, "--help"],
  [toolbox],
  [toolbox, "--help"],
]) {
  test(`a normal run says nothing on stderr: ${words.join(" ")}`, () => {
    const { status, errors } = say(...words);
    assert.deepEqual([status, errors], [0, ""]);
  });
}

const refusedRequests: [string[], number, RegExp][] = [
  [[check, "--nonsense"], wrongRequest, /--nonsense[\s\S]*npm run check/],
  [[check, "--only", "lamps"], wrongRequest, /Unknown --only target "lamps"/],
  [[check, "--tool-shard", "3/2"], wrongRequest, /Invalid --tool-shard "3\/2"/],
  [[list, "--nonsense"], wrongRequest, /--nonsense[\s\S]*npm run list/],
  [[toolbox, "no-such-tool"], wrongRequest, /Nothing is called "no-such-tool"/],
  [[toolbox, "--root", "no-such-folder"], wrongRequest, /There is no folder "no-such-folder"/],
];

for (const [words, expected, message] of refusedRequests) {
  test(`a wrong request gets advice and no stack trace: ${words.join(" ")}`, () => {
    const { status, errors } = say(...words);
    assert.equal(status, expected);
    assert.match(errors, message);
    assert.doesNotMatch(errors, /^\s+at /m);
  });
}
