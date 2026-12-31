import type { Comment, Reply, Target } from "./generated/feedback-log.ts";
import { readSelectors } from "./selectors.ts";

type Rewording = Extract<Comment["body"][number], { format: "text/plain" }>;
export interface NewWords {
  readonly target: string;
  readonly from: string;
  readonly to: string;
}

const isRewording = (one: Comment["body"][number]): one is Rewording =>
  one.type === "TextualBody" && "format" in one && one.format === "text/plain";

export function wordsToReplace({ selector }: Pick<Target, "selector">): string | undefined {
  const { quote, shape } = readSelectors(selector);
  return quote && !shape && quote["sf:part"] === undefined ? quote.exact : undefined;
}

export function rewordingsOf(item: Comment | Reply): NewWords[] {
  return item.motivation === "replying"
    ? []
    : item.body.filter(isRewording).flatMap(({ value: to, "sf:at": target }) => {
        const from = wordsToReplace(item.target.find(({ id }) => id === target) ?? {});
        return from === undefined ? [] : [{ target, from, to }];
      });
}

export function withRewording(
  comment: Comment,
  { target, to }: { readonly target: string; readonly to: string | undefined },
): Comment {
  const others = comment.body.filter((one) => !(isRewording(one) && one["sf:at"] === target));
  const from = wordsToReplace(comment.target.find(({ id }) => id === target) ?? {});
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
            "sf:at": target,
          },
        ]
      : others,
  };
}
