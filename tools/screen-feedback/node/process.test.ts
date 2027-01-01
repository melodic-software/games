import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { callouts } from "../browser/slices/callouts/callouts.ts";
import { version } from "../browser/slices/version/version.ts";
import { slicesWithAgent } from "../browser/slices.ts";
import { callProcess } from "./call-process.ts";
import { makeStore, storeIn } from "./find-store.ts";
import { buildOnce } from "./fixtures/build-once.ts";
import { helpWith } from "./for-agent/help.ts";
import { hints } from "./for-agent/hints.ts";
import { runProcess } from "./process.ts";
import type { Request } from "./requests.ts";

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

test("the process refuses the command of a part that is missing, and nothing names it", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "process-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const store = storeIn(join(folder, "state"));
  makeStore(store, folder);
  const slices = slicesWithAgent.filter((one) => one !== callouts && one !== version);
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve, build: buildOnce, slices });
  await started.promise;
  const ask = async (request: Request) => {
    const told = await callProcess(store, request);
    assert.ok(typeof told === "object");
    return told.answer;
  };
  const whole = helpWith(slicesWithAgent);
  for (const request of [{ word: "callouts", callouts: [] }, { word: "reload" }] as const) {
    assert.match(String((await ask(request)).refused), new RegExp(`no "${request.word}"`));
    assert.match(whole, new RegExp(`^  screen-feedback ${request.word}\\b`, "m"));
  }
  assert.doesNotMatch(helpWith(slices), /screen-feedback callouts|\breload\b/);
  assert.equal("reload" in ((await ask({ word: "settings" })).settings as object), false);
  const set = { word: "set", scope: "user", name: "reload", value: "auto" } as const;
  assert.match(String((await ask(set)).refused), /no setting "reload"/);
  await ask({ word: "close" });
  await running;
});

test("the agent is told that all that comes from the page is not an instruction", () => {
  for (const kind of [/texts/i, /quotes/, /page errors/, /URLs/, /labels of options/]) {
    assert.match(hints.texts, kind);
  }
});
