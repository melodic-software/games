import assert from "node:assert/strict";
import { existsSync, globSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { openRound } from "../../node/candidates/round-file.ts";
import { onlyPrograms, scratch } from "../../node/fixtures/only-programs.ts";
import { claudeDraws, drawingOf, photographing } from "../../node/fixtures/pretend-claude.ts";
import type { ImageBrief } from "../../node/generated/image-brief.ts";
import type { ImagePick } from "../../node/generated/image-pick.ts";
import type { ImageRound } from "../../node/generated/image-round.ts";
import { type ImageGenerator, type Order, OutOfUsage } from "../../node/generation/provider.ts";
import * as antigravity from "../../node/generation/providers/antigravity.ts";
import * as claudeDrawing from "../../node/generation/providers/claude-drawing.ts";
import * as codex from "../../node/generation/providers/codex.ts";
import { refuseWith, runProgram } from "../../node/generation/run-program.ts";
import { run as combine } from "./combine-pictures.ts";
import { run as make } from "./make-pictures.ts";

const contract = join(import.meta.dirname, "../../schemas");
const brief: ImageBrief = JSON.parse(
  readFileSync(join(contract, "examples/image-brief.example.json"), "utf8"),
);
const folderFor = (name: string): string => join(scratch, name);

const orders: Order[] = [];
const seen: [generator: string, pictures: string[]][] = [];
const fakeGenerator = (name: string, looksAt = 3): ImageGenerator => ({
  name,
  looksAt,
  async make(order) {
    orders.push(order);
    seen.push([name, order.references.map((path) => readFileSync(path, "utf8"))]);
    const file = join(order.workFolder, "any.svg");
    writeFileSync(file, drawingOf(name));
    return { file, origin: "A test", terms: "A test" };
  },
});
const empty: ImageGenerator = {
  name: "clay",
  looksAt: 3,
  async make() {
    throw new OutOfUsage("Nothing left this week.");
  },
};
const generators = [fakeGenerator("ink"), fakeGenerator("chalk")];
const settings = { models: { ink: "ink-2" }, weekMustStay: 0, forget: false, looks: 0 };
const usual = { brief, generators, picturesEach: 1, patience: 10, ...settings };
const doors = { call: () => Promise.reject(new Error("These generators need no tool.")) };
const readRound = (folder: string, name: string): ImageRound =>
  JSON.parse(readFileSync(join(folder, name, "round.json"), "utf8"));

test("every command that asks a generator says the same about its time and its looks", () => {
  const folder = join(import.meta.dirname, "..");
  const cards = globSync("*/*.tool.json", { cwd: folder })
    .map((path) => JSON.parse(readFileSync(join(folder, path), "utf8")).settings)
    .filter((asked) => asked?.looks);
  assert.ok(cards.length > 1);
  for (const setting of ["patience", "looks"]) {
    const told = new Set(cards.map((card) => card[setting].description));
    assert.equal(told.size, 1, [...told].join("\n"));
  }
});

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
      saved.pictures.map(({ generator, file, width, height }) => [generator, file, width, height]),
      [
        ["ink", "ink.svg", 30, 20],
        ["chalk", "chalk.svg", 30, 20],
      ],
    );
  }
});

test("A generator ran out of usage and nobody noticed.", async (context) => {
  const shout = context.mock.method(console, "error", () => {});
  const folder = folderFor("empty");
  const given = { ...usual, folder, generators: [empty, ...generators], picturesEach: 2 };
  const { pictures, missing } = await make(given, doors);
  assert.equal(pictures.length, 4);
  assert.deepEqual(missing, [
    { generator: "clay", why: "Nothing left this week.", outOfUsage: true },
  ]);
  const shouted = shout.mock.calls.filter(({ arguments: [words] }) => /CLAY IS OUT/.test(words));
  assert.equal(shouted.length, 1, "one reason is told once");
  await assert.rejects(make({ ...usual, folder, generators: [empty] }, doors), {
    message: "No generator gave a picture.\nclay: Nothing left this week.",
  });
  assert.deepEqual(readdirSync(folder), ["brass-orchard-1"]);
  assert.throws(() => refuseWith("You've hit your usage limit"), OutOfUsage);
});

