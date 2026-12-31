import approve from "../../schemas/examples/feedback-request.approve.example.json" with {
  type: "json",
};
import choose from "../../schemas/examples/feedback-request.choose.example.json" with {
  type: "json",
};
import guide from "../../schemas/examples/feedback-request.guide.example.json" with {
  type: "json",
};
import type { FeedbackRequest } from "../generated/feedback-request.ts";

export const examples = { approve, choose, guide };
export type Changes = Readonly<Record<string, unknown>>;
type Fields = Record<string, unknown>;

export function changedRequest(name: keyof typeof examples, changes: Changes): FeedbackRequest {
  const request = structuredClone(examples[name]) as unknown as Fields;
  for (const [place, value] of Object.entries(changes)) {
    const names = place.split(/[.[\]]+/).filter(Boolean);
    const last = names.pop() ?? "";
    const above = names.reduce((thing, field) => thing[field] as Fields, request);
    above[last] = structuredClone(value);
  }
  return JSON.parse(JSON.stringify(request)) as FeedbackRequest;
}

const options = ["fast", "calm", "loud"].map((id) => ({ id, label: id }));
export const questions = {
  "single-select": { id: "a", question: "Which?", kind: "single-select", options },
  "multi-select": { id: "a", question: "Which ones?", kind: "multi-select", options },
  number: { id: "a", question: "How much?", kind: "number", min: 0, max: 1, step: 0.1 },
  text: { id: "a", question: "Why?", kind: "text" },
  mark: { id: "a", question: "Where?", kind: "mark" },
} as const;
export const suggesting = (answer: unknown) => ({ answer, why: "It is seen best." });
