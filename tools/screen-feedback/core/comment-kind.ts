import type { Comment } from "./generated/feedback-log.ts";

type Kind = Extract<Comment["body"][number], { purpose: "classifying" | "assessing" }>;

const isKind = (part: Comment["body"][number]): part is Kind =>
  part.type === "TextualBody" && part.purpose === "classifying";

export const kindOf = ({ body }: Comment): string | undefined => body.find(isKind)?.value;

export const withKind = (comment: Comment, value: string): Comment => ({
  ...comment,
  body: [
    ...comment.body.filter((part) => !isKind(part)),
    { type: "TextualBody", purpose: "classifying", value },
  ],
});
