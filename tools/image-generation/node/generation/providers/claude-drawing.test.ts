import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { imageSizeFromFile } from "image-size/fromFile";

import { call as callTool, withChromium } from "../../fixtures/in-browser.ts";
import { onlyPrograms, scratch } from "../../fixtures/only-programs.ts";
import { claudeDraws, photographing } from "../../fixtures/pretend-claude.ts";
import { type Order, OutOfUsage } from "../provider.ts";
import { make } from "./claude-drawing.ts";

const order = (references: string[] = []): Order => ({
  words: "A paper lantern",
  shape: "3:2",
  references,
  weekMustStay: 0,
  forget: false,
  looks: 0,
  workFolder: mkdtempSync(join(scratch, "claude-")),
  signal: AbortSignal.timeout(60_000),
});

const breaks = (words: readonly string[]): string =>
  words[0] === "auth"
    ? '{"authMethod":"claude.ai"}'
    : '{"result":"<svg xmlns=\\"http://www.w3.org/2000/svg\\"><broken></svg>"}';

test("the drawing is kept beside its photograph, and Claude gets no tool", async (context) => {
  const { asked } = onlyPrograms(context, { claude: claudeDraws });
  const { source = "", origin } = await make(order(), photographing);
  assert.match(readFileSync(source, "utf8"), /^<svg.*<\/svg>$/);
  assert.match(origin, /^Claude Code \(pretend\)/);
  const [, words = []] = asked("claude");
  assert.match(words[1] ?? "", /viewBox="0 0 1536 1024"[\s\S]*A paper lantern$/);
  assert.equal(words.at(-1), "");
});

test("Claude looks at each picture, with no tool but the one that reads", async (context) => {
  const { asked } = onlyPrograms(context, { claude: claudeDraws });
  const own = { ...order(["/pictures/sky.jpg", "/pictures/sea.png"]), model: "pretend-3" };
  await make(own, photographing);
  const [, words = []] = asked("claude");
  assert.match(
    words[1] ?? "",
    /^First look at these pictures, in this order: sky\.jpg, sea\.png\./,
  );
  assert.equal(words[words.indexOf("--tools") + 1], "Read");
  assert.equal(words[words.indexOf("--model") + 1], "pretend-3");
});

test("a drawing is not lost when the browser fails once", async (context) => {
  onlyPrograms(context, { claude: claudeDraws });
  const { call } = photographing;
  const hiccup = context.mock.fn(call);
  hiccup.mock.mockImplementationOnce(() => Promise.reject(new Error("socket hang up")));
  assert.match((await make(order(), { call: hiccup })).file, /photograph\.png$/);
});

test("without a drawing, the reason is what Claude said", async (context) => {
  onlyPrograms(context, {
    claude: ([first]) =>
      first === "auth"
        ? '{"authMethod":"claude.ai"}'
        : '{"is_error":true,"result":"You have hit your usage limit"}',
  });
  await assert.rejects(make(order(), photographing), OutOfUsage);
});

test("Claude drew for an API key, and that cost money.", async (context) => {
  const { asked } = onlyPrograms(context, { claude: () => '{"authMethod":"api_key"}' });
  await assert.rejects(make(order(), photographing), {
    message: /Run: claude auth login/,
    exitCode: 3,
  });
  assert.equal(asked("claude").length, 1);
});

test("A broken drawing passed as a picture of nothing.", withChromium, async (context) => {
  const doors = { call: callTool };
  onlyPrograms(context, { claude: claudeDraws });
  const { file } = await make(order(), doors);
  const { width, height } = await imageSizeFromFile(file);
  assert.deepEqual([width, height], [1536, 1024]);
  onlyPrograms(context, { claude: breaks });
  await assert.rejects(make(order(), doors), /could not be photographed/);
});
