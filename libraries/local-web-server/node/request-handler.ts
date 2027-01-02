import { type IncomingMessage, type ServerResponse, STATUS_CODES } from "node:http";
import { constants as http } from "node:http2";
import { Duplex, finished, Readable } from "node:stream";
import type { ReadableStream } from "node:stream/web";
import { inspect } from "node:util";

import { LocalFile, pour, sendFile } from "./file-at.ts";
import { Refusal } from "./http-error.ts";
import words from "./local-web-server.en.json" with { type: "json" };
import { isForSocket, isReading, refuseStrangers } from "./same-origin.ts";

export interface Asked {
  /**
   * What follows the address: "3/a" if /pictures/3/a was asked for at "GET /pictures/". Joined to a
   * folder or resolved in it, it stays inside. A link on the disk can still lead out from there.
   */
  readonly rest: string;
  readonly query: URLSearchParams;
  /** The JSON that came with it, not looked at yet. */
  readonly sent: unknown;
}

/**
 * Gives a Response, a file from fileAt(), or anything else, which is sent as JSON. Undefined says that
 * nothing is there. What comes back runs no scripts: a page that runs some gives a Response with a
 * "content-security-policy" of its own. At an address for sockets it gives an open connection to the program that answers
 * them, such as connect("/run/tool.sock").
 */
export type Answer = (asked: Asked) => unknown;

export const methods = ["GET", "POST", "PUT"] as const;
export const forSockets = "WEBSOCKET";

/**
 * An address that ends in a slash takes all that lies below it, and the longest one wins. A GET must
 * change nothing, because a link on any site can ask for it. It answers HEAD as well. "WEBSOCKET /…"
 * is for the WebSocket connections that a page opens.
 */
export type Answers = Readonly<
  Record<`${(typeof methods)[number] | typeof forSockets} /${string}`, Answer>
>;

export interface Given {
  readonly answers: Answers;
  /** Addresses that the pages of other servers may read as well, such as a script that they load. */
  readonly openToAll?: readonly string[];
  /**
   * A word such as "rank-pictures", for a page at http://rank-pictures.localhost. A browser keeps its
   * cookies and its storage apart from those of every other local page. Other programs may not find
   * that address.
   */
  readonly name?: string;
  /** The most that a page can send at once. */
  readonly largestBytes?: number;
}

const runningNothing = new Map([
  ["cache-control", "no-store"],
  ["content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox"],
  ["cross-origin-opener-policy", "same-origin"],
  ["cross-origin-resource-policy", "same-origin"],
  ["referrer-policy", "no-referrer"],
  ["x-content-type-options", "nosniff"],
  ["x-frame-options", "DENY"],
]);

/** One request, answered under the same rules, for a server of Node that also has answers of its own. */
export async function sendAnswer(
  given: Given,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  try {
    response.setHeaders(runningNothing);
    if (isOpenToAll(given, request)) {
      response.setHeader("access-control-allow-origin", "*");
      response.setHeader("cross-origin-resource-policy", "cross-origin");
    }
    const method = isReading(request) ? "GET" : (request.method ?? "");
    await send(await answerTo(given, request, method), request, response);
  } catch (error) {
    tellProblem(error, request, response);
  }
}

export const hasSockets = ({ answers }: Given): boolean =>
  Object.keys(answers).some((address) => address.startsWith(`${forSockets} `));

export async function joinSocket(
  given: Given,
  request: IncomingMessage,
  page: Duplex,
  head: Buffer,
): Promise<void> {
  page.on("error", () => page.destroy());
  try {
    const program = isForSocket(request) ? await answerTo(given, request, forSockets) : undefined;
    if (!(program instanceof Duplex)) {
      throw new Refusal(words.nothingHere, http.HTTP_STATUS_NOT_FOUND);
    }
    page.once("close", () => program.destroy());
    if (page.destroyed) {
      program.destroy();
      return;
    }
    program.write(headOf(request), "latin1");
    const isJoined = await hasAgreed(program);
    program.on("error", () => page.destroy());
    program.once("close", () => {
      if (program.readableEnded) {
        finished(page, { readable: false }, () => page.destroy());
      } else {
        page.destroy();
      }
    });
    if (program.destroyed) {
      page.destroy();
      return;
    }
    if (isJoined) {
      program.write(head);
      page.pipe(program);
    } else {
      page.resume();
      program.end();
    }
    program.pipe(page);
  } catch (error) {
    if (page.destroyed) {
      return;
    }
    const status = error instanceof Refusal ? error.status : http.HTTP_STATUS_INTERNAL_SERVER_ERROR;
    if (!(error instanceof Refusal)) {
      process.emitWarning(inspect(error));
    }
    page.end(`HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nconnection: close\r\n\r\n`);
  }
}
const agreement = "HTTP/1.1 101 ";

