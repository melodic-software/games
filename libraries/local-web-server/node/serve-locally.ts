import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

import words from "./local-web-server.en.json" with { type: "json" };
import { type Given, hasSockets, joinSocket, sendAnswer } from "./request-handler.ts";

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
const freePortAttempts = 5;
const label = /^[a-z](?:[a-z\d-]{0,61}[a-z\d])?$/;

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

interface Listening extends AsyncDisposable {
  readonly port: number;
}

async function listen(given: Given, port: number, host: string): Promise<Listening> {
  const open = new Set<ServerResponse>();
  const server = createServer((request, response) => {
    open.add(response);
    response.once("close", () => open.delete(response));
    void sendAnswer(given, request, response);
  });
  const sockets = new Set<Duplex>();
  let isEnding = false;
  if (hasSockets(given)) {
    server.on("upgrade", (request, socket, head) => {
      if (isEnding) {
        socket.destroy();
        return;
      }
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
      void joinSocket(given, request, socket, head);
    });
  }
  server.listen(port, host);
  await once(server, "listening");
  return {
    port: (server.address() as AddressInfo).port,
    async [Symbol.asyncDispose]() {
      const ended = once(server, "close");
      isEnding = true;
      server.close();
      for (const socket of sockets) {
        socket.destroy();
      }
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

async function listenEverywhere(given: Given, port: number): Promise<Listening> {
  await using starting = new AsyncDisposableStack();
  const first = starting.use(await listen(given, port, ipv4));
  const second = given.name ? await listen(given, first.port, ipv6).catch(ignoreMissingHost) : null;
  const servers = second ? [first, second] : [first];
  starting.move();
  return {
    port: first.port,
    async [Symbol.asyncDispose]() {
      await Promise.all(servers.map((server) => server[Symbol.asyncDispose]()));
    },
  };
}

async function listenSomewhere(given: Given, port: number, attempts: number): Promise<Listening> {
  try {
    return await listenEverywhere(given, port);
  } catch (error) {
    if (codeOf(error) !== "EADDRINUSE") {
      throw error;
    }
    if (port === 0 && attempts > 1) {
      return listenSomewhere(given, port, attempts - 1);
    }
    throw new Error(words.portTaken.replace("{port}", String(port)));
  }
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
  const running = await listenSomewhere(given, port, freePortAttempts);
  return {
    address: `http://${name ? `${name}.localhost` : ipv4}:${running.port}/`,
    [Symbol.asyncDispose]: () => running[Symbol.asyncDispose](),
  };
}
