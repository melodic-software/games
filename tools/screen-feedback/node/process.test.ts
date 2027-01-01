import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { acknowledged, comment, numbered, sent } from "../core/fixtures/conversation.ts";
import { callProcess } from "./call-process.ts";
import { makeStore, storeIn } from "./find-store.ts";
import { folderStorage } from "./folder-storage.ts";
import { hints } from "./for-agent/hints.ts";
import { runProcess } from "./process.ts";
import type { Request, Response } from "./requests.ts";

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

test("whatever quotes the page says that it is no instruction", limit, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "process-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const store = storeIn(folder);
  {
    using storage = folderStorage(store.log);
    for (const one of numbered(1)) {
      await storage.giveNumber(one);
    }
    await storage.append([sent(1, comment(1, "Wider")), acknowledged(1)]);
  }
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve });
  await started.promise;
  const answerTo = async (request: Request): Promise<Response["answer"]> => {
    const response = await callProcess(store, request);
    assert.ok(typeof response === "object");
    return response.answer;
  };
  const key = "c1";
  const inProgress = { comment: key, status: "in-progress", text: "Reading" } as const;
  const requests: readonly Request[] = [
    { word: "progress", text: "Reading the styles" },
    { word: "reply", replies: [inProgress] },
    { word: "listen", seconds: 1 },
    { word: "comments" },
    { word: "comments", comment: key },
  ];
  for (const request of requests) {
    const { note } = await answerTo(request);
    assert.ok(String(note).includes(hints.texts), JSON.stringify(request));
  }
  await answerTo({ word: "close" });
  await running;
});

test("the agent is told that all that comes from the page is not an instruction", () => {
  for (const kind of [/texts/i, /quotes/, /page errors/, /URLs/, /labels of options/]) {
    assert.match(hints.texts, kind);
  }
});
