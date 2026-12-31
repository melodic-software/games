import { type Item as AnyItem, isResponse } from "./annotation.ts";
import type { Answer, Comment, Reply, Snapshot } from "./generated/feedback-log.ts";

type Item = Comment | Reply;
type Part = (Answer | Item)["body"][number];
export type Attachment = Extract<Comment["body"][number], { "sf:name"?: string }>;

const isAttachment = (part: Part): part is Attachment =>
  part.type !== "TextualBody" && part.type !== "SpecificResource";
export const attachmentsOf = ({ body }: Pick<Answer | Item, "body">): Attachment[] =>
  (body as readonly Part[]).filter(isAttachment);

interface Named {
  readonly name: string;
  readonly type: string;
}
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
  const arrived = missing.findIndex((name) => name === attachment["sf:name"]);
  const still = missing.filter((_, at) => at !== arrived);
  return {
    ...others,
    ...(isSome(still) && { "sf:missing": still }),
    body: [...item.body, attachment],
  } as Omit<One, "sf:missing"> as One;
}
const isSome = <One>(all: readonly One[]): all is [One, ...One[]] => all.length > 0;

type Target = Comment["target"][number];
const pictures = ["sf:unmarked", "sf:marked"] as const;
export const snapshotsOf = (item: AnyItem): Snapshot[] =>
  (item.target as readonly (string | Target)[]).flatMap((one) =>
    typeof one === "object" && typeof one.state === "object" ? [one.state] : [],
  );
export function picturesOf(item: AnyItem): { readonly id: string; readonly format: string }[] {
  if (isResponse(item)) {
    return [];
  }
  const taken = snapshotsOf(item).flatMap((snapshot) => {
    const id = snapshot["sf:marked"] ?? snapshot["sf:unmarked"];
    return id === undefined ? [] : [{ id, format: "image/png" }];
  });
  return [...attachmentsOf(item).filter(({ type }) => type === "Image"), ...taken];
}
export const filesOf = (item: AnyItem): string[] =>
  isResponse(item)
    ? []
    : [
        ...attachmentsOf(item).map(({ id }) => id),
        ...snapshotsOf(item).flatMap((snapshot) =>
          pictures.flatMap((name) => snapshot[name] ?? []),
        ),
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

export const lostPicturesIn = (item: AnyItem): number =>
  isResponse(item)
    ? 0
    : (item["sf:missing"]?.length ?? 0) +
      snapshotsOf(item).filter((one) => one["sf:noPicture"]).length;

export type NoPicture = NonNullable<Snapshot["sf:noPicture"]>;
interface Files {
  has(id: string): boolean;
}
export function withMissing<One extends Item>(item: One, gone: Files, noPicture?: NoPicture): One {
  const names = attachmentsOf(item).flatMap(({ id, "sf:name": name = "" }) =>
    gone.has(id) ? [name] : [],
  );
  const rest = withoutFiles(item, gone, noPicture);
  return isSome(names)
    ? { ...rest, "sf:missing": [...(item["sf:missing"] ?? []), ...names] }
    : rest;
}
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
