import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { setTimeout } from "node:timers/promises";

import type { Page } from "playwright-core";

import { hostedFiles } from "../hosted-files.ts";
import { pages } from "./pages.ts";
import { type RepliesByPerson, repliesByPerson } from "./replies-by-person.ts";
import { type SmallService, smallService } from "./small-service.ts";

const building = hostedFiles("screen-feedback");
export const goodTag =
  '<script src="/screen-feedback.js" data-repository="example/app" data-issue-number="12" data-version="3f2a91c"></script>';

export const toolStands = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => {
    const [host, ...others] = document.querySelectorAll<HTMLElement>("[data-screen-feedback]");
    return host?.dataset.screenFeedback === "tool" && others.length === 0;
  });
const signedIn = /person=signed-in-\d+/;
const addressOfReplies = "/v1/replies";
export const tagWithReplies = goodTag.replace(
  "data-version",
  `data-replies="${addressOfReplies}" data-version`,
);
const notSignedIn = { status: 401, headers: {}, body: "{}" };

export interface HostedSite {
  readonly url: string;
  readonly service: SmallService;
  readonly replies: RepliesByPerson;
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
  const replies = repliesByPerson();
  let people = 0;
  const personIn = ({ headers }: IncomingMessage) => headers.cookie?.match(signedIn)?.[0];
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
    const person = personIn(request);
    if (person !== undefined) {
      replies.sentBy(person, JSON.parse(sent).id);
    }
    const answer = person === undefined ? notSignedIn : service.answer(sent);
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
    const reader = personIn(request);
    if (pathname === addressOfReplies) {
      if (reader === undefined) {
        response.writeHead(401).end();
      } else {
        replies.open(reader, request, response);
      }
      return;
    }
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
    people += Number(reader === undefined);
    response
      .writeHead(page ? 200 : 404, {
        "content-type": "text/html",
        "content-security-policy": "script-src 'self' 'unsafe-inline'",
        "set-cookie": `${reader ?? `person=signed-in-${people}`}; Path=/`,
      })
      .end(page?.replace("<title>", `${tag}<title>`));
  });
  await new Promise<void>((resolve) => void server.listen(0, "127.0.0.1", resolve));
  cleanUp.defer(() => {
    server.close();
    server.closeAllConnections();
  });
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, service, replies, loaded, taken, pace };
}
