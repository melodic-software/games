import { once } from "node:events";
import { createReadStream, type ReadStream, type Stats } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { constants as http } from "node:http2";
import { extname } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { Refusal } from "./http-error.ts";
import words from "./local-web-server.en.json" with { type: "json" };

const text = "text/plain; charset=utf-8";
const mostBytesAtOnce = 1_000_000;
const askAgain = "private, no-cache";
const typeOf: Readonly<Record<string, string>> = {
  ".avif": "image/avif",
  ".css": "text/css; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".flac": "audio/flac",
  ".gif": "image/gif",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/vnd.microsoft.icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".m4a": "audio/mp4",
  ".map": "application/json",
  ".md": text,
  ".mjs": "text/javascript; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".ogg": "audio/ogg",
  ".opus": "audio/ogg",
  ".otf": "font/otf",
  ".png": "image/png",
  ".sh": text,
  ".svg": "image/svg+xml",
  ".toml": text,
  ".ts": "text/javascript; charset=utf-8",
  ".ttf": "font/ttf",
  ".txt": text,
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".webm": "video/webm",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".yaml": text,
  ".yml": text,
};

export const typeOfFile = (path: string): string =>
  typeOf[extname(path).toLowerCase()] ?? "application/octet-stream";

export class LocalFile {
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly isAnonymous: boolean;

  constructor(path: string, headers: Readonly<Record<string, string>>, isAnonymous = false) {
    this.path = path;
    this.headers = headers;
    this.isAnonymous = isAnonymous;
  }
}

/**
 * Any file of this computer, to look at or listen to. A page or a program is shown as text and never
 * runs, or it could act as our own page. A hidden file and a link are shown like any other, so take
 * the path from a list of your own, films.get(rest), and never from the address. Without a path,
 * nothing is there. An anonymous file is for people who must not know which file it is: no header
 * says its date or its size, and no fault in the terminal says its name. Only a film or a sound tells
 * its size, because a browser cannot jump in it otherwise. Whoever asks for all that follows a place
 * gets a piece of it, and asks again for the next. Otherwise a few long films hold every line of a
 * browser, and nothing else gets through.
 */
export function fileAt(
  path: string | undefined,
  { isAnonymous = false }: { readonly isAnonymous?: boolean } = {},
): LocalFile | undefined {
  if (path === undefined) {
    return undefined;
  }
  const type = typeOfFile(path);
  const headers = { "content-type": /^text|json$/.test(type) ? text : type };
  return new LocalFile(path, headers, isAnonymous);
}

const isPlayed = ({ headers }: LocalFile): boolean =>
  /^(audio|video)\//.test(headers["content-type"] ?? "");

function withoutName(error: NodeJS.ErrnoException): Error {
  const { code = "" } = error;
  const told = new Error(words.unnamedFile.replace("{code}", code));
  return error instanceof Refusal ? error : Object.assign(told, { code });
}

/** A whole page that runs, just as it lies on the disk now, for an address in "onlyInFrames". Anywhere else nothing in it runs. An anonymous one is as silent about its file as fileAt(). */
export const pageAt = (
  path: string,
  { isAnonymous = false }: { readonly isAnonymous?: boolean } = {},
): LocalFile =>
  new LocalFile(
    path,
    { "content-type": typeOfFile(path), "cache-control": "no-store" },
    isAnonymous,
  );

export async function sendFile(
  file: LocalFile,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  try {
    await sendWhatIsAsked(file, request, response);
  } catch (error) {
    throw file.isAnonymous ? withoutName(error as Error) : error;
  }
}

async function sendWhatIsAsked(
  file: LocalFile,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const { path, headers, isAnonymous } = file;
  const found = await stat(path).catch(() => undefined);
  if (!found?.isFile()) {
    throw new Refusal(words.nothingHere, http.HTTP_STATUS_NOT_FOUND);
  }
  if (isAnonymous && !isPlayed(file)) {
    const content = request.method === "HEAD" ? undefined : createReadStream(path);
    response.setHeaders(new Map(Object.entries({ "cache-control": askAgain, ...headers })));
    await sendContent(content, response);
    return;
  }
  await sendPart(file, found, request, response);
}

async function sendPart(
  { path, headers, isAnonymous }: LocalFile,
  { size, mtimeMs }: Stats,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const isHead = request.method === "HEAD";
  const mark = isAnonymous ? undefined : `"${size}-${mtimeMs}"`;
  const known = {
    "accept-ranges": "bytes",
    "cache-control": askAgain,
    ...(mark && { etag: mark }),
  };
  response.setHeaders(new Map(Object.entries({ ...known, ...headers })));
  if (mark && request.headers["if-none-match"] === mark) {
    response.writeHead(http.HTTP_STATUS_NOT_MODIFIED).end();
    return;
  }
  const hasChanged = (request.headers["if-range"] ?? mark) !== mark;
  const part = isHead || hasChanged ? undefined : partOf(request.headers.range, size);
  const { start, end } = part ?? { start: 0, end: size - 1 };
  if (part && start > end) {
    response
      .writeHead(http.HTTP_STATUS_RANGE_NOT_SATISFIABLE, { "content-range": `bytes */${size}` })
      .end();
    return;
  }
  response.setHeader("content-length", end - start + 1);
  if (part) {
    response.statusCode = http.HTTP_STATUS_PARTIAL_CONTENT;
    response.setHeader("content-range", `bytes ${start}-${end}/${size}`);
  }
  const isEmpty = isHead || size === 0;
  await sendContent(isEmpty ? undefined : createReadStream(path, { start, end }), response);
}

async function sendContent(
  content: ReadStream | undefined,
  response: ServerResponse,
): Promise<void> {
  if (!content) {
    response.end();
    return;
  }
  await once(content, "open");
  await pour(content, response);
}

/** Node leaves the source open if whoever asked has left already. */
export async function pour(source: Readable, response: ServerResponse): Promise<void> {
  if (response.destroyed) {
    source.destroy();
    return;
  }
  await pipeline(source, response);
}

function partOf(range = "", size: number): { start: number; end: number } | undefined {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? [];
  if (!first && !last) {
    return undefined;
  }
  return first
    ? {
        start: Number(first),
        end: Math.min(last ? Number(last) : Number(first) + mostBytesAtOnce - 1, size - 1),
      }
    : { start: Math.max(0, size - Number(last)), end: size - 1 };
}
