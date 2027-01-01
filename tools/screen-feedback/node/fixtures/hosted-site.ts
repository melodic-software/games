import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { setTimeout } from "node:timers/promises";

import type { Page } from "playwright-core";

import { hostedFiles } from "../hosted-files.ts";
import { pages } from "./pages.ts";
import { type SmallService, smallService } from "./small-service.ts";

const building = hostedFiles("screen-feedback");
export const goodTag =
  '<script src="/screen-feedback.js" data-repository="example/app" data-issue-number="12" data-version="3f2a91c"></script>';

export const toolStands = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => {
    const [host, ...others] = document.querySelectorAll<HTMLElement>("[data-screen-feedback]");
    return host?.dataset.screenFeedback === "tool" && others.length === 0;
  });
const signedIn = "person=signed-in";
const notSignedIn = { status: 401, headers: {}, body: "{}" };

export interface HostedSite {
  readonly url: string;
  readonly service: SmallService;
  readonly loaded: readonly string[];
  readonly taken: readonly string[];
  readonly pace: { milliseconds: number };
}
export async function serveHosted(
  cleanUp: AsyncDisposableStack,
  tag = goodTag,
  beside: Readonly<Record<string, string>> = {},
): Promise<HostedSite> {
  const service = smallService();
  const loaded: string[] = [];
  const taken: string[] = [];
  const pace = { milliseconds: 0 };
  const files = await building;
  async function takeIn(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const sent = await text(request);
    taken.push(sent);
    await setTimeout(pace.milliseconds);
    if (request.socket.destroyed) {
      return;
    }
    const isSignedIn = request.headers.cookie?.includes(signedIn);
    const answer = isSignedIn ? service.answer(sent) : notSignedIn;
    if (answer) {
      response.writeHead(answer.status, answer.headers).end(answer.body);
    } else {
      request.socket.destroy();
    }
  }
  const server = createServer(async (request, response) => {
    if (request.method === "POST" && request.url === "/v1/intake") {
      await takeIn(request, response);
      return;
    }
    const { pathname } = new URL(request.url ?? "/", "http://site");
    const script = files.get(pathname.slice(1));
    if (script !== undefined) {
      loaded.push(pathname);
      response.writeHead(200, { "content-type": "text/javascript" }).end(script);
      return;
    }
    const { [pathname]: file } = beside;
    if (file !== undefined) {
      response.writeHead(200, { "content-type": "application/json" }).end(file);
      return;
    }
    const page = pages[request.url ?? ""];
    response
      .writeHead(page ? 200 : 404, {
        "content-type": "text/html",
        "content-security-policy": "script-src 'self' 'unsafe-inline'",
        "set-cookie": `${signedIn}; Path=/`,
      })
      .end(page?.replace("<title>", `${tag}<title>`));
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  cleanUp.defer(() => {
    server.close();
    server.closeAllConnections();
  });
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, service, loaded, taken, pace };
}
