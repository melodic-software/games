import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import words from "./local-web-server.en.json" with { type: "json" };
import { type Given, sendAnswer } from "./request-handler.ts";

/** Ends when it is disposed of. Answers that are on their way get one more second to arrive. */
export interface LocalServer extends AsyncDisposable {
  /**
   * What a person opens, such as http://rank-pictures.localhost:4440/, or http://127.0.0.1:4440/
   * without a name. It does not say localhost, because a browser may take that for [::1], and there
   * the same port can belong to another program.
   */
  readonly address: string;
}

const patienceMilliseconds = 1_000;
const [ipv4, ipv6] = ["127.0.0.1", "::1"];
const label = /^[a-z](?:[a-z\d-]{0,61}[a-z\d])?$/;

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

async function listen(given: Given, port: number, host: string) {
  const open = new Set<ServerResponse>();
  const server = createServer((request, response) => {
    open.add(response);
    response.once("close", () => open.delete(response));
    void sendAnswer(given, request, response);
  }).listen(port, host);
  try {
    await once(server, "listening");
  } catch (error) {
    throw codeOf(error) === "EADDRINUSE"
      ? new Error(words.portTaken.replace("{port}", String(port)))
      : error;
  }
  return {
    port: (server.address() as AddressInfo).port,
    async [Symbol.asyncDispose]() {
      const ended = once(server, "close");
      server.close();
      const impatient = setTimeout(() => server.closeAllConnections(), patienceMilliseconds);
      await Promise.allSettled([...open].map((response) => once(response, "close")));
      clearTimeout(impatient);
      server.closeAllConnections();
      await ended;
    },
  };
}

function ignoreMissingHost(error: unknown): null {
  if (codeOf(error) === "EADDRNOTAVAIL" || codeOf(error) === "EAFNOSUPPORT") {
    return null;
  }
  throw error;
}

/** Serves this computer and nobody else, until it is disposed of. Port 0 takes any free one. */
export async function serveLocally({
  port,
  ...given
}: Given & { readonly port: number }): Promise<LocalServer> {
  const { name } = given;
  if (name !== undefined && !label.test(name)) {
    throw new RangeError(words.badAddress.replace("{name}", name));
  }
  await using starting = new AsyncDisposableStack();
  const { port: taken } = starting.use(await listen(given, port, ipv4));
  if (name) {
    starting.use(await listen(given, taken, ipv6).catch(ignoreMissingHost));
  }
  const running = starting.move();
  return {
    address: `http://${name ? `${name}.localhost` : ipv4}:${taken}/`,
    [Symbol.asyncDispose]: () => running.disposeAsync(),
  };
}
