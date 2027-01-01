import { type Item as AnyItem, isResponse } from "./annotation.ts";
import type { AgentReply, Comment, Reply, Snapshot } from "./generated/feedback-log.ts";

type Item = Comment | Reply;
type Part = (AgentReply | Item)["body"][number];
export type Attachment = Extract<Comment["body"][number], { label?: string }>;

const isAttachment = (part: Part): part is Attachment =>
  part.type !== "TextualBody" && part.type !== "SpecificResource";
export const attachmentsOf = ({ body }: Pick<AgentReply | Item, "body">): Attachment[] =>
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
    label: name,
  };
}
export function withAttachment<One extends Item>(item: One, attachment: Attachment): One {
  const { "sf:missingFiles": missing, ...others } = item;
  const lacking: readonly string[] = missing ?? [];
  const arrived = lacking.indexOf(attachment.label ?? "");
  const still = lacking.filter((_, at) => at !== arrived);
  return {
    ...others,
    ...(isSome(still) && { "sf:missingFiles": still }),
    body: [...item.body, attachment],
  } as Omit<One, "sf:missingFiles"> as One;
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
export const screenshotsOf = (item: AnyItem): string[] =>
  snapshotsOf(item).flatMap((snapshot) => pictures.flatMap((name) => snapshot[name] ?? []));
export const filesOf = (item: AnyItem): string[] =>
  isResponse(item) ? [] : [...attachmentsOf(item).map(({ id }) => id), ...screenshotsOf(item)];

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
    : (item["sf:missingFiles"]?.length ?? 0) +
      snapshotsOf(item).filter((one) => one["sf:noScreenshot"]).length;

export type NoScreenshot = NonNullable<Snapshot["sf:noScreenshot"]>;
interface Files {
  has(id: string): boolean;
}
export function withMissing<One extends Item>(
  item: One,
  gone: Files,
  noScreenshot?: NoScreenshot,
): One {
  const names = attachmentsOf(item).flatMap(({ id, label: name = "" }) =>
    gone.has(id) ? [name] : [],
  );
  const rest = withoutFiles(item, gone, noScreenshot);
  return isSome(names)
    ? { ...rest, "sf:missingFiles": [...(item["sf:missingFiles"] ?? []), ...names] }
    : rest;
}
export function withoutFiles<One extends Item>(
  item: One,
  gone: Files,
  noScreenshot?: NoScreenshot,
): One {
  if (!filesOf(item).some((id) => gone.has(id))) {
    return item;
  }
  const withoutPictures = (snapshot: Snapshot): Snapshot => {
    const kept = { ...snapshot };
    const lacking = pictures.filter((one) => gone.has(snapshot[one] ?? ""));
    for (const name of lacking) {
      delete kept[name];
    }
    const isNoneLeft = lacking.length > 0 && pictures.every((one) => kept[one] === undefined);
    return isNoneLeft && noScreenshot ? { ...kept, "sf:noScreenshot": noScreenshot } : kept;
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
