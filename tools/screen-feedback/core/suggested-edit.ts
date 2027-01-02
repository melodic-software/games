import type { Comment, Reply, Target } from "./generated/feedback-log.ts";
import { ownKindOf } from "./own-targets.ts";
import { readSelectors } from "./selectors.ts";

type SuggestedEdit = Extract<Comment["body"][number], { format: "text/plain" }>;
export interface NewWords {
  readonly target: string;
  readonly from: string;
  readonly to: string;
}

export const isSuggestedEdit = (one: Comment["body"][number]): one is SuggestedEdit =>
  one.type === "TextualBody" && "format" in one && one.format === "text/plain";

export function wordsToReplace(
  target: Pick<Target, "source" | "scope" | "selector">,
): string | undefined {
  const { quote, shape } = readSelectors(target.selector);
  const isWhole = quote && !shape && quote["sf:part"] === undefined;
  return isWhole && !ownKindOf(target) ? quote.exact : undefined;
}
const wordsAt = ({ target }: Comment, wanted: string): string | undefined => {
  const at = target.find(({ id }) => id === wanted);
  return at && wordsToReplace(at);
};

export function suggestedEditsOf(item: Comment | Reply): NewWords[] {
  return item.motivation === "replying"
    ? []
    : item.body.filter(isSuggestedEdit).flatMap(({ value: to, "sf:target": target }) => {
        const from = wordsAt(item, target);
        return from === undefined ? [] : [{ target, from, to }];
      });
}

export function withSuggestedEdit(
  comment: Comment,
  { target, to }: { readonly target: string; readonly to: string | undefined },
): Comment {
  const others = comment.body.filter(
    (one) => !(isSuggestedEdit(one) && one["sf:target"] === target),
  );
  const from = wordsAt(comment, target);
  const isChange = to !== undefined && from !== undefined && to !== from;
  return {
    ...comment,
    body: isChange
      ? [
          ...others,
          {
            type: "TextualBody",
            purpose: "editing",
            format: "text/plain",
            value: to,
            "sf:target": target,
          },
        ]
      : others,
  };
}
