import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, test } from "node:test";

import { openToolbox } from "@melodic-software/toolbox-command/tools.ts";

import { combinationsOf, type Given, run } from "./check-text.ts";
import {
  address,
  chromiumForAll,
  newRepository,
  scratch,
  stepsFrom,
  withChromium,
} from "./fixtures/try-page.ts";

const check = (page: string, different: Partial<Given> = {}) =>
  run({
    url: `${address}/${page}`,
    size: "1280x720",
    variants: "",
    wait: 200,
    patience: 10,
    browser: chromiumForAll,
    ...different,
  });

describe("the words of a page in a real browser", { concurrency: 3, ...withChromium }, () => {
  test("each fault is found, and nothing beside it", async () => {
    const { faults, errors, moments, pictures } = await check("text-faults.html");
    assert.deepEqual([errors, moments, pictures], [[], 1, []]);
    const found = faults.map(({ kind, text }) => `${kind}: ${text}`);
    assert.deepEqual(
      new Set(found),
      new Set([
        "covered: Half hidden",
        "cut: A hint that is longer than its field",
        "cut: Cut in a component",
        "cut: These words are longer than the box",
        "lonely-word: The last line has one alone",
        "overlap: One word / Another",
        "spill: Longer than its key",
        "spill: These words leave the box they are in",
        "split-word: Extraordinarily",
      ]),
    );
    assert.equal(faults.length, 9);
    assert.ok(faults.every(({ where }) => where.includes("bad")));
    assert.deepEqual(
      new Map(faults.flatMap(({ text, other }) => (other ? [[text, other]] : []))),
      new Map([
        ["Half hidden", "section > div.covered.bad > i"],
        ["Longer than its key", "section > div.keyed.bad > i"],
        ["One word / Another", "section > div.over.bad > span"],
      ]),
    );
  });

  test("words over a scene are judged by the window, not by the empty page under them", async () => {
    const { faults } = await check("words-over-scene.html", { size: "1280x720,700x400" });
    assert.deepEqual(
      faults.map(({ kind, text, seen }) => [kind, text, seen]),
      [["cut", "Out of the window when it is small", ["open 700x400"]]],
    );
  });

  test("in the language for tests, words that nobody translated are found", async () => {
    const { faults } = await check("text-faults.html", { variants: "language=en-XA" });
    assert.ok(faults.some(({ kind, text }) => kind === "loose-word" && text === "Short"));
    assert.ok(faults.every(({ seen }) => seen.join() === "open 1280x720 language=en-XA"));
  });

  test("a fault that comes back is told once, with a picture of each moment", async () => {
    const folder = join(scratch, "faults");
    const { faults, moments, pictures } = await check("text-faults.html", {
      folder,
      steps: stepsFrom({ picture: "first" }, { press: "a" }, { picture: "second" }),
      variants: "way=to/and fro",
    });
    assert.equal(moments, 2);
    assert.equal(faults.length, 9);
    const way = "1280x720 way=to/and fro";
    assert.ok(faults.every(({ seen }) => seen.join() === `first ${way},second ${way}`));
    assert.deepEqual(
      pictures.map((file) => basename(file)),
      ["first-1280x720-way-to-and-fro.png", "second-1280x720-way-to-and-fro.png"],
    );
    assert.ok(pictures.every((file) => existsSync(file)));
  });

  test("an error in every variant is told once, and a failed step with its variant", async () => {
    const { errors, moments } = await check("broken.html", {
      patience: 1,
      variants: "letters=normal,largest",
      steps: stepsFrom({ picture: "start" }, { click: "#missing" }, { picture: "never" }),
    });
    assert.equal(moments, 2);
    assert.equal(errors.filter((error) => error.startsWith("The ship has no engine")).length, 1);
    for (const letters of ["normal", "largest"]) {
      const start = `Step 2 {"click":"#missing"} failed at 1280x720 letters=${letters}.`;
      assert.ok(errors.some((error) => error.startsWith(start)));
    }
  });

  test("whoever asks through the toolbox gets a no with each fault", async () => {
    process.env["XDG_CONFIG_HOME"] = join(scratch, "nobody");
    const { carryOut } = await openToolbox(newRepository());
    const asked = { url: `${address}/text-faults.html`, size: "1280x720", wait: 0 };
    assert.equal((await carryOut("check-text", asked)).isNo, true);
    const without = { ...asked, url: `${address}/playground.html` };
    assert.equal((await carryOut("check-text", without)).isNo, false);
  });
});

test("every combination of what the address may say is one visit", () => {
  assert.deepEqual(combinationsOf(""), [[]]);
  assert.deepEqual(combinationsOf("letters=a,b&language=c d"), [
    [
      ["letters", "a"],
      ["language", "c d"],
    ],
    [
      ["letters", "b"],
      ["language", "c d"],
    ],
  ]);
});
