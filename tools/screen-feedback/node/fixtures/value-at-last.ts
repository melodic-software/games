import assert from "node:assert/strict";
import { setTimeout } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

export async function lastValue<T>(read: () => Promise<T>, wanted: T): Promise<T> {
  const until = AbortSignal.timeout(3000);
  let now = await read();
  while (!(isDeepStrictEqual(now, wanted) || until.aborted)) {
    await setTimeout(20);
    now = await read();
  }
  return now;
}

export async function valueAtLast<T>(read: () => Promise<T>, wanted: T): Promise<T> {
  const now = await lastValue(read, wanted);
  assert.deepEqual(now, wanted);
  return now;
}
