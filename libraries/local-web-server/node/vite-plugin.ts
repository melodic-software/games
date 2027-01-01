import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

import {
  findAnswer,
  type Given,
  joinSocket,
  methods,
  placeIn,
  sendAnswer,
} from "./request-handler.ts";

interface Server {
  readonly middlewares: {
    use(
      handle: (request: IncomingMessage, response: ServerResponse, next: () => void) => void,
    ): unknown;
  };
  readonly httpServer: {
    on(
      event: "upgrade",
      join: (request: IncomingMessage, socket: Duplex, head: Buffer) => void,
    ): unknown;
  } | null;
}

/** Vite takes this as a plugin, while developing and for a built copy. */
export interface VitePlugin {
  readonly name: string;
  configureServer(server: Server): void;
  configurePreviewServer(server: Server): void;
}

/**
 * The same answers under the same rules, for a page that Vite serves. All other addresses stay with Vite.
 * Leave Vite's `https` off: with it, every save is refused.
 */
export function forVite(name: string, given: Given): VitePlugin {
  const isOurs = ({ url = "" }: IncomingMessage): boolean => {
    const { path } = placeIn(url);
    return methods.some((method) => findAnswer(given.answers, `${method} ${path}`));
  };
  const use = ({ middlewares, httpServer }: Server): void => {
    httpServer?.on("upgrade", (request, socket, head) => {
      if (isOurs(request)) {
        void joinSocket(given, request, socket, head);
      }
    });
    middlewares.use((request, response, next) => {
      if (isOurs(request)) {
        void sendAnswer(given, request, response);
      } else {
        next();
      }
    });
  };
  return { name, configureServer: use, configurePreviewServer: use };
}
