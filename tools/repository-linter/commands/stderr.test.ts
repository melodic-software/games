import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test, { after } from "node:test";

import { openToolbox } from "@melodic-software/command-runtime";

import { generate } from "../generate.ts";
import { house, openRepository } from "../repository.ts";
import { askGit, run } from "../run.ts";
import { useOwnSettings } from "../try-rules.ts";

const check = "tools/repository-linter/commands/check.ts";
const list = "tools/repository-linter/commands/list.ts";
const toolbox = "tools/command-runner/commands/toolbox.ts";
const wrongRequest = 2;

const empty = mkdtempSync(join(tmpdir(), "quiet-"));
after(() => rmSync(empty, { recursive: true, force: true }));
askGit(empty, "init", "--quiet");
useOwnSettings(empty);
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

test("a command whose reader leaves early, such as head, ends without an error", async () => {
  const { programs } = await openToolbox(house);
  const commands = [...programs.values()].map(({ start }) => [...start, "--help"]);
  assert.ok(commands.length > 0);
  for (const command of [[process.execPath, list], ...commands]) {
    const { errors } = run("sh", ["-c", '"$@" | true', "sh", ...command], { cwd: house });
    assert.doesNotMatch(errors, /EPIPE|broken pipe/i, command.join(" "));
  }
});

test("the list has one row for each module", () => {
  const [title = "", header = "", , ...rows] = say(list).output.trim().split(/\n+/);
  assert.equal(title, "# Modules");
  assert.match(header, /^\| Module \|/);
  const named = rows.map((row) => row.split(" | ")[0]?.replace("| ", ""));
  assert.deepEqual(
    named,
    openRepository(house).modules.map((folder) => basename(folder)),
  );
});

test("every command explains itself", () => {
  for (const name of ["commands/check", "commands/list", "commands/record-asset", "generate"]) {
    const command = `tools/repository-linter/${name}.ts`;
    const { status, output } = say(command, "--help");
    assert.equal(status, 0, name);
    assert.match(output, /npm run/, name);
    assert.equal(say(command, "--nonsense").status, wrongRequest, name);
  }
});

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
