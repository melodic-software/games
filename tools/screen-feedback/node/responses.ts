import { stripVTControlCharacters } from "node:util";

import { withoutSecrets } from "../core/url.ts";

export class WrongRequest extends Error {}

export const exitCodes = { done: 0, refused: 1, wrongRequest: 2, missingHere: 3 } as const;

export interface Response {
  readonly exitCode: number;
  readonly answer: Readonly<Record<string, unknown>>;
  readonly next?: readonly string[];
}
export const refusal = (
  refused: string,
  next?: readonly string[],
  exitCode: number = exitCodes.refused,
): Response => ({ exitCode, answer: { refused }, ...(next && { next }) });
export const done = (answer: Response["answer"], ...next: readonly string[]): Response => ({
  exitCode: exitCodes.done,
  answer,
  ...(next.length > 0 && { next }),
});

export type Failed = Error & { readonly exitCode?: number };
export function reasonOf({ message }: Failed, url: string): string {
  const [reason = ""] = stripVTControlCharacters(message).split("\n");
  return reason.replaceAll(url, withoutSecrets(url));
}
