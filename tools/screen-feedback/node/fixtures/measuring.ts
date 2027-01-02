import { test } from "node:test";

import type { Told } from "./loop.ts";

export type Any = Told["answer"];
export const say = (name: string, what: unknown): void =>
  void process.stdout.write(`${`MEASURE ${name} ${JSON.stringify(what)}`}\n`);
const limit = { timeout: 240_000 };
export const here = (name: string, act: (cleanUp: AsyncDisposableStack) => Promise<void>) =>
  test(name, limit, async () => {
    await using cleanUp = new AsyncDisposableStack();
    try {
      await act(cleanUp);
    } catch (error) {
      say(`${name} FAILED`, String((error as Error).stack ?? error).slice(0, 1500));
    }
  });
export const attempt = async <R>(act: () => Promise<R>): Promise<R | string> => {
  try {
    return await act();
  } catch (error) {
    return `ERROR ${String(error).slice(0, 500)}`;
  }
};
export const entry = "../node/fixtures/measured-page.ts";
