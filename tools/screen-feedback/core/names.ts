import type { NumberedComment } from "./contracts.ts";

/** How a comment is called. */
export interface Name {
  /** By the agent. It is the only one with it on all pages. */
  readonly key: string;
  /** By the person, who sees it on its page. Each page begins with 1. */
  readonly number: number;
  readonly page: string;
}

/** By the ids of the comments, in the order in which they began. */
export function namesOf(comments: readonly NumberedComment[]): ReadonlyMap<string, Name> {
  const onPage = new Map<string, number>();
  return new Map(
    comments.map(({ comment, page }, before) => {
      const number = (onPage.get(page) ?? 0) + 1;
      onPage.set(page, number);
      return [comment, { key: `c${before + 1}`, number, page }];
    }),
  );
}
