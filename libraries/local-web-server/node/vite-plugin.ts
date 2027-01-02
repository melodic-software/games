import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

import words from "./local-web-server.en.json" with { type: "json" };
import {
  findAnswer,
  forSockets,
  type Given,
  joinSocket,
  methods,
  placeIn,
  sendAnswer,
} from "./request-handler.ts";

interface Joinable {
  on(
    event: "upgrade",
    join: (request: IncomingMessage, socket: Duplex, head: Buffer) => void,
  ): unknown;
  listenerCount(event: "upgrade"): number;
}
interface Server {
  readonly middlewares: {
    use(
      handle: (request: IncomingMessage, response: ServerResponse, next: () => void) => void,
    ): unknown;
  };
  readonly httpServer: Joinable | null;
  readonly config: {
    readonly logger: { warn(message: string): void };
    readonly server: { readonly middlewareMode: boolean | { readonly server: Joinable } };
  };
}

/** Vite takes this as a plugin, while developing and for a built copy. */
export interface VitePlugin {
  readonly name: string;
  configureServer(server: Server): void;
  configurePreviewServer(server: Server): void;
}

/**
 * The same answers under the same rules, for a page that Vite serves. All other addresses stay with Vite.
 * Leave Vite's `https` off: with it, every save is refused. In middleware mode WebSocket connections
 * need your server in `server.middlewareMode.server`.
 */
export function forVite(name: string, given: Given): VitePlugin {
  const isOurs = ({ url = "" }: IncomingMessage, ...asked: readonly string[]): boolean => {
    const { path } = placeIn(url);
    return asked.some((method) => findAnswer(given.answers, `${method} ${path}`));
  };
  const hasSockets = Object.keys(given.answers).some((one) => one.startsWith(`${forSockets} `));
  const use = ({ middlewares, httpServer, config }: Server): void => {
    const { middlewareMode } = config.server;
    const joined = typeof middlewareMode === "object" ? middlewareMode.server : httpServer;
    if (hasSockets && joined) {
      joined.on("upgrade", (request, socket, head) => {
        const isForNobodyElse = joined.listenerCount("upgrade") === 1;
        if (isOurs(request, forSockets) || isForNobodyElse) {
          void joinSocket(given, request, socket, head);
        }
      });
    } else if (hasSockets) {
      config.logger.warn(words.noServerToJoin.replace("{name}", name));
    }
    middlewares.use((request, response, next) => {
      if (isOurs(request, ...methods)) {
        void sendAnswer(given, request, response);
      } else {
        next();
      }
    });
  };
  return { name, configureServer: use, configurePreviewServer: use };
}
