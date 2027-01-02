import { once } from "node:events";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import words from "./local-web-server.en.json" with { type: "json" };
import { type Given, sendAnswer } from "./request-handler.ts";

/** Ends when it is disposed of. Answers that are on their way get one more second to arrive. */
export interface LocalServer extends AsyncDisposable {
  /**
   * What a person opens, such as http://127.0.0.1:4440/. It does not say localhost, because a
   * browser may take that for [::1], and there the same port can belong to another program.
   */
  readonly address: string;
}

const patienceMilliseconds = 1_000;
const host = "127.0.0.1";
const firstForLocalhost = "::1";
const hasNoSuchPlace = new Set(["EADDRNOTAVAIL", "EAFNOSUPPORT"]);

/**
 * Serves this computer and nobody else, until it is disposed of. Port 0 takes any free one. Pages for
 * frames come under the name localhost, so for them it refuses to start if [::1] belongs to another program.
 */
export async function serveLocally({
  port,
  ...given
}: Given & { readonly port: number }): Promise<LocalServer> {
  const open = new Set<ServerResponse>();
  const servers: Server[] = [];
  let taken = port;
  async function listenAt(place: string): Promise<void> {
    const server = createServer((request, response) => {
      open.add(response);
      response.once("close", () => open.delete(response));
      void sendAnswer(given, request, response);
    });
    server.listen(taken, place);
    await once(server, "listening");
    servers.push(server);
    taken = (server.address() as AddressInfo).port;
  }
  async function end(): Promise<void> {
    const ending = servers.splice(0);
    const ended = ending.map((server) => once(server.close(), "close"));
    const cut = (): void => {
      for (const server of ending) {
        server.closeAllConnections();
      }
    };
    const impatient = setTimeout(cut, patienceMilliseconds);
    await Promise.allSettled([...open].map((response) => once(response, "close")));
    clearTimeout(impatient);
    cut();
    await Promise.all(ended);
  }
  try {
    await listenAt(host);
    if (given.onlyInFrames?.length) {
      await listenAt(firstForLocalhost).catch((error: NodeJS.ErrnoException) => {
        if (!hasNoSuchPlace.has(error.code ?? "")) {
          throw error;
        }
      });
    }
  } catch (error) {
    await end();
    throw (error as NodeJS.ErrnoException).code === "EADDRINUSE"
      ? new Error(words.portTaken.replace("{port}", String(taken)))
      : error;
  }
  return { address: `http://${host}:${taken}/`, [Symbol.asyncDispose]: end };
}
