import type { Comment, Reply } from "./generated/feedback-log.ts";
import { withWords, wordsOf } from "./words.ts";

type Item = Comment | Reply;

export interface Edit {
  readonly item: Item;
  readonly basedOn?: string;
  readonly unanswered?: readonly string[];
}

export function contentOf(item: Item): string;
export function contentOf(item: Item | undefined): string | undefined;
export function contentOf(item: Item | undefined): string | undefined {
  return (
    item &&
    JSON.stringify([
      item["sf:status"],
      withWords(item, wordsOf(item)).body,
      marksOf(item),
      item.target.map((one) => typeof one === "object" && one.state),
      item["sf:missing"],
    ])
  );
}
export const marksOf = ({ target }: Item): readonly unknown[] =>
  target.map((one) => (typeof one === "string" ? one : [one.id, one.selector]));

export const isKnownTo = ({ item, basedOn, unanswered = [] }: Edit, stored: Item): boolean =>
  [contentOf(item), basedOn, ...unanswered].includes(contentOf(stored));

export function whatIsNewer(
  { item, basedOn, unanswered = [] }: Edit,
  stored: Item | undefined,
): "stored" | "edit" | "both" {
  const [mine, theirs] = [contentOf(item), contentOf(stored)];
  const isOwn = theirs !== undefined && unanswered.includes(theirs);
  if (mine === theirs || (mine === basedOn && !isOwn)) {
    return "stored";
  }
  return isOwn || theirs === undefined || theirs === basedOn ? "edit" : "both";
}
