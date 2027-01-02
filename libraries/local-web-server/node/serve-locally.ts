import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import words from "./local-web-server.en.json" with { type: "json" };
import { type Given, sendAnswer } from "./request-handler.ts";

/**
 * Ends when it is disposed of. Answers that are on their way get one more second to arrive. A stream
 * of events never arrives, so it ends at once.
 */
export interface LocalServer extends AsyncDisposable {
  /**
   * What a person opens, such as http://127.0.0.1:4440/. It does not say localhost, because a
   * browser may take that for [::1], and there the same port can belong to another program.
   */
  readonly address: string;
}

const patienceMilliseconds = 1_000;
const host = "127.0.0.1";

const isEndless = (response: ServerResponse): boolean =>
  String(response.getHeader("content-type")).startsWith("text/event-stream");

/** Serves this computer and nobody else, until it is disposed of. Port 0 takes any free one. */
export async function serveLocally({
  port,
  ...given
}: Given & { readonly port: number }): Promise<LocalServer> {
  const open = new Set<ServerResponse>();
  const server = createServer((request, response) => {
    open.add(response);
    response.once("close", () => open.delete(response));
    void sendAnswer(given, request, response);
  });
  server.listen(port, host);
  try {
    await once(server, "listening");
  } catch (error) {
    throw (error as NodeJS.ErrnoException).code === "EADDRINUSE"
      ? new Error(words.portTaken.replace("{port}", String(port)))
      : error;
  }
  return {
    address: `http://${host}:${(server.address() as AddressInfo).port}/`,
    async [Symbol.asyncDispose]() {
      const ended = once(server, "close");
      server.close();
      const impatient = setTimeout(() => server.closeAllConnections(), patienceMilliseconds);
      const left = [...open].map((response) => once(response, "close"));
      for (const response of open) {
        if (isEndless(response)) {
          response.destroy();
        }
      }
      await Promise.allSettled(left);
      clearTimeout(impatient);
      server.closeAllConnections();
      await ended;
    },
  };
}
