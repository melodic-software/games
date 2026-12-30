import type { NewAnswer, Some } from "../core/annotation.ts";
import type { SetIn } from "../core/open-settings.ts";

/** One line of what an agent answers. The number is the one that the person sees. */
export type Said = { readonly number: number } & WithoutComment<NewAnswer>;
type WithoutComment<One> = One extends unknown ? Omit<One, "comment"> : never;

export type Request =
  | { readonly word: "open"; readonly address: string; readonly join?: string }
  | { readonly word: "listen"; readonly seconds?: number }
  | { readonly word: "ack"; readonly batch: string }
  | { readonly word: "answer"; readonly answers: Some<Said> }
  | { readonly word: "comments"; readonly number?: number }
  | { readonly word: "settings"; readonly name?: string }
  | {
      readonly word: "set";
      readonly name: string;
      readonly value?: unknown;
      readonly in: SetIn;
    }
  | { readonly word: "close" };

export const exitCodes = {
  done: 0,
  refused: 1,
  wrongRequest: 2,
  missingHere: 3,
} as const;

export interface Response {
  readonly exitCode: number;
  readonly answer: Readonly<Record<string, unknown>>;
  /** The words of the command that is useful now. */
  readonly next?: readonly string[];
}
export const refusal = (
  refused: string,
  next?: readonly string[],
  exitCode: number = exitCodes.refused,
): Response => ({ exitCode, answer: { refused }, ...(next && { next }) });
