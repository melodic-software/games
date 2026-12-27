import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import test, { type TestContext } from "node:test";

import { onlyPrograms, scratch } from "../../fixtures/only-programs.ts";
import { type Order, OutOfUsage } from "../provider.ts";
import { make } from "./antigravity.ts";

const order = (): Order => ({
  words: "A paper lantern",
  shape: "3:2",
  references: ["/pictures/sky.png"],
  weekMustStay: 0,
  forget: false,
  looks: 0,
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
      if (words[0] === "conversations") {
        return "Deleted.";
      }
      const conversation = "00000000-0000-0000-0000-000000000001";
      const brain = `${process.env["HOME"]}/.gemini/antigravity-cli/brain`;
      const folder = `${brain}/${conversation}`;
      const helpers = `${folder}/.system_generated/subagents`;
      for (const helper of ["2", "3"]) {
        mkdirSync(`${brain}/00000000-0000-0000-0000-00000000000${helper}`, { recursive: true });
      }
      mkdirSync(helpers, { recursive: true });
      writeFileSync(`${helpers}/00000000-0000-0000-0000-000000000002.json`, "{}");
      writeFileSync(`${helpers}/....json`, "{}");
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
  assert.match(task, /in this order: \/pictures\/sky\.png\. Aspect ratio 3:2\./);
  assert.match(task, /unchanged: Image shape: exactly 3:2\.\n\nA paper lantern$/);
  assert.equal(asked("agy").flat().includes("--model"), false);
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

test("Antigravity took another model than the one that was asked for.", async (context) => {
  const { asked } = antigravitySays(context, limitsWith(left(0.2), left(1)));
  await make({ ...order(), model: "pretend-3" });
  const words = asked("agy").find(([first]) => first === "--print") ?? [];
  assert.equal(words[words.indexOf("--model") + 1], "pretend-3");
});

test("Pictures took the part of the week that others needed.", async (context) => {
  const some = limitsWith(left(0.29), left(1));
  const { asked } = antigravitySays(context, some);
  await assert.rejects(make({ ...order(), weekMustStay: 30 }), (error) => {
    assert.ok(error instanceof OutOfUsage, `${error}`);
    assert.match(error.message, /29% of the week left, and 30% of it has to stay/);
    return true;
  });
  assert.equal(isAsked(asked("agy")), false);
  assert.equal((await make({ ...order(), weekMustStay: 29 })).weekLeft, 29);
});

test("An unknown rest of the week counted as enough.", async (context) => {
  const buckets = [{ name: "Five Hour Limit Remaining", remaining_fraction: 1 }];
  const groups = [{ name: "Gemini Models", buckets }];
  const { asked } = antigravitySays(context, JSON.stringify({ command: { data: { groups } } }));
  await assert.rejects(make({ ...order(), weekMustStay: 1 }), /does not say how much of the week/);
  assert.equal(isAsked(asked("agy")), false);
  assert.equal((await make(order())).weekLeft, undefined);
});

test("Private pictures stayed in a conversation, or somebody else's was deleted.", async (context) => {
  const { home, asked } = antigravitySays(context, limitsWith(left(0.2), left(1)));
  const conversations = (): string[] => readdirSync(join(home, ".gemini/antigravity-cli/brain"));
  const cleaned = () => asked("agy").filter(([first]) => first === "conversations");
  await make(order());
  assert.deepEqual([conversations().length, cleaned()], [3, []]);
  const { file } = await make({ ...order(), forget: true });
  assert.equal(readFileSync(file, "utf8"), "a lantern");
  const [own, helper, other] = [1, 2, 3].map((one) => `00000000-0000-0000-0000-00000000000${one}`);
  assert.deepEqual(conversations(), [other]);
  assert.deepEqual(cleaned(), [["conversations", "clean", "--yes", own, helper]]);
});