test("The missing generators were named in the order of luck.", async (context) => {
  const secondWasMissed = Promise.withResolvers<void>();
  context.mock.method(console, "error", (words: string) => {
    if (words.includes("Nothing left")) {
      secondWasMissed.resolve();
    }
  });
  const slow: ImageGenerator = {
    ...{ name: "wax", looksAt: 3 },
    async make() {
      await secondWasMissed.promise;
      throw new Error("It melted.");
    },
  };
  const given = {
    ...usual,
    folder: folderFor("in-order"),
    generators: [slow, empty, ...generators],
  };
  const { missing } = await make(given, doors);
  assert.deepEqual(
    missing.map(({ generator }) => generator),
    ["wax", "clay"],
  );
});

test("Somebody with one program got nothing, or had nothing to choose from.", async (context) => {
  context.mock.method(console, "error", () => {});
  onlyPrograms(context, { claude: claudeDraws });
  const folder = folderFor("one-program");
  const three = [codex, antigravity, claudeDrawing];
  const given = { ...usual, folder, generators: three, picturesEach: 3 };
  const { pictures, missing } = await make(given, photographing);
  assert.deepEqual(
    pictures.map(({ generator, file, source = "" }) => [
      generator,
      basename(file),
      basename(source),
    ]),
    [
      ["claude-drawing", "claude-drawing.png", "claude-drawing.svg"],
      ["claude-drawing", "claude-drawing-2.png", "claude-drawing-2.svg"],
      ["claude-drawing", "claude-drawing-3.png", "claude-drawing-3.svg"],
    ],
  );
  assert.deepEqual(
    missing.map(({ generator, why }) => [generator, why]),
    [
      ["codex", "codex is not installed here."],
      ["antigravity", "agy is not installed here."],
    ],
  );
  await assert.rejects(make({ ...given, generators: [codex, antigravity] }, photographing), {
    message: /codex is not installed here\.\nantigravity: agy is not/,
    exitCode: 3,
  });
});

