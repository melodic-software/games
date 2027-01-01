import { type Item, isResponse } from "./annotation.ts";
import type { Comment, Reply, Response } from "./generated/feedback-log.ts";
import { textOf, withText } from "./text.ts";

export interface Edit<One extends Item = Comment | Reply> {
  readonly item: One;
  readonly basedOn?: string;
  readonly unanswered?: readonly string[];
}

export function contentOf(item: Item): string;
export function contentOf(item: Item | undefined): string | undefined;
export function contentOf(item: Item | undefined): string | undefined {
  return item && JSON.stringify(isResponse(item) ? partsOfResponse(item) : partsOf(item));
}
const partsOfResponse = (item: Response): readonly unknown[] => [
  item["sf:status"],
  item["sf:response"],
  item.target,
];
const partsOf = (item: Comment | Reply): readonly unknown[] => [
  item["sf:status"],
  withText(item, textOf(item)).body,
  marksOf(item),
  item.target.map((one) => typeof one === "object" && one.state),
  item["sf:missingFiles"],
  ...("sf:step" in item ? [item["sf:step"]] : []),
];
export const marksOf = ({ target }: Comment | Reply): readonly unknown[] =>
  target.map((one) => (typeof one === "string" ? one : [one.id, one.selector]));

export const isKnownTo = ({ item, basedOn, unanswered = [] }: Edit<Item>, stored: Item): boolean =>
  [contentOf(item), basedOn, ...unanswered].includes(contentOf(stored));

export function whatIsNewer(
  { item, basedOn, unanswered = [] }: Edit<Item>,
  stored: Item | undefined,
): "stored" | "edit" | "both" {
  const [mine, theirs] = [contentOf(item), contentOf(stored)];
  const isOwn = theirs !== undefined && unanswered.includes(theirs);
  if (mine === theirs || (mine === basedOn && !isOwn)) {
    return "stored";
  }
  return isOwn || theirs === undefined || theirs === basedOn ? "edit" : "both";
}
