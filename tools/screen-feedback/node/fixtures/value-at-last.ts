import { setTimeout } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

export async function valueAtLast<T>(read: () => Promise<T>, wanted: T): Promise<T> {
  const until = AbortSignal.timeout(3000);
  let now = await read();
  while (!(isDeepStrictEqual(now, wanted) || until.aborted)) {
    await setTimeout(20);
    now = await read();
  }
  return now;
}
