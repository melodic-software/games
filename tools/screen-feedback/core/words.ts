import type { Answer, Comment, Reply } from "./generated/feedback-log.ts";

type Part = (Answer | Comment | Reply)["body"][number];

const isWords = (part: Part): boolean =>
  part.type === "TextualBody" &&
  (part.purpose === "commenting" || part.purpose === "replying") &&
  !("sf:at" in part);

/** What the person wrote, without what stands beside it, such as a file or a word on the page. */
export function wordsOf({ body }: Answer | Comment | Reply): string {
  const words = (body as readonly Part[]).find(isWords);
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
