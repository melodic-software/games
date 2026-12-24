import assert from "node:assert/strict";
import { existsSync, globSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { onlyPrograms, scratch } from "./fixtures/only-programs.ts";
import { claudeDraws, drawingOf, photographing } from "./fixtures/pretend-claude.ts";
import type { PictureBrief } from "./generated/picture-brief.ts";
import type { PictureRound } from "./generated/picture-round.ts";
import { run as make } from "./make-pictures.ts";
import { type Maker, type Order, OutOfUsage } from "./maker.ts";
import * as antigravity from "./makers/antigravity.ts";
import * as claudeDrawing from "./makers/claude-drawing.ts";
import * as codex from "./makers/codex.ts";
import { refuseWith, runProgram } from "./run-program.ts";

const contract = join(import.meta.dirname, "../contract");
const brief: PictureBrief = JSON.parse(
  readFileSync(join(contract, "picture-brief.example.json"), "utf8"),
);
const folderFor = (name: string): string => join(scratch, name);

const orders: Order[] = [];
const fakeMaker = (name: string, looksAt = 3): Maker => ({
  name,
  looksAt,
  async make(order) {
    orders.push(order);
    const file = join(order.workFolder, "any.svg");
    writeFileSync(file, drawingOf(name));
    return { file, origin: "A test", terms: "A test" };
  },
});
const empty: Maker = {
  name: "clay",
  looksAt: 3,
  async make() {
    throw new OutOfUsage("Nothing left this week.");
  },
};
const makers = [fakeMaker("ink"), fakeMaker("chalk")];
const usual = { brief, makers, picturesEach: 1, patience: 10 };
const doors = { call: () => Promise.reject(new Error("These makers need no tool.")) };
const readRound = (folder: string, name: string): PictureRound =>
  JSON.parse(readFileSync(join(folder, name, "round.json"), "utf8"));

test("A picture was replaced and its prompt was lost.", async (context) => {
  context.mock.method(console, "error", () => {});
  const folder = folderFor("twice");
  const first = await make({ ...usual, folder }, doors);
  const second = await make({ ...usual, folder }, doors);
  assert.deepEqual([first.name, second.name], ["brass-orchard-1", "brass-orchard-2"]);
  for (const { name } of [first, second]) {
    const saved = readRound(folder, name);
    assert.deepEqual(saved.brief, brief);
    assert.deepEqual(
      saved.pictures.map(({ maker, file, width, height }) => [maker, file, width, height]),
      [
        ["ink", "ink.svg", 30, 20],
        ["chalk", "chalk.svg", 30, 20],
      ],
    );
  }
});

test("A maker ran out of usage and nobody noticed.", async (context) => {
  const shout = context.mock.method(console, "error", () => {});
  const folder = folderFor("empty");
  const given = { ...usual, folder, makers: [empty, ...makers], picturesEach: 2 };
  const { pictures, missing } = await make(given, doors);
  assert.equal(pictures.length, 4);
  assert.deepEqual(missing, [{ maker: "clay", why: "Nothing left this week.", outOfUsage: true }]);
  const shouted = shout.mock.calls.filter(({ arguments: [words] }) => /CLAY IS OUT/.test(words));
  assert.equal(shouted.length, 1, "one reason is told once");
  await assert.rejects(make({ ...usual, folder, makers: [empty] }, doors), {
    message: "No maker gave a picture.\nclay: Nothing left this week.",
  });
  assert.deepEqual(readdirSync(folder), ["brass-orchard-1"]);
  assert.throws(() => refuseWith("You've hit your usage limit"), OutOfUsage);
});

test("Somebody with one program got nothing, or had nothing to choose from.", async (context) => {
  context.mock.method(console, "error", () => {});
  onlyPrograms(context, { claude: claudeDraws });
  const folder = folderFor("one-program");
  const three = [codex, antigravity, claudeDrawing];
  const given = { ...usual, folder, makers: three, picturesEach: 3 };
  const { pictures, missing } = await make(given, photographing);
  assert.deepEqual(
    pictures.map(({ maker, file, source = "" }) => [maker, basename(file), basename(source)]),
    [
      ["claude-drawing", "claude-drawing.png", "claude-drawing.svg"],
      ["claude-drawing", "claude-drawing-2.png", "claude-drawing-2.svg"],
      ["claude-drawing", "claude-drawing-3.png", "claude-drawing-3.svg"],
    ],
  );
  assert.deepEqual(
    missing.map(({ maker, why }) => [maker, why]),
    [
      ["codex", "codex is not installed here."],
      ["antigravity", "agy is not installed here."],
    ],
  );
  await assert.rejects(make({ ...given, makers: [codex, antigravity] }, photographing), {
    message: /codex is not installed here\.\nantigravity: agy is not/,
    exitCode: 3,
  });
});

test("A maker that cannot look at a picture was treated as if it had.", async (context) => {
  context.mock.method(console, "error", () => {});
  const folder = folderFor("references");
  const references = [folderFor("sky.png"), folderFor("shadows.png")];
  for (const path of references) {
    writeFileSync(path, drawingOf("reference"));
  }
  orders.length = 0;
  const looking = [fakeMaker("blind", 0), fakeMaker("ink", 2)];
  const { missing } = await make({ ...usual, folder, makers: looking, references }, doors);
  assert.deepEqual(
    orders.map((order) => order.references),
    [references],
  );
  assert.deepEqual(
    missing.map(({ maker, why }) => [maker, why]),
    [["blind", "It cannot look at 2 pictures, only at 0. It was not asked."]],
  );
  const saved = readRound(folder, "brass-orchard-1");
  const above = join("..", "..");
  assert.deepEqual(saved.references, [join(above, "sky.png"), join(above, "shadows.png")]);
});

test("A mistyped reference used up a subscription, and the round named it as seen.", async () => {
  const folder = folderFor("mistyped");
  const sky = folderFor("seen.png");
  const notes = folderFor("notes.json");
  writeFileSync(sky, drawingOf("sky"));
  writeFileSync(notes, "{}");
  orders.length = 0;
  for (const wrong of [folderFor("no-such-picture.png"), notes]) {
    const asking = make({ ...usual, folder, references: [sky, wrong] }, doors);
    await assert.rejects(asking, ({ message }) =>
      message.includes(`The reference ${wrong} cannot`),
    );
  }
  assert.deepEqual([orders, existsSync(folder)], [[], false]);
});

test("A program that never ended kept everybody waiting.", async (context) => {
  context.mock.method(console, "error", () => {});
  onlyPrograms(context, {
    claude: () => {
      const { spawn } = process.getBuiltinModule("node:child_process");
      const stays = ["-e", "setTimeout(() => {}, 6_000)"];
      spawn(process.execPath, stays, { detached: true, stdio: "inherit" }).unref();
      setTimeout(() => {}, 6_000);
      return "";
    },
  });
  const started = Date.now();
  const given = { ...usual, folder: folderFor("endless"), makers: [claudeDrawing], patience: 0.5 };
  await assert.rejects(make(given, photographing), /nothing within 0.5 seconds, and was stopped/);
  assert.ok(Date.now() - started < 5_000);
});

test("A program that ignored the stop went on unseen.", { timeout: 20_000 }, async (context) => {
  const { home } = onlyPrograms(context, {
    stubborn: () => {
      process.on("SIGTERM", () => {});
      setTimeout(() => {}, 15_000);
      const { writeFileSync } = process.getBuiltinModule("node:fs");
      writeFileSync(`${process.env["HOME"]}/ready`, `${process.pid}`);
      return "";
    },
  });
  const ready = join(home, "ready");
  const stopping = new AbortController();
  const order = { workFolder: scratch, signal: stopping.signal };
  const stopped = assert.rejects(runProgram("stubborn", [], order), /Time is up/);
  while (!existsSync(ready) || readFileSync(ready, "utf8") === "") {
    await wait(20, undefined, { signal: context.signal });
  }
  stopping.abort(new Error("Time is up."));
  await stopped;
  assert.throws(() => process.kill(Number(readFileSync(ready, "utf8")), 0), { code: "ESRCH" });
});

test("The tenth picture had no key, and typing 12 ranked pictures 1 and 2.", async (context) => {
  context.mock.method(console, "error", () => {});
  const folder = folderFor("too-many");
  orders.length = 0;
  await assert.rejects(make({ ...usual, folder, picturesEach: 5 }, doors), {
    message: /^brass-orchard has 10 pictures, but a round can have only 9/,
  });
  assert.deepEqual([orders, existsSync(folder)], [[], false], "nobody was asked");
  const [ink] = makers;
  assert.ok(ink);
  const { pictures } = await make({ ...usual, folder, makers: [ink], picturesEach: 9 }, doors);
  assert.equal(pictures.length, 9);
});

test("A key turned a subscription into a bill.", async (context) => {
  onlyPrograms(context, { show: () => Object.keys(process.env).join("\n") });
  process.env["PRETEND_API_KEY"] = "a key";
  context.after(() => {
    delete process.env["PRETEND_API_KEY"];
  });
  const order = { workFolder: scratch, signal: AbortSignal.timeout(10_000) };
  const { stdout } = await runProgram("show", [], order);
  assert.match(stdout, /^PATH$/m);
  assert.doesNotMatch(stdout, /API_KEY/);
});

test("a maker is called like its file, so a round names the one that was asked for", async () => {
  const folder = join(import.meta.dirname, "makers");
  const files = globSync("*.ts", { cwd: folder }).filter((file) => !file.endsWith(".test.ts"));
  assert.ok(files.length > 0);
  for (const file of files) {
    const maker: Maker = await import(join(folder, file));
    assert.equal(maker.name, basename(file, ".ts"));
  }
  assert.ok(existsSync(join(contract, "picture-round.example.json")));
});
