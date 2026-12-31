import { newAnswer, newBatch, newComment, type Some } from "../annotation.ts";
import { type NewCallout, newCallout } from "../callout.ts";
import type { Mark } from "../compose.ts";
import type { NumberedComment } from "../contracts.ts";
import type { Comment, Fact, Reply, Target } from "../generated/feedback-log.ts";
import type { Selectors } from "../selectors.ts";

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
export const withdrawn = { modified: at(9), "sf:status": "withdrawn" } as const;

/** The number of a batch or an answer is also its minute. */
export const sent = (number: number, ...items: Some<Comment | Reply>): Fact => ({
  type: "sent",
  batch: { ...newBatch(items, at(number)), id: id(number) },
});
export const savePath: Selectors = [{ type: "CssSelector", value: "#save" }];
/** A recommendation with a measurement. */
export const claim = (words: string, more: Partial<NewCallout> = {}): NewCallout => ({
  selectors: savePath,
  words,
  recommendation: {
    verdict: "Make it larger.",
    evidence: [{ label: "Measurement", words: "24 px", links: [] }],
  },
  ...more,
});
export const explained = (minute: number, where: string, ...words: readonly string[]): Fact => ({
  type: "explained",
  page: where,
  at: at(minute),
  callouts: words.map((one) => newCallout(claim(one), where, at(minute))),
});
export const acknowledged = (batch: number): Fact => ({
  type: "acknowledged",
  batch: id(batch),
  at: at(batch),
});
export const answered = (
  number: number,
  about: { readonly comment: number; readonly batch: number },
  status: "working" | "done" | "question" | "declined",
  words = "Moved.",
): Fact => ({
  type: "answered",
  batch: id(about.batch),
  answer: {
    ...newAnswer({ comment: id(about.comment), status, words }, at(number)),
    id: id(number),
  },
});
