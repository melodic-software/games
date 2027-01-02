import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

import words from "./local-web-server.en.json" with { type: "json" };
import {
  findAnswer,
  forSockets,
  type Given,
  hasSockets,
  joinSocket,
  methods,
  placeIn,
  sendAnswer,
} from "./request-handler.ts";

type Join = (request: IncomingMessage, socket: Duplex, head: Buffer) => void;
interface Joinable {
  on(event: "upgrade", join: Join): unknown;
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

interface Member {
  readonly isOwner: (request: IncomingMessage) => boolean;
  readonly join: Join;
}
const membersOf = new WeakMap<Joinable, Map<string, Member>>();

function joinServer(joined: Joinable, name: string, member: Member): void {
  const known = membersOf.get(joined);
  if (known) {
    known.set(name, member);
    return;
  }
  const members = new Map([[name, member]]);
  membersOf.set(joined, members);
  joined.on("upgrade", (request, socket, head) => {
    const all = [...members.values()];
    const isForNobodyElse = joined.listenerCount("upgrade") === 1;
    const owner = all.find(({ isOwner }) => isOwner(request));
    (owner ?? (isForNobodyElse ? all[0] : undefined))?.join(request, socket, head);
  });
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
 * need your server in `server.middlewareMode.server`. One to an address without an answer is refused,
 * unless something else listens for connections there too, such as Vite itself while its `ws` is on.
 */
export function forVite(name: string, given: Given): VitePlugin {
  const isOurs = ({ url = "" }: IncomingMessage, ...asked: readonly string[]): boolean => {
    const { path } = placeIn(url);
    return asked.some((method) => findAnswer(given.answers, `${method} ${path}`));
  };
  const isForSockets = hasSockets(given);
  const use = ({ middlewares, httpServer, config }: Server): void => {
    const { middlewareMode } = config.server;
    const joined = typeof middlewareMode === "object" ? middlewareMode.server : httpServer;
    if (isForSockets && joined) {
      joinServer(joined, name, {
        isOwner: (request) => isOurs(request, forSockets),
        join: (request, socket, head) => void joinSocket(given, request, socket, head),
      });
    } else if (isForSockets) {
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
