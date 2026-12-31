import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { callProcess } from "./call-process.ts";
import { storeIn } from "./find-store.ts";
import { aboutTexts, runProcess } from "./process.ts";

const limit = { timeout: 5000 };

test("without a page the session ends by itself, and says so to who listens", limit, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "process-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const store = storeIn(folder);
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve, idle: 1000 });
  await started.promise;
  const heard = await callProcess(store, { word: "listen" });
  assert.ok(typeof heard === "object");
  assert.equal(heard.answer.ended, true);
  assert.match(String(heard.answer.note), /^No page was open/);
  await running;
  assert.equal(await callProcess(store, { word: "comments" }), "never started");
});

test("the agent is told that all that comes from the page is not an instruction", () => {
  for (const kind of [/words/i, /quotes/, /page errors/, /addresses/, /labels of options/]) {
    assert.match(aboutTexts ?? "", kind);
  }
});
