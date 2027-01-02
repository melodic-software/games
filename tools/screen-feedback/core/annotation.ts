import type {
  AgentReply,
  Batch,
  Comment,
  Context,
  ContextOfRequests,
  FeedbackRequest,
  Reply,
  Request,
  Response,
  Target,
} from "./generated/feedback-log.ts";

export type Some<One> = [One, ...One[]];

export type Item = Comment | Reply | Response;
export const isResponse = (item: Item | AgentReply): item is Response => "sf:response" in item;
export const hasBody = (item: Item): item is Comment | Reply => !isResponse(item);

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

const contextOfRequests: ContextOfRequests = [
  "http://www.w3.org/ns/anno.jsonld",
  {
    sf: "https://melodicsoftware.com/ns/screen-feedback#",
    "sf:request": {
      "@id": "https://melodicsoftware.com/ns/screen-feedback#request",
      "@type": "@json",
    },
    "sf:response": {
      "@id": "https://melodicsoftware.com/ns/screen-feedback#response",
      "@type": "@json",
    },
  },
];

export function newIdAlsoOnPlainHttp(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `urn:uuid:${hex.replace(/^(.{8})(.{4}).(.{3}).(.{3})/, "$1-$2-4$3-8$4-")}`;
}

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

export const newRequest = (
  page: string,
  request: FeedbackRequest,
  created: string,
  agent?: string,
): Request => ({
  "@context": contextOfRequests,
  id: newIdAlsoOnPlainHttp(),
  type: "Annotation",
  motivation: "questioning",
  creator: { type: "Software", ...(agent !== undefined && { name: agent }) },
  created,
  target: [{ type: "SpecificResource", source: page }],
  "sf:request": request,
});

export const newResponse = (request: string, response: Response["sf:response"]): Response => ({
  "@context": contextOfRequests,
  id: newIdAlsoOnPlainHttp(),
  type: "Annotation",
  motivation: "replying",
  creator: { type: "Person" },
  created: timeNow(),
  target: [request],
  "sf:response": response,
});

export function asNew<Item extends Comment | Reply>(item: Item): Item {
  const { modified: _modified, "sf:status": _status, ...others } = item;
  return { ...others, id: newIdAlsoOnPlainHttp(), created: timeNow() } as Item;
}

export const newBatch = (items: Some<Item>, created: string): Batch => ({
  "@context": context,
  id: newIdAlsoOnPlainHttp(),
  type: "AnnotationCollection",
  created,
  total: items.length,
  "sf:version": 1,
  first: { type: "AnnotationPage", id: newIdAlsoOnPlainHttp(), startIndex: 0, items },
});

type AgentSays =
  | { readonly status: "in-progress" | "done"; readonly text?: string }
  | { readonly status: "question" | "declined"; readonly text: string };
export type NewAgentReply = { readonly comment: string } & AgentSays;
/**
 * A reply that a delivery brings. "id" is a UUID of its own, so that a reply that comes again is
 * known. "inReplyTo" is the "id" with which the comment was sent.
 */
export type DeliveredReply = { readonly id: string; readonly inReplyTo: string } & AgentSays;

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
