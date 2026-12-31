import type { NewAnswer, Some } from "../core/annotation.ts";
import type { FeedbackRequest } from "../core/generated/feedback-request.ts";
import type { Layer } from "../core/settings.ts";
import type { WrittenCallout } from "./read-callouts.ts";

export type Said = NewAnswer;

export type Request =
  | { readonly word: "open"; readonly address: string; readonly join?: string }
  | { readonly word: "listen"; readonly seconds?: number }
  | { readonly word: "ack"; readonly batch: string }
  | { readonly word: "working"; readonly words: string }
  | { readonly word: "answer"; readonly answers: Some<Said> }
  | {
      readonly word: "explain";
      readonly callouts: readonly WrittenCallout[];
      readonly page?: string;
    }
  | { readonly word: "ask"; readonly request: FeedbackRequest; readonly page?: string }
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
  readonly next?: readonly string[];
}
export const refusal = (
  refused: string,
  next?: readonly string[],
  exitCode: number = exitCodes.refused,
): Response => ({ exitCode, answer: { refused }, ...(next && { next }) });
