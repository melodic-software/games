import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { text } from "node:stream/consumers";
import { pathToFileURL } from "node:url";

import { WrongRequest } from "../core/mistake.ts";
import { callerFolder } from "./caller-folder.ts";
import { isIdOfRequest } from "./request-id.ts";

export const exampleUrl = "http://localhost:5173";

export function urlOf(given: string): string {
  const file = resolve(callerFolder, given);
  if (existsSync(file)) {
    return pathToFileURL(file).href;
  }
  const url = URL.canParse(given) ? new URL(given) : undefined;
  if (url && ["http:", "https:", "file:"].includes(url.protocol)) {
    return url.href;
  }
  throw new WrongRequest(`"${given}" is not a file, and not a URL such as ${exampleUrl}.`);
}

export const isKey = (given: unknown): given is string =>
  typeof given === "string" && /^c[1-9]\d*$/.test(given);
export function keyOf(given: unknown): string {
  if (isKey(given) || isIdOfRequest(given)) {
    return given;
  }
  throw new WrongRequest(
    `A comment is called by its id, such as c1, not "${String(given)}". It is "comment" in the output of listen and comments. A request is called by its id.`,
  );
}

export function required(value: string | undefined, message: string): string {
  if (!value) {
    throw new WrongRequest(message);
  }
  return value;
}

export const readFrom = async (from: string): Promise<string> =>
  from === "-" ? text(process.stdin) : readFileSync(resolve(callerFolder, from), "utf8");
