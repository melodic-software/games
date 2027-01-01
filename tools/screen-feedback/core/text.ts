import type { Item } from "./annotation.ts";
import type { AgentReply, Comment, Reply } from "./generated/feedback-log.ts";

type Part = (AgentReply | Comment | Reply)["body"][number];

const isText = (part: Part): boolean =>
  part.type === "TextualBody" &&
  (part.purpose === "commenting" || part.purpose === "replying") &&
  !("sf:target" in part);

export function textOf(item: AgentReply | Item): string {
  const body: readonly Part[] = "body" in item ? item.body : [];
  const part = body.find(isText);
  return part && "value" in part ? part.value : "";
}

export function withText<Item extends Comment | Reply>(item: Item, value: string): Item {
  const purpose = item.motivation;
  const others = (item.body as readonly Part[]).filter((part) => !isText(part));
  return { ...item, body: [{ type: "TextualBody", purpose, value }, ...others] };
}
