import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { call } from "../../node/fixtures/in-browser.ts";
import { onlyPrograms, scratch } from "../../node/fixtures/only-programs.ts";
import { drawingOf } from "../../node/fixtures/pretend-claude.ts";
import type { MultiViewAttempts } from "../../node/generated/multi-view-attempts.ts";
import type { MultiViewBrief } from "../../node/generated/multi-view-brief.ts";
import type { MultiViewSelection } from "../../node/generated/multi-view-selection.ts";
import { type Maker, MissingHere, type Order, OutOfUsage } from "../../node/generation/provider.ts";
import * as codex from "../../node/generation/providers/codex.ts";
import { run as make } from "./make-views.ts";

type Given = Parameters<typeof make>[0];

const contract = join(import.meta.dirname, "../../schemas");
const doors = { call: () => Promise.reject(new Error("These makers need no tool.")) };
const example = <Content>(name: string): Content =>
  JSON.parse(readFileSync(join(contract, "examples", `${name}.example.json`), "utf8"));
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

interface Asked extends Order {
  readonly saw: readonly string[];
}

function studio(context: TestContext, name: string, answer?: (order: Order) => Promise<void>) {
  context.mock.method(console, "error", () => {});
  const home = join(scratch, name);
  mkdirSync(join(home, "chosen"), { recursive: true });
  const picture = (file: string): string => {
    writeFileSync(join(home, file), drawingOf(file));
    return join(home, file);
  };
  const brief = example<MultiViewBrief>("multi-view-brief");
  for (const [subject, about] of Object.entries(brief.subjects)) {
    about.pictures = { original: picture(`${subject}.png`) };
  }
  const chosen: MultiViewSelection = {
    ...example<MultiViewSelection>("multi-view-selection"),
    subjects: {
      "tin-kettle": { front: picture("chosen/front.png"), left: picture("chosen/left.png") },
    },
  };
  const asked: Asked[] = [];
  const maker: Maker = {
    name: "ink",
    looksAt: 2,
    async make(order) {
      asked.push({ ...order, saw: order.references.map((path) => readFileSync(path, "utf8")) });
      await answer?.(order);
      const file = join(order.workFolder, "any.svg");
      writeFileSync(file, drawingOf(`made-${asked.length}`));
      return { file, origin: "A test", terms: "A test", weekLeft: 40 };
    },
  };
  const usual: Given = {
    ...{
      brief,
      chosen,
      maker,
      subject: "tin-kettle",
      views: ["front"],
      folder: join(home, "tries"),
    },
    ...{ mostTries: 4, atOnce: 3, patience: 10 },
    ...{ models: { ink: "ink-2" }, weekMustStay: 12, forget: true, looks: 0 },
  };
  const folder = join(home, "tries", "tin-kettle", "ink");
  return {
    home,
    asked,
    usual,
    folder,
    files: () => (existsSync(folder) ? readdirSync(folder) : []),
  };
}
const cardIn = (folder: string, name: string) =>
  JSON.parse(readFileSync(join(folder, `${name}.json`), "utf8"));
const mirrors = (): string => {
  const { readFileSync, writeFileSync } = process.getBuiltinModule("node:fs");
  const [from = "", , to = ""] = process.argv.slice(2);
  writeFileSync(to, readFileSync(from, "utf8").replace("id=", 'class="mirrored" id='));
  return "";
};

test("A view was asked for with a word, a shape or a picture of another.", async (context) => {
  onlyPrograms(context, { magick: mirrors });
  const { asked, usual } = studio(context, "words");
  const views = ["front", "left", "right", "parts"];
  const { tries } = await make({ ...usual, views, atOnce: 1 }, doors);
  assert.deepEqual(
    asked.map(({ words, shape, saw }) => [words, shape, saw]),
    [
      [
        "Image 1 shows a thing. Draw it exactly from the front. Keep the shapes and colors of image 1. It is a dented tin kettle. One plain gray ground, nothing cut off. No text.",
        "1:1",
        [drawingOf("tin-kettle.png")],
      ],
      [
        "Image 2 is the front of the thing in image 1. Draw it exactly from its left side. Keep the shapes and colors of image 1. One plain gray ground, nothing cut off. No text.",
        "1:1",
        [drawingOf("tin-kettle.png"), drawingOf("chosen/front.png")],
      ],
      [
        "Image 2 is the left side of the thing in image 1, mirrored. Repeat it, and change only this: the dent is on the other side. Keep the shapes and colors of image 1. One plain gray ground, nothing cut off. No text.",
        "1:1",
        [
          drawingOf("tin-kettle.png"),
          drawingOf("chosen/left.png").replace("id=", 'class="mirrored" id='),
        ],
      ],
      [
        "Draw only the parts of a dented tin kettle, side by side: lid, handle, spout. One plain gray ground, nothing cut off. No text.",
        "3:2",
        [],
      ],
    ],
  );
  assert.deepEqual(
    asked.map(({ model, weekMustStay, forget }) => [model, weekMustStay, forget]),
    views.map(() => ["ink-2", 12, true]),
  );
  assert.deepEqual(
    tries.map(({ view, words }) => [view, words]),
    views.map((view, place) => [view, asked[place]?.words]),
  );
});

