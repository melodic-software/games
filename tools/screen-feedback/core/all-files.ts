import { type Attachment, attachmentsOf } from "./files.ts";
import type { KnownComment } from "./query.ts";

export interface FileOfComment {
  readonly attachment: Attachment;
  readonly known: KnownComment;
  readonly at: string;
}
export const kindsOfFiles = {
  all: () => true,
  pictures: ({ attachment }: FileOfComment) => attachment.type === "Image",
  others: ({ attachment }: FileOfComment) => attachment.type !== "Image",
} satisfies Readonly<Record<string, (file: FileOfComment) => boolean>>;
export type KindOfFiles = keyof typeof kindsOfFiles;

export const allFilesOf = (
  comments: Iterable<KnownComment>,
  kind: KindOfFiles = "all",
): FileOfComment[] =>
  [...comments]
    .flatMap((known) =>
      [...(known.thread?.messages.map(({ item }) => item) ?? []), ...known.unsent].flatMap((item) =>
        attachmentsOf(item).map((attachment) => ({ attachment, known, at: item.created })),
      ),
    )
    .filter(kindsOfFiles[kind])
    .toSorted((one, other) => Date.parse(other.at) - Date.parse(one.at));
