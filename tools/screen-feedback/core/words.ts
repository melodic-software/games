import type { Item } from "./annotation.ts";
import type { Answer, Comment, Reply } from "./generated/feedback-log.ts";

type Part = (Answer | Comment | Reply)["body"][number];

const isWords = (part: Part): boolean =>
  part.type === "TextualBody" &&
  (part.purpose === "commenting" || part.purpose === "replying") &&
  !("sf:at" in part);

export function wordsOf(item: Answer | Item): string {
  const body: readonly Part[] = "body" in item ? item.body : [];
  const words = body.find(isWords);
  return words && "value" in words ? words.value : "";
}

export function withWords<Item extends Comment | Reply>(item: Item, value: string): Item {
  const purpose = item.motivation;
  const others = (item.body as readonly Part[]).filter((part) => !isWords(part));
  return {
    ...item,
    body: [{ type: "TextualBody", purpose, value }, ...others],
  };
}
