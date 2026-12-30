import type { NewAnswer, Some } from "../core/annotation.ts";
import type { Layer } from "../core/settings.ts";

/** One line of what an agent answers. The comment is called by its key. */
export type Said = NewAnswer;

export type Request =
  | { readonly word: "open"; readonly address: string; readonly join?: string }
  | { readonly word: "listen"; readonly seconds?: number }
  | { readonly word: "ack"; readonly batch: string }
  | { readonly word: "working"; readonly words: string }
  | { readonly word: "answer"; readonly answers: Some<Said> }
  | { readonly word: "comments"; readonly comment?: string }
  | { readonly word: "settings"; readonly name?: string }
  | {
      readonly word: "set";
      readonly name: string;
      readonly value?: unknown;
      readonly in: Layer;
    }
  | { readonly word: "changed" }
  | { readonly word: "export"; readonly to: string }
  | { readonly word: "import"; readonly from: string }
  | { readonly word: "clear" }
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
