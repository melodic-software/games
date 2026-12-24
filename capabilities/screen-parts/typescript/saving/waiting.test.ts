import assert from "node:assert/strict";
import test from "node:test";

import { hasStopped, reasonOf } from "./reason-of.ts";
import { TookTooLong, withinTime } from "./within-time.ts";

const never = new Promise<never>(() => undefined);

test("A comment was sent to a program that never answered, and nothing worked any more.", async () => {
  let told: AbortSignal | undefined;
  const waiting = withinTime({ milliseconds: 20 }, (signal) => {
    told = signal;
    return never;
  });
  await assert.rejects(waiting, TookTooLong);
  assert.ok(told?.aborted, "the work itself hears that nobody waits");
  assert.ok(hasStopped(told.reason));
});

test("somebody who closes the card no longer waits", async () => {
  const person = new AbortController();
  const waiting = withinTime({ milliseconds: 60_000, stopped: person.signal }, () => never);
  person.abort();
  await assert.rejects(waiting, { name: "AbortError" });
});

test("an answer in time is passed on, and so is a refusal in its own words", async () => {
  assert.equal(await withinTime({ milliseconds: 1000 }, async () => 7), 7);
  const refused = withinTime({ milliseconds: 1000 }, async () => {
    throw new Error("Use letters in the name.");
  });
  await assert.rejects(refused, { message: "Use letters in the name." });
  assert.equal(reasonOf(new Error("Use letters in the name.")), "Use letters in the name.");
});

test("A fault in the code was told as a program that does not answer.", async () => {
  const unreachable = await fetch("http://localhost:1").catch((error: unknown) => error);
  const refusals = ["Failed to fetch", "Load failed", "network error"].map(
    (words) => new TypeError(words),
  );
  for (const gone of [unreachable, ...refusals]) {
    assert.match(reasonOf(gone), /does not answer/);
  }
  const fault = new TypeError("Cannot read properties of undefined (reading 'name')");
  assert.equal(hasStopped(fault), false);
  assert.equal(reasonOf(fault), fault.message);
});

test("whatever was thrown, there are words for it", () => {
  assert.equal(reasonOf("The harbor is full."), "The harbor is full.");
  assert.equal(reasonOf({ message: "The harbor is full." }), "The harbor is full.");
  for (const silent of [undefined, null, "", {}, 7, new Error("")]) {
    assert.match(reasonOf(silent), /nothing says what/);
  }
  assert.match(reasonOf(new Error("EACCES: permission denied, open '/kites'")), /\/kites/);
  assert.match(reasonOf(new Error("ENOSPC: no space left on device")), /disk is full/);
});
