import type { ObjectHere } from "./adapter.ts";
import { attachFrom } from "./deliveries/attach.ts";
import { intake } from "./deliveries/intake.ts";
import { repliesFrom } from "./deliveries/replies.ts";
import type { readFiles } from "./files-of-author.ts";
import { cameraAt } from "./picture/load-picture.ts";
import type { Opening } from "./second-tap.ts";
import { partedIn } from "./storage/on-the-way.ts";
import { storageNameOf } from "./storage/what-waits.ts";
import type { WasPassword } from "./surface/private.ts";
import type { Tag } from "./tag.ts";
import { openWithDelivery } from "./with-delivery.ts";

interface Wish {
  readonly isPointing: boolean;
  readonly isAsked: boolean;
  readonly isExpanded: boolean;
  readonly opening?: Opening;
  readonly startsOn?: ObjectHere;
  readonly shown: () => void;
  readonly url: string;
  readonly wasPassword: WasPassword;
}
declare const PICTURE: string;
declare const FILES: string;
type Reader = { readonly readFiles: typeof readFiles };

export function openHosted(
  { intake: given, replies, files, ...tag }: Tag,
  { url, ...wish }: Wish,
): void {
  const storageName = storageNameOf(given);
  openWithDelivery(
    {
      ...tag,
      destination:
        given.kind === "issue" ? `${given.repository} #${given.issueNumber}` : given.repository,
      delivery: (readFile) => ({
        ...intake(given, { attach: attachFrom(readFile), parted: partedIn(storageName) }),
        ...(replies !== undefined && repliesFrom(replies)),
      }),
    },
    {
      ...wish,
      storageName,
      loadCamera: cameraAt(new URL(PICTURE, url).href),
      async fromAuthor(offered) {
        if (Object.keys(files).length === 0) {
          return {};
        }
        const reader: Reader = await import(new URL(FILES, url).href);
        return reader.readFiles(files, offered);
      },
    },
  );
}
