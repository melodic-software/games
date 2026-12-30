import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { callProcess } from "./call-process.ts";
import { storeIn } from "./find-store.ts";
import { runProcess } from "./process.ts";

const limit = { timeout: 5000 };

test("without a page the session ends by itself, and says so to who listens", limit, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "process-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const store = storeIn(folder);
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve, idle: 100 });
  await started.promise;
  const heard = await callProcess(store, { word: "listen" });
  assert.deepEqual(heard, { exitCode: 0, answer: { ended: true } });
  await running;
  assert.equal(await callProcess(store, { word: "comments" }), "never started");
});