test("The words of all won over those of the subject.", async (context) => {
  const { asked, usual } = studio(context, "own-words");
  const brief: MultiViewBrief = {
    ...usual.brief,
    words: { ground: "a gray ground", light: "soft light" },
    views: { front: { words: "On {ground}, in {light}." } },
    subjects: { "tin-kettle": { shape: "1:1", words: { ground: "a stove" } } },
  };
  await make({ ...usual, brief }, doors);
  assert.equal(asked[0]?.words, "On a stove, in soft light.");
});

test("Nobody could say what a picture was made from.", async (context) => {
  const { home, usual, folder } = studio(context, "card");
  const given = { ...usual, views: ["left"], add: "Shorter spout.", because: "The spout." };
  const { tries } = await make(given, doors);
  const card = cardIn(folder, "left.try-1");
  assert.match(card.words, /No text\.\n\nShorter spout\.$/);
  assert.doesNotMatch(card.words, /The spout\./);
  assert.equal(card.because, "The spout.");
  assert.equal(card.model, "ink-2");
  const above = join("..", "..", "..");
  assert.deepEqual(card.pictures, [
    {
      name: "original",
      file: join(above, "tin-kettle.png"),
      mirrored: false,
      sha256: sha256(drawingOf("tin-kettle.png")),
    },
    {
      name: "front",
      file: join(above, "chosen/front.png"),
      mirrored: false,
      sha256: sha256(drawingOf("chosen/front.png")),
    },
  ]);
  const { picture, ...made } = card.made;
  const { seconds, ...facts } = picture;
  assert.deepEqual(made, {
    ...{ try: 1, sha256: sha256(drawingOf("made-1")), weekLeft: 40 },
  });
  assert.deepEqual(facts, {
    ...{ maker: "ink", file: "left.try-1.svg", width: 30, height: 20 },
    ...{ origin: "A test", terms: "A test" },
  });
  assert.equal(typeof seconds, "number");
  assert.equal(tries[0]?.made?.picture.file, join(folder, "left.try-1.svg"));
  assert.equal(tries[0]?.pictures[1]?.file, join(home, "chosen/front.png"));
});

test("A picture for one time only did not win over the chosen one.", async (context) => {
  const { home, asked, usual } = studio(context, "once");
  const before = join(home, "before.png");
  writeFileSync(before, drawingOf("before"));
  await make({ ...usual, views: ["left"], pictures: { front: before } }, doors);
  assert.equal(asked[0]?.saw[1], drawingOf("before"));
});

test("A gap in the brief was painted.", async (context) => {
  const { asked, usual, files } = studio(context, "gaps");
  const wrong: [Partial<Given>, RegExp][] = [
    [{ subject: "paper-boat", views: ["front", "right"] }, /words \{swap\}.*none for paper-boat/],
    [{ subject: "paper-boat", views: ["left"] }, /picture front of paper-boat.*--pictures/],
    [{ subject: "toString" }, /no subject toString\. It has: tin-kettle, paper-boat/],
    [{ views: ["front", "top"] }, /no view top\. It has: front, left, right, parts/],
    [{ pictures: { original: join(scratch, "no-such.png") } }, /no-such\.png cannot be read/],
    [{ maker: { ...usual.maker, looksAt: 0 } }, /cannot look at a picture, only at 0/],
  ];
  for (const [change, message] of wrong) {
    await assert.rejects(make({ ...usual, ...change }, doors), { message });
  }
  assert.deepEqual([asked, files()], [[], []]);
});