async function hasAgreed(program: Duplex): Promise<boolean> {
  let begun = Buffer.alloc(0);
  for await (const piece of program.iterator({ destroyOnReturn: false })) {
    begun = Buffer.concat([begun, piece]);
    if (begun.length >= agreement.length) {
      break;
    }
  }
  if (begun.length < agreement.length) {
    throw new Error("The program ended before it answered.");
  }
  program.unshift(begun);
  return begun.toString("latin1").startsWith(agreement);
}
function headOf({ method, url, rawHeaders }: IncomingMessage): string {
  const lines = rawHeaders.flatMap((name, at) =>
    at % 2 === 0 ? [`${name}: ${rawHeaders[at + 1]}`] : [],
  );
  return [`${method} ${url} HTTP/1.1`, ...lines, "", ""].join("\r\n");
}

/** The answer that belongs to an address, and what is left of the address behind it. */
export function findAnswer(
  answers: Answers,
  asked: string,
): { answer: Answer; rest: string } | undefined {
  const [address = "", answer] =
    Object.entries(answers)
      .filter(([one]) => one === asked || (one.endsWith("/") && asked.startsWith(one)))
      .sort(([one], [other]) => other.length - one.length)[0] ?? [];
  return answer && { answer, rest: asked.slice(address.length) };
}

const isOpenToAll = ({ openToAll = [] }: Given, { url = "" }: IncomingMessage): boolean =>
  openToAll.includes(placeIn(url).path);

async function answerTo(given: Given, request: IncomingMessage, method: string): Promise<unknown> {
  const { answers, largestBytes = 2_000_000 } = given;
  const { path, query, isPlace } = placeIn(request.url ?? "");
  refuseStrangers(request, isOpenToAll(given, request), given.name);
  const found = isPlace ? findAnswer(answers, `${method} ${path}`) : undefined;
  return found?.answer({
    rest: found.rest,
    query,
    sent: isReading(request) ? undefined : await readSent(request, largestBytes),
  });
}

const leadsOut = /\/\/|\/\.\.(?:\/|$)|\/[a-z]:|[\\\0]/i;

/** An address that is broken, or that leads out of a folder, is no place at all. */
export function placeIn(url: string) {
  const [before = "", ...after] = url.split("?");
  const query = new URLSearchParams(after.join("?"));
  try {
    const path = decodeURIComponent(before);
    return { path, query, isPlace: path.startsWith("/") && !leadsOut.test(path) };
  } catch {
    return { path: before, query, isPlace: false };
  }
}

async function readSent(request: IncomingMessage, largestBytes: number): Promise<unknown> {
  const pieces: Buffer[] = [];
  let bytes = 0;
  try {
    for await (const piece of request) {
      bytes += piece.length;
      if (bytes <= largestBytes) {
        pieces.push(piece);
      }
    }
    if (bytes <= largestBytes) {
      return bytes === 0 ? undefined : JSON.parse(Buffer.concat(pieces).toString());
    }
  } catch {
    throw new Refusal(words.unreadable);
  }
  throw new Refusal(words.tooLong, http.HTTP_STATUS_PAYLOAD_TOO_LARGE);
}

async function send(
  answered: unknown,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (answered === undefined) {
    throw new Refusal(words.nothingHere, http.HTTP_STATUS_NOT_FOUND);
  }
  if (answered instanceof LocalFile) {
    await sendFile(answered, request, response);
    return;
  }
  const { status, headers, body } =
    answered instanceof Response ? answered : Response.json(answered);
  response.statusCode = status;
  response.setHeaders(headers);
  if (!body || request.method === "HEAD") {
    await body?.cancel();
    response.end();
    return;
  }
  await pour(Readable.fromWeb(body as ReadableStream), response);
}

function tellProblem(thrown: unknown, request: IncomingMessage, response: ServerResponse): void {
  const error: NodeJS.ErrnoException =
    thrown instanceof Error ? thrown : new Error(words.noError, { cause: thrown });
  const hasLeft = response.destroyed;
  const isRefusal = error instanceof Refusal;
  const isOnlyLeaving = hasLeft && error.code === "ERR_STREAM_PREMATURE_CLOSE";
  if (!(isRefusal || isOnlyLeaving)) {
    process.emitWarning(inspect(error));
  }
  if (hasLeft || response.headersSent) {
    response.destroy();
    return;
  }
  for (const name of response.getHeaderNames()) {
    response.removeHeader(name);
  }
  response.setHeaders(runningNothing);
  const isStillSending = !request.complete;
  if (isStillSending) {
    response.setHeader("connection", "close");
  }
  response.setHeader("content-type", "text/plain; charset=utf-8");
  response.statusCode = isRefusal ? error.status : http.HTTP_STATUS_INTERNAL_SERVER_ERROR;
  response.end(isRefusal ? error.message : words.failed);
}
