import type { IncomingMessage, ServerResponse } from "node:http";

import { findAnswer, type Given, methods, placeIn, sendAnswer } from "./request-handler.ts";

interface Server {
  readonly middlewares: {
    use(
      handle: (request: IncomingMessage, response: ServerResponse, next: () => void) => void,
    ): unknown;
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
 * Leave Vite's `https` off: with it, every save is refused.
 */
export function forVite(name: string, given: Given): VitePlugin {
  const isOurs = ({ url = "" }: IncomingMessage): boolean => {
    const { path } = placeIn(url);
    return methods.some((method) => findAnswer(given.answers, `${method} ${path}`));
  };
  const use = ({ middlewares }: Server): void => {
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
