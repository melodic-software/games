import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, globSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { text } from "node:stream/consumers";
import { test } from "node:test";

import { openToolbox } from "@melodic-software/toolbox-command/tools.ts";

import { address, newRepository, scratch, toolbox, withChromium } from "./fixtures/try-page.ts";

/** Nobody's own settings may change what these tests see. */
process.env["XDG_CONFIG_HOME"] = join(scratch, "nobody");
const root = newRepository();
const folder = join(scratch, "door");
const page = { url: `${address}/playground.html`, folder };

function stepsFile(name: string, steps: object[]): string {
  const file = join(scratch, `${name}.json`);
  writeFileSync(file, JSON.stringify({ format: "page-steps", version: 1, steps }));
  return file;
}

test("a mistake is refused before a browser starts", async () => {
  const { call, problems } = await openToolbox(root);
  assert.deepEqual(problems, []);
  for (const [different, reason] of [
    [{ url: "localhost:5173" }, /url must match pattern/],
    [{ size: "wide" }, /size must match pattern/],
    [{ browser: "netscape" }, /Choose from: local-chromium, windows-chrome/],
    [{ steps: stepsFile("unknown", [{ tap: "x" }]) }, /steps\/0 must NOT have additional/],
    [{ steps: stepsFile("two", [{ press: "a", wait: 5 }]) }, /NOT have more than 1/],
    [{ steps: stepsFile("pixels", [{ click: [500, 300] }]) }, /click\/0 must be <= 1/],
    [{ steps: stepsFile("folder", [{ picture: "up/menu" }]) }, /picture must match pattern/],
  ] as const) {
    await assert.rejects(call("capture", { ...page, ...different }), {
      message: reason,
      exitCode: 2,
    });
  }
  assert.equal(existsSync(folder), false);
});

/** Not spawnSync, because this process also serves the page. */
async function capture(name: string, ...words: string[]) {
  const child = spawn(process.execPath, [
    ...[toolbox, "--root", root, "capture", "--folder", folder, "--size", "640x480"],
    ...["--url", `${address}/${name}`, "--wait", "0", ...words],
  ]);
  const [stdout, stderr, [status]] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, "close"),
  ]);
  return { status, stdout, stderr };
}

test("a shell gets a file with paths to the pictures", withChromium, async () => {
  const answer = join(folder, "captured.json");
  const { status, stderr } = await capture("playground.html", "--save-to", answer);
  assert.deepEqual([status, stderr], [0, ""]);
  const captured = JSON.parse(readFileSync(answer, "utf8"));
  assert.equal(captured.pictures[0].file, "640x480.png");
  assert.equal(captured.browser, "local-chromium");
});

test("a shell can tell a page with errors by the exit code", withChromium, async () => {
  const { status, stdout } = await capture("broken.html", "--json");
  assert.equal(status, 1);
  assert.match(JSON.parse(stdout).errors.join(), /The ship has no engine/);
});

test("each browser calls itself what the setting calls it", async () => {
  const files = globSync(join(import.meta.dirname, "browsers/*.ts"));
  assert.equal(files.length, 2);
  for (const file of files) {
    assert.equal((await import(file)).name, basename(file, ".ts"));
  }
});
