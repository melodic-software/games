import type { Given } from "./kind.ts";

export const hasOwnWords = ({ words = "", comments = [] }: Given): boolean =>
  [words, ...comments.map((comment) => comment.words)].some((text) => text.trim() !== "");
