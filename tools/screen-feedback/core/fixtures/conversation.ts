import { newAnswer, newBatch, newComment, type Some } from "../annotation.ts";
import type { Mark } from "../compose.ts";
import type { Comment, Fact, Reply, Spot } from "../generated/feedback-log.ts";

export const page = "https://example.org/parcels";
export const id = (number: number): string =>
  `urn:uuid:00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
export const at = (minute: number): string =>
  `2026-12-30T12:${String(minute).padStart(2, "0")}:00.000Z`;

const wholePage: Spot = { type: "SpecificResource", id: id(1000), source: page };
export const spot = (number: number): Mark["spot"] => ({
  type: "SpecificResource",
  source: page,
  id: id(number),
  selector: [{ type: "CssSelector", value: `#spot-${number}` }],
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
export const takenBack = { modified: at(9), "sf:status": "withdrawn" } as const;

export const sent = (number: number, ...items: Some<Comment | Reply>): Fact => ({
  type: "sent",
  batch: { ...newBatch(items), id: id(number) },
});
export const acknowledged = (number: number): Fact => ({
  type: "acknowledged",
  batch: id(number),
  at: at(1),
});
export const answered = (
  number: number,
  about: number,
  status: "working" | "done" | "question",
  words = "Moved.",
): Fact => ({
  type: "answered",
  answer: { ...newAnswer({ comment: id(about), status, words }), id: id(number) },
});
