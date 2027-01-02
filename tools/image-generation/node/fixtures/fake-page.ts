import assert from "node:assert/strict";
import type { TestContext } from "node:test";

/** Starts a tool that opens a page, and gives what a browser would do there. The page is finished after the test in any case. */
export async function openPage<Result>(
  context: TestContext,
  start: (port: number) => Promise<Result>,
) {
  const said = Promise.withResolvers<string | undefined>();
  context.mock.method(console, "error", (words: string) => {
    const [found] = /http:\S+/.exec(words) ?? [];
    if (found) {
      said.resolve(found);
    }
  });
  const ending = start(0);
  const address = await Promise.race([said.promise, ending.then(() => undefined)]);
  assert.ok(address);
  const reachable = new URL(address);
  reachable.hostname = "127.0.0.1";
  const get = (path: string): Promise<Response> => fetch(new URL(path, reachable));
  const post = (path: string, body: unknown): Promise<Response> =>
    fetch(new URL(path, reachable), {
      method: "POST",
      headers: { "content-type": "application/json", origin: reachable.origin },
      body: JSON.stringify(body),
    });
  context.after(() => post("finish", {}).catch(() => undefined));
  return { address, ending, get, post };
}
