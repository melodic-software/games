import { once } from "node:events";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { type Given, sendAnswer } from "./answers.ts";
import words from "./words/en.json" with { type: "json" };

/** Ends when it is disposed of. Answers that are on their way still arrive. */
export interface LocalServer extends AsyncDisposable {
  /** What a person opens, such as http://localhost:4440/. */
  readonly address: string;
}

const patienceMilliseconds = 1_000;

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
  server.listen(port, "127.0.0.1");
  try {
    await once(server, "listening");
  } catch (error) {
    throw (error as NodeJS.ErrnoException).code === "EADDRINUSE"
      ? new Error(words.portTaken.replace("{port}", String(port)))
      : error;
  }
  return {
    address: `http://localhost:${(server.address() as AddressInfo).port}/`,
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
