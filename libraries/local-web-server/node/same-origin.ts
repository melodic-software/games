import type { IncomingMessage } from "node:http";
import { constants as http } from "node:http2";

import { Refusal } from "./http-error.ts";
import words from "./local-web-server.en.json" with { type: "json" };

type Request = Pick<IncomingMessage, "headers" | "method" | "socket">;

const ownNames = ["localhost", "127.0.0.1", "[::1]"];
const thisComputer = /^(?:::ffff:)?127\.|^::1$/;

export const isReading = ({ method }: Pick<Request, "method">): boolean =>
  method === "GET" || method === "HEAD";

interface Rules {
  readonly isOpenToAll?: boolean;
  readonly isOnlyInFrames?: boolean;
  readonly name?: string | undefined;
}

/** The one place that decides who gets an answer. A sandboxed page has no origin, and gets not even what is open to all. */
export function refuseStrangers(
  request: Request,
  { isOpenToAll = false, isOnlyInFrames = false, name }: Rules,
): void {
  const names = name ? [...ownNames, `${name}.localhost`] : ownNames;
  if (!isFromHere(request) || !isUnder(names, request) || hasNoOrigin(request)) {
    throw new Refusal(words.notOurPage, http.HTTP_STATUS_FORBIDDEN);
  }
  if (isReading(request) && isOnlyInFrames) {
    if (request.headers["sec-fetch-dest"] !== "iframe") {
      throw new Refusal(words.onlyInFrames, http.HTTP_STATUS_FORBIDDEN);
    }
  } else if (isReading(request)) {
    if (!isOpenToAll && !mayRead(request)) {
      throw new Refusal(words.notOurPage, http.HTTP_STATUS_FORBIDDEN);
    }
  } else if (!mayAct(request)) {
    throw new Refusal(words.notAllowed, http.HTTP_STATUS_FORBIDDEN);
  } else if (!isJson(request)) {
    throw new Refusal(words.notJson, http.HTTP_STATUS_UNSUPPORTED_MEDIA_TYPE);
  }
}

const isFromHere = ({ socket }: Request): boolean => thisComputer.test(socket.remoteAddress ?? "");

const isUnder = (names: readonly string[], { headers, socket }: Request): boolean =>
  names.some((name) => headers.host === `${name}:${socket.localPort}`);

const hasNoOrigin = ({ headers }: Request): boolean => headers.origin === "null";

function mayRead({ headers }: Request): boolean {
  const from = headers["sec-fetch-site"] ?? "none";
  const isLink =
    headers["sec-fetch-mode"] === "navigate" && headers["sec-fetch-dest"] === "document";
  const isOwn = headers.origin === undefined || headers.origin === ownOrigin(headers);
  return isLink || (isOwn && (from === "same-origin" || from === "none"));
}

const mayAct = ({ headers }: Request): boolean =>
  headers.origin === ownOrigin(headers) &&
  (headers["sec-fetch-site"] ?? "same-origin") === "same-origin";

const ownOrigin = ({ host }: Request["headers"]): string => `http://${host}`;

const isJson = ({ headers }: Request): boolean =>
  headers["content-type"]?.split(";")[0]?.trim().toLowerCase() === "application/json";
