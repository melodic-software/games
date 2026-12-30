import type { Answer, Comment, Reply, Snapshot } from "./generated/feedback-log.ts";

type Item = Comment | Reply;
type Part = (Answer | Item)["body"][number];
/** A file that goes with what a person says. Its content is kept beside the log, under the same id. */
export type Attachment = Extract<Comment["body"][number], { "sf:name"?: string }>;

const isAttachment = (part: Part): part is Attachment =>
  part.type !== "TextualBody" && part.type !== "SpecificResource";
export const attachmentsOf = ({ body }: Pick<Answer | Item, "body">): Attachment[] =>
  (body as readonly Part[]).filter(isAttachment);

interface Named {
  readonly name: string;
  readonly type: string;
}
/** Only what can be shown is set apart. The media type says the rest. */
export function newAttachment(id: string, { name, type }: Named): Attachment {
  return {
    type: type.startsWith("image/") ? "Image" : "Dataset",
    id,
    format: type || "application/octet-stream",
    "sf:name": name,
  };
}
export const withAttachment = <One extends Item>(item: One, attachment: Attachment): One => ({
  ...item,
  body: [...item.body, attachment],
});

type Target = Comment["target"][number];
const pictures = ["sf:unmarked", "sf:marked"] as const;
export const snapshotsOf = (item: Item): Snapshot[] =>
  (item.target as readonly (string | Target)[]).flatMap((one) =>
    typeof one === "object" && typeof one.state === "object" ? [one.state] : [],
  );
/** The ids of all files that belong to it. */
export const filesOf = (item: Item): string[] => [
  ...attachmentsOf(item).map(({ id }) => id),
  ...snapshotsOf(item).flatMap((snapshot) => pictures.flatMap((name) => snapshot[name] ?? [])),
];

/** The same without these files, because they are not there, or not yet. */
export function withoutFiles<One extends Item>(item: One, gone: { has(id: string): boolean }): One {
  if (!filesOf(item).some((id) => gone.has(id))) {
    return item;
  }
  const withoutPictures = (snapshot: Snapshot): Snapshot => {
    const kept = { ...snapshot };
    for (const name of pictures.filter((one) => gone.has(snapshot[one] ?? ""))) {
      delete kept[name];
    }
    return kept;
  };
  return {
    ...item,
    target: (item.target as readonly (string | Target)[]).map((one) =>
      typeof one === "object" && typeof one.state === "object"
        ? { ...one, state: withoutPictures(one.state) }
        : one,
    ),
    body: (item.body as readonly Part[]).filter((one) => !isAttachment(one) || !gone.has(one.id)),
  };
}
