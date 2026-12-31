import type { NumberedComment } from "./contracts.ts";

export interface Name {
  readonly key: string;
  readonly number: number;
  readonly page: string;
}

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
