import type { Answer, Batch, Comment, Context, Reply, Target } from "./generated/feedback-log.ts";

export type Some<One> = [One, ...One[]];

export const context: Context = [
  "http://www.w3.org/ns/anno.jsonld",
  {
    sf: "urn:screen-feedback:",
    "sf:snapshot": { "@id": "urn:screen-feedback:snapshot", "@type": "@json" },
    "sf:position": { "@id": "urn:screen-feedback:position", "@type": "@json" },
    "sf:unmarked": { "@id": "urn:screen-feedback:unmarked", "@type": "@id" },
    "sf:marked": { "@id": "urn:screen-feedback:marked", "@type": "@id" },
    "sf:at": { "@id": "urn:screen-feedback:at", "@type": "@id" },
  },
];

export function newIdAlsoOnPlainHttp(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `urn:uuid:${hex.replace(/^(.{8})(.{4}).(.{3}).(.{3})/, "$1-$2-4$3-8$4-")}`;
}

export const isId = (name: string): boolean => name.startsWith("urn:uuid:");

export const timeNow = (): string => new Date().toISOString();

export const newComment = (target: Target): Comment => ({
  "@context": context,
  id: newIdAlsoOnPlainHttp(),
  type: "Annotation",
  motivation: "commenting",
  creator: { type: "Person" },
  created: timeNow(),
  target: [target],
  body: [],
});

export const newReply = (comment: string): Reply => ({
  "@context": context,
  id: newIdAlsoOnPlainHttp(),
  type: "Annotation",
  motivation: "replying",
  creator: { type: "Person" },
  created: timeNow(),
  target: [comment],
  body: [{ type: "TextualBody", purpose: "replying", value: "" }],
});

export function asNew<Item extends Comment | Reply>(item: Item): Item {
  const { modified: _modified, "sf:status": _status, ...others } = item;
  return { ...others, id: newIdAlsoOnPlainHttp(), created: timeNow() } as Item;
}

export const newBatch = (items: Some<Comment | Reply>, created: string): Batch => ({
  "@context": context,
  id: newIdAlsoOnPlainHttp(),
  type: "AnnotationCollection",
  created,
  total: items.length,
  "sf:version": 1,
  first: { type: "AnnotationPage", id: newIdAlsoOnPlainHttp(), startIndex: 0, items },
});

export type NewAnswer = { readonly comment: string } & (
  | { readonly status: "in-progress" | "done"; readonly words?: string }
  | { readonly status: "question" | "declined"; readonly words: string }
);

export function newAnswer(given: NewAnswer, created: string): Answer {
  const saying = (value: string) => ({ type: "TextualBody", purpose: "replying", value }) as const;
  const start: Omit<Answer, "sf:status" | "body"> = {
    "@context": context,
    id: newIdAlsoOnPlainHttp(),
    type: "Annotation",
    motivation: "replying",
    creator: { type: "Software" },
    created,
    target: [given.comment],
  };
  return given.status === "question" || given.status === "declined"
    ? { ...start, "sf:status": given.status, body: [saying(given.words)] }
    : {
        ...start,
        "sf:status": given.status,
        body: given.words ? [saying(given.words)] : [],
      };
}
