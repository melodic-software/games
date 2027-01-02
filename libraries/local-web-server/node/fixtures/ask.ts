import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import { after } from "node:test";

import type { Answers } from "../request-handler.ts";
import { type LocalServer, serveLocally } from "../serve-locally.ts";

const untilTheEnd = new AsyncDisposableStack();
after(() => untilTheEnd.disposeAsync());

const mayListen = await new Promise<boolean>((resolve) => {
  const probe = createServer();
  probe.once("error", () => resolve(false));
  probe.listen(0, "127.0.0.1", () => probe.close(() => resolve(true)));
});
export const withNetwork = { skip: mayListen ? false : "This shell may not open a network port" };

export function newFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "local-server-"));
  untilTheEnd.defer(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export async function serve(
  answers: Answers,
  more: {
    openToAll?: string[];
    onlyInFrames?: string[];
    largestBytes?: number;
    name?: string;
  } = {},
): Promise<LocalServer> {
  return untilTheEnd.use(await serveLocally({ port: 0, answers, ...more }));
}

interface Given {
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly body?: string | Readable;
}
export interface Told {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly text: string;
}

/** A browser lets no page choose its host or its address as it is written. This does. */
export function ask(address: string, path: string, given: Given = {}): Promise<Told> {
  const { hostname, host, port } = new URL(address);
  const { method = "GET", body } = given;
  const isNamed = hostname.endsWith(".localhost");
  const headers = { ...(isNamed && { host }), ...given.headers };
  const place = isNamed ? `http://127.0.0.1:${port}` : address;
  return new Promise((resolve, reject) => {
    const asking = request(place, { path, method, headers }, (response) => {
      buffer(response).then(
        (content) =>
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            text: content.toString(),
          }),
        reject,
      );
    });
    asking.once("error", reject);
    if (body instanceof Readable) {
      body.pipe(asking);
    } else {
      asking.end(body);
    }
  });
}

/** What the browser says when our own page sends something. */
export const ownPage = (address: string): Record<string, string> => ({
  origin: new URL(address).origin,
  "sec-fetch-site": "same-origin",
  "content-type": "application/json",
});
