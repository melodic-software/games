import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";

import { onlyPrograms, scratch } from "../../fixtures/only-programs.ts";
import { type Order, OutOfUsage } from "../provider.ts";
import { make } from "./codex.ts";

const order = (): Order => ({
  words: "A paper lantern",
  shape: "3:2",
  references: ["/pictures/sky.png", "/pictures/shadows.png"],
  weekMustStay: 0,
  forget: false,
  looks: 0,
  workFolder: mkdtempSync(join(scratch, "codex-")),
  signal: AbortSignal.timeout(10_000),
});

function codexMakes(context: TestContext, pictures: number) {
  const programs = onlyPrograms(context, {
    codex: (words) => {
      const { mkdirSync, readFileSync, writeFileSync } = process.getBuiltinModule("node:fs");
      if (words[0] === "login") {
        return "Logged in using ChatGPT";
      }
      if (words[0] === "--version") {
        return "codex-cli 1.2.3";
      }
      const folder = `${process.env["CODEX_HOME"]}/generated_images/thread-1`;
      mkdirSync(folder, { recursive: true });
      const count = Number(readFileSync(`${process.env["HOME"]}/pictures`, "utf8"));
      for (let index = 0; index < count; index += 1) {
        writeFileSync(`${folder}/${index}.png`, "a lantern");
      }
      return [
        "This line is no event.",
        '{"type":"thread.started","thread_id":"thread-1"}',
        '{"type":"item.completed","item":{"text":"You have hit your usage limit."}}',
      ].join("\n");
    },
  });
  writeFileSync(join(programs.home, "pictures"), `${pictures}`);
  return programs;
}

test("the picture is taken, and Codex keeps no copy", async (context) => {
  const { home, asked } = codexMakes(context, 1);
  const { file, origin } = await make(order());
  assert.equal(readFileSync(file, "utf8"), "a lantern");
  assert.equal(origin, "codex-cli 1.2.3, built-in image tool, ChatGPT subscription");
  assert.equal(existsSync(join(home, ".codex/generated_images/thread-1")), false);
  const [exec = []] = asked("codex").filter(([first]) => first === "exec");
  assert.deepEqual(exec.slice(1, 5), [
    "--image",
    "/pictures/sky.png",
    "--image",
    "/pictures/shadows.png",
  ]);
});

test("Codex took another model than the one that was asked for.", async (context) => {
  const { asked } = codexMakes(context, 1);
  await make(order());
  await make({ ...order(), model: "pretend-3" });
  const models = asked("codex")
    .filter(([first]) => first === "exec")
    .map((words) => words.slice(words.indexOf("--model"))[1]);
  assert.equal(models[1], "pretend-3");
  assert.equal(
    asked("codex")
      .flat()
      .filter((word) => word === "--model").length,
    1,
  );
});

test("without a picture, the reason is what Codex said", async (context) => {
  codexMakes(context, 0);
  await assert.rejects(make(order()), (error) => {
    assert.ok(error instanceof OutOfUsage);
    assert.match(error.message, /hit your usage limit/);
    return true;
  });
});

test("Codex made a picture for an API key, and that cost money.", async (context) => {
  const { asked } = onlyPrograms(context, { codex: () => "Logged in using an API key" });
  await assert.rejects(make(order()), { message: /Run: codex login/, exitCode: 3 });
  assert.deepEqual(asked("codex"), [["login", "status"]]);
});
