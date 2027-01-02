import { stripVTControlCharacters } from "node:util";

import type { Seen } from "../core/contracts.ts";
import { withoutSecretsIn } from "../core/url.ts";
import { hints } from "./for-agent/hints.ts";

export const exitCodes = { done: 0, refused: 1, wrongRequest: 2, missingHere: 3 } as const;

export interface Response {
  readonly exitCode: number;
  readonly answer: Readonly<Record<string, unknown>>;
  readonly next?: readonly string[];
}
export type ResponseLine = Response | { readonly seen: Seen };
export const refusal = (
  refused: string,
  next?: readonly string[],
  exitCode: number = exitCodes.refused,
): Response => ({ exitCode, answer: { refused }, ...(next && { next }) });
const isFromOutside = (told: unknown): boolean => typeof told === "object" && told !== null;
export function done(answer: Response["answer"], ...next: readonly string[]): Response {
  const { note, ...told } = answer;
  const notes = [note, Object.values(told).flat().some(isFromOutside) && hints.texts].filter(
    Boolean,
  );
  return {
    exitCode: exitCodes.done,
    answer: { ...told, ...(notes.length > 0 && { note: notes.join(" ") }) },
    ...(next.length > 0 && { next }),
  };
}

export type Failed = Error & { readonly exitCode?: number };
export function reasonOf({ message }: Error): string {
  const [reason = ""] = stripVTControlCharacters(message).split("\n");
  return withoutSecretsIn(reason);
}
