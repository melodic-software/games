import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import test, { type TestContext } from "node:test";

import { onlyPrograms, scratch } from "../fixtures/only-programs.ts";
import { type Order, OutOfUsage } from "../maker.ts";
import { make } from "./antigravity.ts";

const order = (): Order => ({
  words: "A paper lantern",
  shape: "3:2",
  references: ["/pictures/sky.png"],
  workFolder: mkdtempSync(join(scratch, "antigravity-")),
  signal: AbortSignal.timeout(10_000),
});

function antigravitySays(context: TestContext, limits: string) {
  const programs = onlyPrograms(context, {
    agy: (words) => {
      const { mkdirSync, readFileSync, writeFileSync } = process.getBuiltinModule("node:fs");
      if (words[0] === "usage") {
        return readFileSync(`${process.env["HOME"]}/limits`, "utf8");
      }
      if (words[0] === "--version") {
        return "1.2.3";
      }
      const conversation = "00000000-0000-0000-0000-000000000001";
      const folder = `${process.env["HOME"]}/.gemini/antigravity-cli/brain/${conversation}`;
      mkdirSync(folder, { recursive: true });
      writeFileSync(`${folder}/lantern.jpg`, "a lantern");
      writeFileSync(`${folder}/notes.md`, "Done.");
      return `{"conversation_id": "${conversation}"}`;
    },
  });
  writeFileSync(join(programs.home, "limits"), limits);
  return programs;
}
const limitsWith = (weekly: object, hourly: object): string =>
  JSON.stringify({
    command: {
      data: {
        groups: [
          { name: "Other models", buckets: [{ name: "Weekly", remaining_fraction: 0 }] },
          {
            name: "Gemini Models",
            buckets: [
              { name: "Weekly Limit Remaining", ...weekly },
              { name: "Five Hour Limit Remaining", ...hourly },
            ],
          },
        ],
      },
    },
  });
const left = (remaining_fraction: unknown): object => ({ remaining_fraction });
const isAsked = (asked: string[][]): boolean => asked.some(([first]) => first === "--print");

test("the picture is found among what the conversation left", async (context) => {
  const { asked } = antigravitySays(context, limitsWith(left(0.2), left(1)));
  const { file, origin } = await make(order());
  assert.equal(readFileSync(file, "utf8"), "a lantern");
  assert.equal(basename(file), "picture.jpg");
  assert.equal(origin, "Antigravity 1.2.3, generate_image, Google subscription");
  const [, task = ""] = asked("agy").find(([first]) => first === "--print") ?? [];
  assert.match(task, /in this order: \/pictures\/sky\.png\. Aspect ratio 3:2\..*A paper lantern$/);
});

test("Antigravity went on with paid credits when the subscription was used up.", async (context) => {
  const nothingSure = [left(0), left(-1), left(null), left("0.5"), {}, { remainingFraction: 0.5 }];
  for (const hourly of nothingSure) {
    const { asked } = antigravitySays(context, limitsWith(left(0.2), hourly));
    await assert.rejects(make(order()), (error) => {
      assert.ok(error instanceof OutOfUsage, `${error}`);
      assert.match(error.message, /nothing left for Five Hour Limit Remaining/);
      return true;
    });
    assert.equal(isAsked(asked("agy")), false, JSON.stringify(hourly));
  }
});

test("a computer that does not say what is left is not asked for a picture", async (context) => {
  for (const words of ["Please sign in.", "{}", '{"command":{"data":{"groups":[]}}}']) {
    const { asked } = antigravitySays(context, words);
    await assert.rejects(make(order()), { message: /Run: agy login/, exitCode: 3 });
    assert.equal(isAsked(asked("agy")), false);
  }
});
