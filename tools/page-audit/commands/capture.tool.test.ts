import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { describe, test } from "node:test";

import { browserNames } from "@melodic-software/browser-launcher/browsers.ts";
import { openToolbox } from "@melodic-software/command-runner/tools.ts";

import {
  address,
  newRepository,
  scratch,
  toolbox,
  withChromium,
} from "../node/fixtures/try-page.ts";
import card from "./capture.tool.json" with { type: "json" };

/** Nobody's own settings may change what these tests see. */
process.env["XDG_CONFIG_HOME"] = join(scratch, "nobody");
const root = newRepository();
const folder = join(scratch, "door");
const page = { url: `${address}/playground.html`, folder };

function saveAs(name: string, content: object): string {
  const file = join(scratch, `${name}.json`);
  writeFileSync(file, JSON.stringify(content));
  return file;
}
const stepsFile = (name: string, steps: object[]): string =>
  saveAs(name, { format: "page-steps", version: 1, steps });
const variantsFile = (name: string, variants: object[]): string =>
  saveAs(name, { format: "page-variants", version: 1, variants });

test("a mistake is refused before a browser starts", async () => {
  const { call, problems } = await openToolbox(root);
  assert.deepEqual(problems, []);
  for (const [different, reason] of [
    [{ url: "localhost:5173" }, /url must match pattern/],
    [{ size: "wide" }, /size must match pattern/],
    [
      { browser: "netscape" },
      /Choose from: linux-webkit, local-chromium, windows-chrome, windows-edge, windows-firefox/,
    ],
    [{ steps: stepsFile("unknown", [{ tap: "x" }]) }, /steps\/0 must NOT have additional/],
    [{ steps: stepsFile("two", [{ press: "a", wait: 5 }]) }, /NOT have more than 1/],
    [{ steps: stepsFile("pixels", [{ click: [500, 300] }]) }, /click\/0 must be <= 1/],
    [{ steps: stepsFile("folder", [{ picture: "up/menu" }]) }, /picture must match pattern/],
    [{ variants: variantsFile("none", []) }, /variants must NOT have fewer than 1/],
    [{ variants: variantsFile("spaces", [{ name: "Far left" }]) }, /name must match pattern/],
    [
      { variants: variantsFile("twice", [{ name: "left" }, { name: "left", address: "turn=9" }]) },
      /Two variants are called "left"/,
    ],
    [
      { variants: variantsFile("keys", [{ name: "night", press: ["KeyN"] }]) },
      /variants\/0 must NOT have additional/,
    ],
    ...["#/menu", "turn=9#/menu", "/menu", "menu?turn=9", "?turn=9", "turn=9&"].map(
      (added) =>
        [
          { variants: variantsFile("not-values", [{ name: "menu", address: added }]) },
          /address must match pattern/,
        ] as const,
    ),
    [
      {
        steps: stepsFile("sizes", [{ picture: "a" }, { picture: "a-640x480-b" }]),
        variants: variantsFile("sizes-too", [{ name: "b-640x480-c" }, { name: "c" }]),
        size: "640x480",
      },
      /Two pictures would both be called "a-640x480-b-640x480-c\.png"/,
    ],
    [
      { variants: variantsFile("two-values", [{ name: "bare", address: "hide=a&turn=9&hide=b" }]) },
      /The address of the variant "bare" gives "hide" two values/,
    ],
  ] as const) {
    await assert.rejects(call("capture", { ...page, ...different }), {
      message: reason,
      exitCode: 2,
    });
  }
  assert.equal(existsSync(folder), false);
});

/** Not spawnSync, because this process also serves the page. */
async function capture(name: string, into: string, ...words: string[]) {
  const child = spawn(process.execPath, [
    ...[toolbox, "--root", root, "capture", "--folder", into, "--size", "640x480"],
    ...["--url", `${address}/${name}`, "--wait", "0", ...words],
  ]);
  const [stdout, stderr, [status]] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, "close"),
  ]);
  return { status, stdout, stderr };
}

describe("a shell that asks for a capture", { concurrency: 3, ...withChromium }, () => {
  test("a shell gets a file with paths to the pictures", async () => {
    const into = join(scratch, "one-picture");
    const answer = join(into, "captured.json");
    const { status, stderr } = await capture("playground.html", into, "--save-to", answer);
    assert.deepEqual([status, stderr], [0, ""]);
    const captured = JSON.parse(readFileSync(answer, "utf8"));
    assert.equal(captured.pictures[0].file, "640x480.png");
    assert.equal(captured.browser, "local-chromium");
  });

  test("a shell gets a picture of each variant", async () => {
    const into = join(scratch, "variants");
    const answer = join(into, "captured.json");
    const variants = variantsFile("sides", [
      { name: "front" },
      { name: "left", address: "turn=90" },
    ]);
    const { status, stderr } = await capture(
      "playground.html",
      into,
      ...["--variants", variants, "--save-to", answer],
    );
    assert.deepEqual([status, stderr], [0, ""]);
    assert.deepEqual(JSON.parse(readFileSync(answer, "utf8")).pictures, [
      { file: "640x480-front.png", size: "640x480", step: null, variant: "front" },
      { file: "640x480-left.png", size: "640x480", step: null, variant: "left" },
    ]);
  });

  test("a shell can tell a page with errors by the exit code", async () => {
    const { status, stdout } = await capture("broken.html", join(scratch, "broken"), "--json");
    assert.equal(status, 1);
    assert.match(JSON.parse(stdout).errors.join(), /The ship has no engine/);
  });
});

test("each browser calls itself what the setting calls it", async () => {
  const { tools } = await openToolbox(root);
  const offered = tools.get("capture")?.takes.properties["browser"]?.enum ?? [];
  assert.equal(offered.length, 5);
  assert.deepEqual(offered, browserNames(), "each file of a browser needs a door");
  for (const name of offered) {
    const browser = await import(`${card.settings.browser.adapters}/${name}.ts`);
    assert.equal(browser.name, name);
  }
});
