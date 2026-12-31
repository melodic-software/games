import type {
  AgentReply,
  Batch,
  Comment,
  Context,
  Reply,
  Target,
} from "./generated/feedback-log.ts";

export type Some<One> = [One, ...One[]];

export const namespace = "https://melodicsoftware.com/ns/screen-feedback#";
export const context: Context = [
  "http://www.w3.org/ns/anno.jsonld",
  {
    sf: namespace,
    "sf:snapshot": { "@id": `${namespace}snapshot`, "@type": "@json" },
    "sf:unmarked": { "@id": `${namespace}unmarked`, "@type": "@id" },
    "sf:marked": { "@id": `${namespace}marked`, "@type": "@id" },
    "sf:target": { "@id": `${namespace}target`, "@type": "@id" },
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

export type NewAgentReply = { readonly comment: string } & (
  | { readonly status: "in-progress" | "done"; readonly text?: string }
  | { readonly status: "question" | "declined"; readonly text: string }
);

export function newAgentReply(given: NewAgentReply, created: string): AgentReply {
  const saying = (value: string) => ({ type: "TextualBody", purpose: "replying", value }) as const;
  const start: Omit<AgentReply, "sf:status" | "body"> = {
    "@context": context,
    id: newIdAlsoOnPlainHttp(),
    type: "Annotation",
    motivation: "replying",
    creator: { type: "Software" },
    created,
    target: [given.comment],
  };
  return given.status === "question" || given.status === "declined"
    ? { ...start, "sf:status": given.status, body: [saying(given.text)] }
    : { ...start, "sf:status": given.status, body: given.text ? [saying(given.text)] : [] };
}
