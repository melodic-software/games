import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";

import words from "./local-web-server.en.json" with { type: "json" };
import { type Given, joinSocket, sendAnswer } from "./request-handler.ts";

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
  const begun = performance.now();
  const seen: string[] = [];
  Reflect.set(globalThis, "seenByServer", seen);
  const note = (words: string): unknown =>
    seen.push(`${Math.round(performance.now() - begun)} ${words}`);
  server.on("connection", (socket) => {
    const from = socket.remotePort;
    note(`joined ${from}`);
    socket.once("data", (data) => note(`first bytes ${from} ${data.length}`));
    socket.once("close", () => note(`left ${from}`));
  });
  server.on("request", ({ url, socket }, response) => {
    const from = socket.remotePort;
    note(`asked ${from} ${url}`);
    response.once("close", () => note(`answered ${from} ${url} ${response.writableFinished}`));
  });
  server.on("clientError", (error) => note(`error ${error.message}`));
  const sockets = new Set<Duplex>();
  server.on("upgrade", (request, socket, head) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    void joinSocket(given, request, socket, head);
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
