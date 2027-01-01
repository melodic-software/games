import type { IncomingMessage } from "node:http";
import { basename } from "node:path";

import { LocalFile } from "./file-at.ts";

const inside = "framed";
const frameRules = "allow-scripts";
const rulesInside = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  ...["img-src", "font-src", "media-src"].map((name) => `${name} data: blob:`),
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
  `sandbox ${frameRules}`,
].join("; ");

/** A page that somebody else wrote. Its scripts run, and a frame of ours keeps them in. */
export class ShutInPage {
  readonly #file: LocalFile;

  constructor(path: string) {
    this.#file = new LocalFile(path, {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": rulesInside,
      vary: "sec-fetch-dest",
      "x-frame-options": "SAMEORIGIN",
    });
  }

  /** No policy keeps a page from moving its own window elsewhere, so a window of its own gets a frame around it. */
  answerTo({ headers, url = "" }: Pick<IncomingMessage, "headers" | "url">): LocalFile | Response {
    if (headers["sec-fetch-dest"] !== "document") {
      return this.#file;
    }
    const { origin, pathname } = new URL(url, `http://${headers.host}`);
    const address = pathname.replaceAll(/[;,]/g, encodeURIComponent);
    const frame = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${asText(basename(this.#file.path))}</title>
    <link rel="icon" href="data:,">
    <style>html, body, iframe { display: block; width: 100%; height: 100%; margin: 0; border: 0; }</style>
  </head>
  <body><iframe sandbox="${frameRules}" src="${asText(address)}?${inside}"></iframe></body>
</html>
`;
    return new Response(frame, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; frame-src ${origin}${address}`,
        vary: "sec-fetch-dest",
      },
    });
  }
}

/**
 * A whole page in one file, which runs its own scripts and reaches neither our pages nor the network.
 * WebRTC is the way out that stays: no policy of a page can shut it. Show the page in a frame with
 * sandbox="allow-scripts", and let "frame-src" of pagesFrom() name its address and nothing wider, or
 * the page can move its frame elsewhere. Like fileAt(), this takes the path from a list of your own.
 */
export const shutInPage = (path: string | undefined): ShutInPage | undefined =>
  path === undefined ? undefined : new ShutInPage(path);

const signs: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};
const asText = (words: string): string => words.replaceAll(/[&<>"]/g, (sign) => signs[sign] ?? "");
