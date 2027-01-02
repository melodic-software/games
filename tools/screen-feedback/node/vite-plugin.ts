import { forVite, type VitePlugin } from "@melodic-software/local-web-server";

import { screenFeedback, scriptOfTool } from "./http-handler.ts";

type Served = Parameters<VitePlugin["configureServer"]>[0];
interface Server extends Served {
  readonly config: Served["config"] & { readonly root: string };
}
const name = "screen-feedback";

/**
 * A plugin for Vite that brings the tool into every page of the dev server, and into nothing that is
 * built. An agent in the same working copy hears what is said.
 */
export const screenFeedbackVitePlugin = () => ({
  name,
  apply: "serve" as const,
  configureServer: (server: Server): void =>
    forVite(name, { answers: screenFeedback(server.config.root) }).configureServer(server),
  transformIndexHtml: () => [
    { tag: "script", attrs: { src: scriptOfTool }, injectTo: "head-prepend" as const },
  ],
});