test("A mere warning of ImageMagick stopped a view.", async (context) => {
  const programs = onlyPrograms(context, {
    magick: ([from = "", , to = ""]) => {
      process.getBuiltinModule("node:fs").copyFileSync(from, to);
      console.error("magick: iCCP: too short @ warning/png.c");
      return "";
    },
  });
  const { asked, usual } = studio(context, "warning");
  const { tries } = await make({ ...usual, views: ["right"] }, doors);
  assert.equal(tries[0]?.made?.try, 1);
  assert.equal(asked[0]?.saw[1], drawingOf("chosen/left.png"));
  assert.equal(programs.asked("magick").length, 1);
});

test("A picture that could not be mirrored was blamed on a maker that nobody had asked.", async (context) => {
  const { home, asked, usual, files } = studio(context, "no-mirror");
  const views = ["front", "right"];
  const left = join(home, "chosen/left.png");
  const refused = (why: string) => `${left} could not be mirrored with ImageMagick: ${why}`;
  onlyPrograms(context, {
    magick: ([, , to = ""]) => {
      process.getBuiltinModule("node:fs").writeFileSync(to, "half of a picture");
      console.error("magick: unexpected end-of-file");
      process.exitCode = 1;
      return "";
    },
  });
  await assert.rejects(make({ ...usual, views }, doors), {
    message: refused("magick: unexpected end-of-file"),
  });
  onlyPrograms(context, {});
  await assert.rejects(make({ ...usual, views }, doors), {
    message: refused("magick is not installed here."),
    exitCode: 3,
  });
  assert.deepEqual([asked, files()], [[], []]);
});

test("A missing program looked like a refused picture, or left a card.", async (context) => {
  onlyPrograms(context, {});
  const { usual, home } = studio(context, "missing");
  const views = ["front", "left"];
  await assert.rejects(make({ ...usual, views, maker: codex }, doors), {
    message:
      "No view got a picture.\nfront: codex is not installed here.\nleft: codex is not installed here.",
    exitCode: 3,
  });
  assert.deepEqual(readdirSync(join(home, "tries", "tin-kettle", "codex")), []);
});

test("A picture was lost because the program was missing for the next view.", async (context) => {
  const answers = [undefined, new MissingHere("Sign in again.")];
  const { usual } = studio(context, "signed-out", async () => {
    const error = answers.shift();
    if (error) {
      throw error;
    }
  });
  const { tries } = await make({ ...usual, views: ["front", "left"], atOnce: 1 }, doors);
  assert.deepEqual(
    tries.map(({ made, why }) => [made?.try, why]),
    [
      [1, undefined],
      [undefined, "Sign in again."],
    ],
  );
});

test("A try was replaced, or there was no end of them.", async (context) => {
  const { asked, usual, folder, files } = studio(context, "tries");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "front.try-1.png"), "painted before there were cards");
  for (let time = 0; time < 2; time += 1) {
    await make({ ...usual, mostTries: 3 }, doors);
  }
  const { tries } = await make({ ...usual, mostTries: 3 }, doors);
  assert.match(tries[0]?.why ?? "", /used up its 3 attempts/);
  assert.equal(asked.length, 2);
  assert.deepEqual(files(), [
    "front.try-1.png",
    ...["front.try-2.json", "front.try-2.svg", "front.try-3.json", "front.try-3.svg"],
  ]);
  assert.match(readFileSync(join(folder, "front.try-1.png"), "utf8"), /painted before/);
  assert.equal(readFileSync(join(folder, "front.try-2.svg"), "utf8"), drawingOf("made-1"));
});

test("Two that painted the same view at once took the same number.", async (context) => {
  const { usual, folder, files } = studio(context, "together", () => wait(50));
  const answers = await Promise.all([1, 2, 3].map(() => make(usual, doors)));
  const made = answers.flatMap(({ tries }) =>
    tries.map((one) => basename(one.made?.picture.file ?? "")),
  );
  assert.deepEqual(made.sort(), ["front.try-1.svg", "front.try-2.svg", "front.try-3.svg"]);
  assert.equal(files().length, 6);
  for (const file of made) {
    const card = cardIn(folder, basename(file, ".svg"));
    assert.equal(card.made.sha256, sha256(readFileSync(join(folder, file), "utf8")));
  }
});

test("Two that asked at once got more pictures than one view may have.", async (context) => {
  const { asked, usual, files } = studio(context, "together-at-the-limit", () => wait(50));
  const answers = await Promise.all([1, 2, 3].map(() => make({ ...usual, mostTries: 2 }, doors)));
  const tries = answers.flatMap((answer) => answer.tries);
  assert.equal(asked.length, 2);
  assert.deepEqual(tries.flatMap(({ made }) => made?.try ?? []).sort(), [1, 2]);
  assert.equal(tries.filter(({ why }) => /used up its 2 attempts/.test(why ?? "")).length, 1);
  assert.equal(files().length, 4);
});

