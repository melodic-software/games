import type { Given } from "./kind.ts";

export const hasOwnWords = ({ text = "", comments = [] }: Given): boolean =>
  [text, ...comments.map((comment) => comment.text)].some((written) => written.trim() !== "");
