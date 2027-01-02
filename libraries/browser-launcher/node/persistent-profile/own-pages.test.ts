import assert from "node:assert/strict";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { PassThrough } from "node:stream";
import test from "node:test";

import { connectToOwnPages } from "./own-pages.ts";

test("A browser that closed while Playwright connected kept the tool waiting.", {
  timeout: 10_000,
}, async () => {
  const url = "data:,the-window";
  const [stdin, stdout] = [new PassThrough().resume(), new PassThrough()];
  const window = { targetId: "1", type: "page", url };
  const message = { method: "Target.targetCreated", params: { targetInfo: window } };
  stdout.end(`${JSON.stringify(message)}\n`);
  const holder = { stdin, stdout } as unknown as ChildProcessWithoutNullStreams;
  await assert.rejects(connectToOwnPages(holder, url), /closed/);
});
