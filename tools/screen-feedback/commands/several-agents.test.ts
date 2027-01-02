import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import { test } from "node:test";

import { environmentWithoutScreen } from "@melodic-software/browser-launcher/without-screen.ts";

import type { Presence } from "../core/contracts.ts";
import { comment, sent } from "../core/fixtures/conversation.ts";
import type { LogEvent } from "../core/generated/feedback-log.ts";
import { findStore, makeStore } from "../node/find-store.ts";
import { buildOnce } from "../node/fixtures/build-once.ts";
import { writeLog } from "../node/log-file.ts";
import { runProcess } from "../node/process.ts";

const exampleOfRequest = join(
  import.meta.dirname,
  "../schemas/examples/feedback-request.approve.example.json",
);
const page = "http://127.0.0.1/page";

test("a program lists the open sessions, and watches one without taking it over", async (t) => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "several-agents-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const own = { XDG_STATE_HOME: join(folder, "state"), XDG_CONFIG_HOME: join(folder, "config") };
  Object.assign(process.env, own);
  const copy = join(folder, "copy");
  mkdirSync(join(copy, ".git"), { recursive: true });
  function start(...words: readonly string[]) {
    const { INIT_CWD: _own, ...env } = environmentWithoutScreen;
    const child = spawn(
      process.execPath,
      [join(import.meta.dirname, "screen-feedback.ts"), ...words],
      { cwd: copy, env: { ...env, ...own }, stdio: ["ignore", "pipe", "inherit"] },
    );
    t.after(() => void child.kill());
    return child;
  }
  const answerOf = async ({ stdout }: Pick<ChildProcess, "stdout">) =>
    JSON.parse(await text(stdout ?? assert.fail("It prints nothing.")));
  const run = (...words: readonly string[]) => answerOf(start(...words));

  assert.deepEqual(await run("sessions"), { sessions: [] });
  const store = findStore(copy);
  makeStore(store, copy);
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve, build: buildOnce });
  await started.promise;
  assert.deepEqual(await run("sessions"), {
    sessions: [{ folder: copy, store: store.folder, page: null }],
  });

  const asking = ["request", exampleOfRequest, "--page", page];
  const { next } = await run(...asking, "--agent", "Planner 2");
  assert.match(next, /screen-feedback\.ts listen --agent 'Planner 2' --store /);
  await run(...asking);
  const { requests } = await run("comments");
  assert.deepEqual(
    requests.map(({ agent, isReplaced }: Record<string, unknown>) => [agent, isReplaced]),
    [
      ["Planner 2", undefined],
      [undefined, undefined],
    ],
  );

  const listening = start("listen", "--agent", "Planner 2");
  const heard = answerOf(listening);
  const watching = start("watch");
  const lines = createInterface({ input: watching.stdout })[Symbol.asyncIterator]();
  const nextLine = async () => JSON.parse((await lines.next()).value ?? "");
  const first = await nextLine();
  assert.deepEqual(
    (first.events as readonly LogEvent[]).map((one) =>
      one.type === "requested" ? one.request.creator : one.type,
    ),
    [{ type: "Software", name: "Planner 2" }, { type: "Software" }],
  );
  let { agents } = first;
  while (!agents.some(({ isListening }: Record<string, unknown>) => isListening)) {
    ({ agents } = await nextLine());
  }
  assert.equal(listening.exitCode, null, "to watch ends no listen");
  await run("progress", "Mixing colors", "--agent", "Painter");
  ({ agents } = await nextLine());
  assert.deepEqual(
    (agents as readonly Presence[]).map(({ agent, isListening, step }) => [
      agent,
      isListening,
      step?.text,
    ]),
    [
      ["Planner 2", true, undefined],
      [undefined, false, undefined],
      ["Painter", false, "Mixing colors"],
    ],
  );

  writeLog(join(folder, "said"), [sent(1, comment(1, "Wider"))]);
  await run("import", join(folder, "said"));
  const { batches, askBack } = await heard;
  assert.equal(batches[0].comments[0].text, "Wider");
  assert.match(askBack, /--agent 'Planner 2'/);
  const { events } = await nextLine();
  assert.equal(events.length, 3);

  const acknowledging = ["ack", batches[0].id];
  const acknowledged = await run(...acknowledging, "--agent", "Planner 2");
  assert.match(acknowledged.next, / reply c1 in-progress --agent 'Planner 2' /);
  const { note, next: nextOfOther } = await run(...acknowledging, "--agent", "Painter");
  assert.match(note, /read before, by you or by another agent/);
  assert.match(nextOfOther, / listen --agent Painter /, "the comment is the other one's");

  await run("close");
  await running;
  let last = await nextLine();
  while (!last.ended) {
    last = await nextLine();
  }
  assert.match(last.note, /was closed/);
  if (watching.exitCode === null) {
    await once(watching, "exit");
  }
  assert.equal(watching.exitCode, 0);
});
