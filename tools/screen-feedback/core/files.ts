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
export function withAttachment<One extends Item>(item: One, attachment: Attachment): One {
  const { "sf:missing": missing = [], ...others } = item;
  const still = missing.filter((name) => name !== attachment["sf:name"]);
  return {
    ...others,
    ...(isSome(still) && { "sf:missing": still }),
    body: [...item.body, attachment],
  } as Omit<One, "sf:missing"> as One;
}
const isSome = <One>(all: readonly One[]): all is [One, ...One[]] => all.length > 0;

type Target = Comment["target"][number];
const pictures = ["sf:unmarked", "sf:marked"] as const;
export const snapshotsOf = (item: Item): Snapshot[] =>
  (item.target as readonly (string | Target)[]).flatMap((one) =>
    typeof one === "object" && typeof one.state === "object" ? [one.state] : [],
  );
export const picturesOf = (item: Item): { readonly id: string; readonly format: string }[] => [
  ...attachmentsOf(item).filter(({ type }) => type === "Image"),
  ...snapshotsOf(item).flatMap((snapshot) => {
    const id = snapshot["sf:marked"] ?? snapshot["sf:unmarked"];
    return id === undefined ? [] : [{ id, format: "image/png" }];
  }),
];
/** The ids of all files that belong to it. */
export const filesOf = (item: Item): string[] => [
  ...attachmentsOf(item).map(({ id }) => id),
  ...snapshotsOf(item).flatMap((snapshot) => pictures.flatMap((name) => snapshot[name] ?? [])),
];

export async function wholeOf(
  content: AsyncIterable<Uint8Array>,
): Promise<Uint8Array<ArrayBuffer>> {
  const pieces = await Array.fromAsync(content);
  const whole = new Uint8Array(pieces.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const piece of pieces) {
    whole.set(piece, at);
    at += piece.length;
  }
  return whole;
}

export const lostPicturesIn = (item: Item): number =>
  (item["sf:missing"]?.length ?? 0) + snapshotsOf(item).filter((one) => one["sf:noPicture"]).length;

type NoPicture = NonNullable<Snapshot["sf:noPicture"]>;
interface Files {
  has(id: string): boolean;
}
/** The same without these files. It says which ones are missing, because the person had added them. */
export function withMissing<One extends Item>(item: One, gone: Files, noPicture?: NoPicture): One {
  const names = attachmentsOf(item).flatMap(({ id, "sf:name": name = "" }) =>
    gone.has(id) ? [name] : [],
  );
  const rest = withoutFiles(item, gone, noPicture);
  return isSome(names)
    ? { ...rest, "sf:missing": [...(item["sf:missing"] ?? []), ...names] }
    : rest;
}
/** The same without these files, because the person took them out. */
export function withoutFiles<One extends Item>(item: One, gone: Files, noPicture?: NoPicture): One {
  if (!filesOf(item).some((id) => gone.has(id))) {
    return item;
  }
  const withoutPictures = (snapshot: Snapshot): Snapshot => {
    const kept = { ...snapshot };
    for (const name of pictures.filter((one) => gone.has(snapshot[one] ?? ""))) {
      delete kept[name];
      if (noPicture) {
        kept["sf:noPicture"] = noPicture;
      }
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