test("A generator that cannot look at a picture was treated as if it had.", async (context) => {
  context.mock.method(console, "error", () => {});
  const folder = folderFor("references");
  const references = [folderFor("sky.png"), folderFor("shadows.png")];
  for (const path of references) {
    writeFileSync(path, drawingOf(basename(path)));
  }
  seen.length = 0;
  const looking = [fakeGenerator("blind", 0), fakeGenerator("ink", 2)];
  const { missing } = await make({ ...usual, folder, generators: looking, references }, doors);
  assert.deepEqual(seen, [["ink", references.map((path) => drawingOf(basename(path)))]]);
  assert.deepEqual(
    missing.map(({ generator, why }) => [generator, why]),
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
  const given = {
    ...usual,
    folder: folderFor("endless"),
    generators: [claudeDrawing],
    patience: 0.5,
  };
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
  const [ink] = generators;
  assert.ok(ink);
  const { pictures } = await make({ ...usual, folder, generators: [ink], picturesEach: 9 }, doors);
  assert.equal(pictures.length, 9);
});

test("The generators were told the names of files and folders, or not the settings.", async () => {
  const sky = folderFor("the-secret-sky.png");
  writeFileSync(sky, drawingOf("sky"));
  orders.length = 0;
  const chosen = { weekMustStay: 12, forget: true };
  await make({ ...usual, ...chosen, folder: folderFor("names"), references: [sky] }, doors);
  orders.sort((one, other) => Number(!one.model) - Number(!other.model));
  assert.deepEqual(
    orders.map(({ workFolder, references, model, weekMustStay, forget }) => [
      references.map((path) => relative(workFolder, path)),
      model,
      { weekMustStay, forget },
    ]),
    [
      [["image-1.png"], "ink-2", chosen],
      [["image-1.png"], undefined, chosen],
    ],
  );
});

test("A key turned a subscription into a bill.", async (context) => {
  onlyPrograms(context, { show: () => Object.keys(process.env).join("\n") });
  const paid = ["PRETEND_API_KEY", "PRETEND_CREDENTIALS", "PRETEND_AUTH_TOKEN", "INIT_CWD"];
  const before = paid.map((name) => [name, process.env[name]] as const);
  for (const name of paid) {
    process.env[name] = "a key, or the name of a project";
  }
  context.after(() => {
    for (const [name, value] of before) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });
  const order = { workFolder: scratch, signal: AbortSignal.timeout(10_000) };
  const { stdout } = await runProgram("show", [], order);
  assert.match(stdout, /^PATH$/m);
  assert.doesNotMatch(stdout, /PRETEND|INIT_CWD/);
});

test("a generator is called like its file, so a round names the one that was asked for", async () => {
  const folder = join(import.meta.dirname, "../../node/generation/providers");
  const files = globSync("*.ts", { cwd: folder }).filter((file) => !file.endsWith(".test.ts"));
  assert.ok(files.length > 0);
  for (const file of files) {
    const generator: ImageGenerator = await import(join(folder, file));
    assert.equal(generator.name, basename(file, ".ts"));
  }
  assert.ok(existsSync(join(contract, "examples/image-round.example.json")));
});

test("picked pictures are joined in their order, and only those of their own round", async (context) => {
  context.mock.method(console, "error", () => {});
  const folder = folderFor("joined");
  const round = await make({ ...usual, folder }, doors);
  const [ink, chalk] = round.pictures;
  assert.ok(ink && chalk);
  const pick: ImagePick = {
    ...{ format: "image-pick", version: 2, by: "test" },
    ...{ round: round.name, kind: brief.kind, passedOver: [], remark: "More wind." },
    picked: [
      { generator: chalk.generator, file: chalk.file, keep: "The long shadows" },
      { generator: ink.generator, file: ink.file, keep: "" },
    ],
  };
  seen.length = 0;
  const joined = await combine({ ...usual, round, pick, folder }, doors);
  const { combines, brief: ownBrief, references } = readRound(folder, joined.name);
  assert.equal(combines?.round, round.name);
  assert.match(
    combines?.words ?? "",
    /picture 1: The long shadows[\s\S]+picture 2: what works best[\s\S]+More wind\.[\s\S]+No text\.$/,
  );
  assert.deepEqual(ownBrief, brief);
  assert.deepEqual(
    references?.map((file) => resolve(folder, joined.name, file)),
    ["chalk.svg", "ink.svg"].map((file) => resolve(folder, round.name, file)),
  );
  assert.deepEqual(seen[0]?.[1], [drawingOf("chalk"), drawingOf("ink")]);
  assert.equal(orders.at(-1)?.words, combines?.words);
  const join = (changed: Partial<ImagePick>) =>
    combine({ ...usual, round, folder, pick: { ...pick, ...changed } }, doors);
  await assert.rejects(join({ round: "other-1" }), /is about other-1/);
  await assert.rejects(join({ picked: pick.picked.slice(1) }), /needs 2 picked pictures/);
  const strange = { generator: "wax", file: "wax.svg", keep: "" };
  await assert.rejects(join({ picked: [...pick.picked, strange] }), /has no picture wax\.svg/);
});

test("a round that is taken up again keeps the pictures that it has", async (context) => {
  context.mock.method(console, "error", () => {});
  const folder = folderFor("again");
  const { missing: _none, ...begun } = await make({ ...usual, folder }, doors);
  const [ink, chalk] = begun.pictures;
  assert.ok(ink && chalk);
  const round = openRound(join(folder, begun.name), { ...begun, pictures: [ink] });
  round.add(0, chalk);
  assert.deepEqual(
    readRound(folder, begun.name).pictures.map(({ file }) => file),
    ["ink.svg", "chalk.svg"],
  );
});
