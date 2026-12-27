import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { makeGame } from "../create-game/make-game.ts";
import { house } from "../repository.ts";
import { run } from "../run.ts";
import { addTool, merge, put, tryChecks } from "../try-checks.ts";

const { refuses, workshop } = tryChecks((root) => {
  makeGame(root, { folder: "games/kites", engine: "browser", mayBeSold: false });
  addTool(root, "counting");
});
const part = "libraries/counting";
const addForUnity = (root: string): void =>
  merge(root, `${part}/module.json`, {
    pieces: { typescript: { test: ["node", "--test"] }, unity: { notTested: "It is a try" } },
  });

refuses(
  "every way in which one file of settings does not fit",
  /game\.json It needs "title".*Follow games\/game\.schema\.json\n.*"stars".*Follow games\/game\.schema\.json/s,
  (root) => merge(root, "games/kites/game.json", { title: undefined, stars: 5 }),
);
refuses(
  "an example that does not fit its contract",
  /count\.example\.json It needs "count"\. Follow libraries\/counting\/schemas\/count\.schema\.json$/,
  (root) => put(root, `${part}/schemas/count.example.json`, {}),
);
refuses(
  "what an engine makes again, inside a tool",
  /counting\/unity\/Library\/ holds 1 files that Unity makes again/,
  (root) => {
    addForUnity(root);
    put(root, `${part}/unity/library/cache.txt`, "old\n");
  },
);
refuses(
  "a tool for an engine without the file that the engine asks for",
  /counting\/unity cannot be used by anybody\. Add package\.json/,
  (root) => {
    addForUnity(root);
    put(root, `${part}/unity/count.cs`, "class Count {}\n");
  },
);

test("a record names the exact file, and keeps what it said before", () => {
  const record = join(house, "tools/repository-checks/commands/record-asset.ts");
  const say = (...words: string[]) =>
    run("node", [record, "berry.svg", ...words], { cwd: workshop });
  put(workshop, "berry.svg", "<svg/>\n");
  const made = ["--made-with", "Pencil 2", "--made-from", "berry.txt"];
  const how = "http://cv.iptc.org/newscodes/digitalsourcetype/digitalCreation";
  const first = say("--owner", "Ada", "--license", "CC0-1.0", "--how", how, ...made);
  assert.deepEqual([first.status, first.output], [0, "Wrote berry.svg.license\n"]);
  put(workshop, "berry.svg", "<svg></svg>\n");
  assert.equal(say("--owner", "Grace").status, 0);
  const hash = createHash("sha256").update("<svg></svg>\n").digest("hex");
  const lines = readFileSync(join(workshop, "berry.svg.license"), "utf8").split("\n");
  assert.ok(lines.includes(`sha256: ${hash}`));
  assert.ok(lines.includes("SPDX-FileCopyrightText: Grace"));
  assert.ok(lines.includes("madeWith: Pencil 2"));
});

test("help comes before a complaint about a word that nobody knows", () => {
  const command = join(house, "tools/repository-checks/commands/list.ts");
  const asked = run("node", [command, "--nonsense", "--help"], { cwd: house });
  assert.deepEqual([asked.status, asked.errors], [0, ""]);
  const wrong = run("node", [command, "--nonsense"], { cwd: house });
  assert.deepEqual([wrong.status, wrong.output], [2, ""]);
  assert.ok(wrong.errors.endsWith(`\n\n${asked.output}`));
});