test("An answer without a picture used up a try, or was forgotten.", async (context) => {
  const answers = [new Error("It said: a kettle is too hot."), new OutOfUsage("Nothing left.")];
  const { usual, folder, files } = studio(context, "nothing", async () => {
    const error = answers.shift();
    if (error) {
      throw error;
    }
  });
  const first = await make({ ...usual, mostTries: 1 }, doors);
  assert.equal(first.tries[0]?.why, "It said: a kettle is too hot.");
  const [note = "", ...more] = files();
  assert.match(note, /^front\.no-picture-.*\.json$/);
  assert.deepEqual(more, []);
  assert.match(cardIn(folder, basename(note, ".json")).why, /too hot/);
  const second = await make({ ...usual, mostTries: 1 }, doors);
  assert.equal(second.tries[0]?.why, "Nothing left.");
  assert.equal(files().length, 1, "it was not asked, so there is nothing to keep");
  const third = await make({ ...usual, mostTries: 1 }, doors);
  assert.equal(third.tries[0]?.made?.try, 1);
});

test("A picture that could not be kept left a card that said nothing.", async (context) => {
  const { usual, folder } = studio(context, "half");
  const twoOfAKind: Maker = {
    ...usual.maker,
    async make(order, doors) {
      const made = await usual.maker.make(order, doors);
      return { ...made, source: made.file };
    },
  };
  const { tries } = await make({ ...usual, maker: twoOfAKind }, doors);
  assert.match(tries[0]?.why ?? "", /EEXIST/);
  const card = cardIn(folder, "front.try-1");
  assert.match(card.why, /EEXIST/);
  assert.equal(card.made, undefined);
});

test("One view that failed took the others along, or too many were asked for at once.", async (context) => {
  let now = 0;
  let most = 0;
  const { usual } = studio(context, "at-once", async ({ words }) => {
    now += 1;
    most = Math.max(most, now);
    await wait(30);
    now -= 1;
    if (words.startsWith("Draw only")) {
      throw new Error("No parts.");
    }
  });
  const views = ["parts", "front", "left"];
  const { tries } = await make({ ...usual, views, atOnce: 2 }, doors);
  assert.equal(most, 2);
  assert.deepEqual(
    tries.map(({ view, made }) => [view, made?.try]),
    [
      ["parts", undefined],
      ["front", 1],
      ["left", 1],
    ],
  );
});

test("From a shell or an agent, the files of a brief were looked for in the wrong folder.", async (context) => {
  const { home, usual } = studio(context, "door");
  const { asked } = onlyPrograms(context, {
    codex: (words) => {
      const { mkdirSync, writeFileSync } = process.getBuiltinModule("node:fs");
      if (words[0] !== "exec") {
        return words[0] === "login" ? "Logged in using ChatGPT" : "codex-cli 1.2.3";
      }
      const folder = `${process.env["CODEX_HOME"]}/generated_images/thread-1`;
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        `${folder}/any.png`,
        '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"></svg>',
      );
      return '{"type":"thread.started","thread_id":"thread-1"}';
    },
  });
  const save = (name: string, content: object): string => {
    writeFileSync(join(home, name), JSON.stringify(content));
    return join(home, name);
  };
  const brief = example<MultiViewBrief>("multi-view-brief");
  const front = { front: "chosen/front.png" };
  const answer = (await call("make-views", {
    brief: save("brief.json", brief),
    chosen: save("chosen.json", { ...usual.chosen, subjects: { "tin-kettle": front } }),
    ...{ subject: "tin-kettle", views: ["left"], maker: codex.name, folder: join(home, "tries") },
    models: { codex: "pretend-3" },
  })) as MultiViewAttempts;
  const [one] = answer.tries;
  assert.equal(one?.made?.picture.file, join(home, "tries/tin-kettle/codex/left.try-1.png"));
  assert.deepEqual(
    one?.pictures.map(({ file }) => file),
    [join(home, "tin-kettle.png"), join(home, "chosen/front.png")],
  );
  const words = asked("codex").find(([first]) => first === "exec") ?? [];
  assert.equal(words[words.indexOf("--model") + 1], "pretend-3");
});
