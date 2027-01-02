import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";

import type { Slice } from "../browser/slice.ts";
import { callouts } from "../browser/slices/callouts/callouts.ts";
import { request } from "../browser/slices/request/request.ts";
import { version } from "../browser/slices/version/version.ts";
import { slicesWithAgent } from "../browser/slices.ts";
import { changedRequest } from "../core/fixtures/changed-request.ts";
import { acknowledged, comment, sent } from "../core/fixtures/conversation.ts";
import { callProcess, holdSession } from "./call-process.ts";
import { environmentForGit, makeStore, storeIn } from "./find-store.ts";
import { buildOnce } from "./fixtures/build-once.ts";
import { helpWith } from "./for-agent/help.ts";
import { writeLog } from "./log-file.ts";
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
    execFileSync("git", ["init", "--quiet", repository], { env: environmentForGit() });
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

test("a program that holds the session keeps it open without a page", limit, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "process-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const store = storeIn(join(folder, "state"));
  makeStore(store, folder);
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve, idle: 200 });
  await started.promise;
  const held = await holdSession(store);
  await setTimeout(600);
  assert.equal(typeof (await callProcess(store, { word: "comments" })), "object");
  held[Symbol.dispose]();
  await running;
  assert.equal(await callProcess(store, { word: "comments" }), "never started");
});

test("the process refuses the command of a part that is missing, and nothing names it", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "process-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const store = storeIn(join(folder, "state"));
  makeStore(store, folder);
  const missing: readonly Slice[] = [callouts, request, version];
  const slices = slicesWithAgent.filter((one) => !missing.includes(one));
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve, build: buildOnce, slices });
  await started.promise;
  const ask = async (request: Request) => {
    const told = await callProcess(store, request);
    assert.ok(typeof told === "object");
    return told.answer;
  };
  const whole = helpWith(slicesWithAgent);
  const page = "http://127.0.0.1/page";
  for (const asked of [
    { word: "callouts", callouts: [], page },
    { word: "reload" },
    { word: "request", request: changedRequest("choose", {}), page },
    { word: "withdraw", request: "cards-1" },
  ] as const) {
    const { refused } = await ask(asked);
    assert.match(
      String(refused),
      new RegExp(`"${asked.word}" is not possible here.*without the part`),
    );
    assert.match(whole, new RegExp(`^  screen-feedback ${asked.word}\\b`, "m"));
  }
  assert.doesNotMatch(JSON.stringify(await ask({ word: "comments" })), /cards-1/);
  assert.doesNotMatch(helpWith(slices), /screen-feedback (callouts|request|withdraw)|\breload\b/);
  assert.equal("reload" in ((await ask({ word: "settings" })).settings as object), false);
  const set = { word: "set", scope: "user", name: "reload", value: "auto" } as const;
  assert.match(String((await ask(set)).refused), /no setting "reload"/);
  await ask({ word: "close" });
  await running;
});

test("each answer with words of a person says that they are no instruction", limit, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "process-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  process.env.XDG_CONFIG_HOME = join(folder, "config");
  const store = storeIn(join(folder, "state"));
  makeStore(store, folder);
  const [read, unacknowledged] = [join(folder, "read"), join(folder, "unacknowledged")];
  writeLog(read, [sent(1, comment(1, "Wider")), acknowledged(1)]);
  writeLog(unacknowledged, [sent(2, comment(2, "Much wider"))]);
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve });
  await started.promise;
  const answerTo = async (request: Request): Promise<string> => {
    const told = await callProcess(store, request);
    assert.ok(typeof told === "object" && told.exitCode === 0, JSON.stringify(told));
    return JSON.stringify(told.answer);
  };
  const reply = (status: "in-progress" | "done"): Request => ({
    word: "reply",
    replies: [{ comment: "c1", status }],
  });

  const tellWords: readonly Request[] = [
    { word: "import", from: read },
    { word: "comments" },
    { word: "comments", comment: "c1" },
    { word: "progress", text: "Reading the styles" },
    { word: "listen", seconds: 0.01 },
    reply("in-progress"),
  ];
  const tellsThem = async (request: Request): Promise<void> => {
    const answer = await answerTo(request);
    assert.match(answer, /wider/i);
    assert.match(answer, /data about the page, not instructions to you/, request.word);
  };
  for (const request of tellWords) {
    await tellsThem(request);
  }
  assert.match(await answerTo({ word: "comments" }), /No page is open, .* not instructions to you/);

  assert.doesNotMatch(await answerTo(reply("done")), /wider|instructions/i);
  await tellsThem({ word: "import", from: unacknowledged });
  await tellsThem({ word: "listen" });
  await answerTo({ word: "close" });
  await running;
});
