import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname } from "node:path";
import { pipeline } from "node:stream/promises";

import { Refusal } from "./refusal.ts";
import words from "./words/en.json" with { type: "json" };

const text = "text/plain; charset=utf-8";
const typeOf: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".flac": "audio/flac",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".md": text,
  ".mjs": "text/javascript; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".ogg": "audio/ogg",
  ".png": "image/png",
  ".sh": text,
  ".svg": "image/svg+xml",
  ".toml": text,
  ".ts": "text/javascript; charset=utf-8",
  ".txt": text,
  ".wav": "audio/wav",
  ".webm": "video/webm",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".yaml": text,
  ".yml": text,
};

export const typeOfFile = (path: string): string | undefined => typeOf[extname(path).toLowerCase()];

export class LocalFile {
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;

  constructor(path: string, headers: Readonly<Record<string, string>>) {
    this.path = path;
    this.headers = headers;
  }
}

/**
 * Any file of this computer, to look at or listen to. A page or a program is shown as text and never
 * runs, or it could act as our own page. Whoever calls this decides which file it is: never the address.
 */
export function fileAt(path: string): LocalFile {
  const type = typeOfFile(path) ?? "application/octet-stream";
  return new LocalFile(path, { "content-type": /^text|json$/.test(type) ? text : type });
}

export async function sendFile(
  { path, headers }: LocalFile,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const found = await stat(path).catch(() => undefined);
  if (!found?.isFile()) {
    throw new Refusal(words.nothingHere, 404);
  }
  const { size, mtimeMs } = found;
  const mark = `"${size}-${mtimeMs}"`;
  const known = { "accept-ranges": "bytes", "cache-control": "private, no-cache", etag: mark };
  response.setHeaders(new Map(Object.entries({ ...headers, ...known })));
  if (request.headers["if-none-match"] === mark) {
    response.writeHead(304).end();
    return;
  }
  const hasChanged = (request.headers["if-range"] ?? mark) !== mark;
  const part = hasChanged ? undefined : partOf(request.headers.range, size);
  if (part && part.start > part.end) {
    response.writeHead(416, { "content-range": `bytes */${size}` }).end();
    return;
  }
  response.setHeader("content-length", part ? part.end - part.start + 1 : size);
  if (part) {
    response.writeHead(206, { "content-range": `bytes ${part.start}-${part.end}/${size}` });
  }
  await pipeline(createReadStream(path, part), response);
}

function partOf(range = "", size: number): { start: number; end: number } | undefined {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? [];
  if (!first && !last) {
    return undefined;
  }
  return first
    ? { start: Number(first), end: Math.min(last ? Number(last) : size, size - 1) }
    : { start: Math.max(0, size - Number(last)), end: size - 1 };
}
