import choose from "../../schemas/examples/feedback-request.choose.example.json" with {
  type: "json",
};
import {
  type Item,
  newAgentReply,
  newBatch,
  newComment,
  newRequest,
  newResponse,
  type Some,
} from "../annotation.ts";
import { type NewCallout, newCallout } from "../callout.ts";
import type { Mark } from "../compose.ts";
import type { Details } from "../details.ts";
import type {
  Comment,
  FeedbackRequest,
  LogEvent,
  Reply,
  Response,
  Snapshot,
  Target,
} from "../generated/feedback-log.ts";
import type { AnswerToRequest } from "../response.ts";
import type { Selectors } from "../selectors.ts";
import type { NumberedComment } from "../stored.ts";

export const page = "https://example.org/parcels";
export const id = (number: number): string =>
  `urn:uuid:00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
export const at = (minute: number): string =>
  `2026-12-30T12:${String(minute).padStart(2, "0")}:00.000Z`;

export const numbered = (...numbers: readonly number[]): NumberedComment[] =>
  numbers.map((number) => ({ comment: id(number), page }));

const wholePage: Target = { type: "SpecificResource", id: id(1000), source: page };
export const target = (number: number): Mark["target"] => ({
  type: "SpecificResource",
  source: page,
  id: id(number),
  selector: [{ type: "CssSelector", value: `#target-${number}` }],
});

export const snapshot = (number: number, details: Details = {}): Snapshot => ({
  type: "TimeState",
  id: id(number),
  sourceDate: at(0),
  "sf:snapshot": { url: page, viewport: { width: 1280, height: 800, pixelRatio: 1 }, ...details },
});

export const comment = (number: number, words: string, more: Partial<Comment> = {}): Comment => ({
  ...newComment(wholePage),
  id: id(number),
  created: at(0),
  body: [{ type: "TextualBody", purpose: "commenting", value: words }],
  ...more,
});
export const reply = (number: number, about: number, more: Partial<Reply> = {}): Reply => ({
  ...newComment(wholePage),
  id: id(number),
  created: at(0),
  motivation: "replying",
  target: [id(about)],
  body: [{ type: "TextualBody", purpose: "replying", value: "Which one?" }],
  ...more,
});
export const cards = choose as unknown as FeedbackRequest;
export const requested = (
  minute: number,
  own = cards.id,
  where = page,
  agent?: string,
): LogEvent => ({
  type: "requested",
  request: { ...newRequest(where, { ...cards, id: own }, at(minute), agent), id: id(minute) },
});
export const requestWithdrawn = (minute: number, request: number): LogEvent => ({
  type: "request-withdrawn",
  request: id(request),
  at: at(minute),
});
export const response = (
  number: number,
  about: number,
  answers: readonly AnswerToRequest[],
  more: Partial<Response> & { readonly isFinished?: boolean } = {},
): Response => {
  const { isFinished = false, ...others } = more;
  const start = newResponse(id(about), { isFinished, answers: [...answers] });
  return { ...start, id: id(number), created: at(0), ...others };
};
export const withdrawn = { modified: at(9), "sf:status": "withdrawn" } as const;

export const sent = (minute: number, ...items: Some<Item>): LogEvent => ({
  type: "sent",
  batch: { ...newBatch(items, at(minute)), id: id(minute) },
});
export const savePath: Selectors = [{ type: "CssSelector", value: "#save" }];
export const claim = (words: string, more: Partial<NewCallout> = {}): NewCallout => ({
  selectors: savePath,
  text: words,
  finding: {
    text: "Make it larger.",
    evidence: [{ label: "Measurement", text: "24 px", links: [] }],
  },
  ...more,
});
export const calloutsReplaced = (
  minute: number,
  where: string,
  ...words: readonly string[]
): LogEvent => ({
  type: "callouts-replaced",
  page: where,
  at: at(minute),
  callouts: words.map((one) => newCallout(claim(one), where, at(minute))),
});
export const acknowledged = (minute: number, agent?: string): LogEvent => ({
  type: "acknowledged",
  batch: id(minute),
  at: at(minute),
  ...(agent !== undefined && { agent }),
});
export const replied = (
  minute: number,
  about: { readonly comment: number; readonly batch: number },
  status: "in-progress" | "done" | "question" | "declined",
  words = "Moved.",
): LogEvent => ({
  type: "replied",
  batch: id(about.batch),
  reply: {
    ...newAgentReply({ comment: id(about.comment), status, text: words }, at(minute)),
    id: id(minute),
  },
});
