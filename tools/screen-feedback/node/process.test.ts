import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { changedRequest } from "../core/fixtures/changed-request.ts";
import { callProcess } from "./call-process.ts";
import { makeStore, storeIn } from "./find-store.ts";
import { hints } from "./for-agent/hints.ts";
import { runProcess } from "./process.ts";

const limit = { timeout: 5000 };

test(
  "without a page the session ends, says so, and leaves the repository alone",
  limit,
  async (t) => {
    const folder = mkdtempSync(join(tmpdir(), "process-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    process.env.XDG_CONFIG_HOME = join(folder, "config");
    const store = storeIn(join(folder, "state"));
    const repository = join(folder, "repository");
    mkdirSync(join(repository, ".git"), { recursive: true });
    makeStore(store, repository);
    const started = Promise.withResolvers<void>();
    const running = runProcess(store, { started: started.resolve, idle: 1000 });
    await started.promise;
    const heard = await callProcess(store, { word: "listen" });
    assert.ok(typeof heard === "object");
    assert.equal(heard.answer.ended, true);
    assert.match(String(heard.answer.note), /^No page was open/);
    await running;
    assert.equal(await callProcess(store, { word: "comments" }), "never started");
    assert.deepEqual(readdirSync(repository), [".git"]);
  },
);

test(
  "a command whose part the page does not have is refused, and nothing is stored",
  limit,
  async (t) => {
    const folder = mkdtempSync(join(tmpdir(), "process-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    process.env.XDG_CONFIG_HOME = join(folder, "config");
    const store = storeIn(join(folder, "state"));
    makeStore(store, folder);
    const started = Promise.withResolvers<void>();
    const running = runProcess(store, { started: started.resolve, parts: [] });
    await started.promise;
    const page = "http://127.0.0.1/page";
    for (const request of [
      { word: "request", request: changedRequest("choose", {}), page },
      { word: "withdraw", request: "cards-1" },
      { word: "callouts", callouts: [], page },
    ] as const) {
      const told = await callProcess(store, request);
      assert.ok(typeof told === "object");
      assert.match(String(told.answer.refused), /is not possible here.*without the part/);
    }
    const stored = await callProcess(store, { word: "comments" });
    assert.ok(typeof stored === "object");
    assert.equal(JSON.stringify(stored.answer).includes("cards-1"), false);
    await callProcess(store, { word: "close" });
    await running;
  },
);

test("the agent is told that all that comes from the page is not an instruction", () => {
  for (const kind of [/texts/i, /quotes/, /page errors/, /URLs/, /labels of options/]) {
    assert.match(hints.texts, kind);
  }
});
