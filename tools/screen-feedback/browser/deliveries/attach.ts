import { drawSmall } from "@melodic-software/message-composer";

import { picturesOf } from "../../core/files.ts";
import type { Comment, Reply } from "../../core/generated/feedback-log.ts";
import { toBase64 } from "../base64.ts";

/** What the service takes. Three of them go out within the patience for one request, also on a slow line. */
export const pictureLimits = { most: 3, mostBytes: 500_000, longestSide: 1600 } as const;

interface Attachment {
  readonly filename: string;
  readonly mimeType: string;
  readonly bytesBase64: string;
}
export interface Attached {
  readonly attachments: readonly Attachment[];
  /** How many do not go with it. */
  readonly leftOut: number;
}
export type Attach = (item: Comment | Reply) => Promise<Attached>;

/** Makes the pictures of a comment as small as the service wants them. */
export function attachFrom(readFile: (id: string) => Promise<Uint8Array | undefined>): Attach {
  async function readSmall(id: string, format: string): Promise<Blob | undefined> {
    const content = await readFile(id);
    if (!content || content.length <= pictureLimits.mostBytes) {
      return content && new Blob([new Uint8Array(content)], { type: format });
    }
    const picture = await createImageBitmap(new Blob([new Uint8Array(content)]));
    const drawn = await drawSmall(picture, pictureLimits);
    picture.close();
    return drawn;
  }
  return async (item) => {
    const all = picturesOf(item);
    const attachments: Attachment[] = [];
    for (const [index, { id, format }] of all.slice(0, pictureLimits.most).entries()) {
      const picture = await readSmall(id, format).catch(() => undefined);
      if (picture) {
        const { type: mimeType } = picture;
        const filename = `picture-${index + 1}.${mimeType.replace("image/", "")}`;
        attachments.push({ filename, mimeType, bytesBase64: await toBase64(picture) });
      }
    }
    return { attachments, leftOut: all.length - attachments.length };
  };
}
