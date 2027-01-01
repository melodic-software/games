import { decodePicture, drawSmall } from "@melodic-software/message-composer";

import type { Item } from "../../core/annotation.ts";
import { picturesOf } from "../../core/files.ts";
import { toBase64 } from "../base64.ts";

// https://github.com/melodic-software/ci-workflows/blob/main/packages/automation-core/src/capabilities/feedback-ingress/feedback-contract.ts
const ofReceiver = { most: 3, mostBytes: 2 * 1024 * 1024 } as const;
// https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/CanvasBase.cpp
const largestCanvasOfPhones = { longestSide: 8192 } as const;
export const pictureLimits = { ...ofReceiver, ...largestCanvasOfPhones } as const;

interface Attachment {
  readonly filename: string;
  readonly mimeType: string;
  readonly bytesBase64: string;
}
export interface Attached {
  readonly attachments: readonly Attachment[];
  readonly leftOut: number;
}
export type Attach = (item: Item) => Promise<Attached>;

export function attachFrom(readFile: (id: string) => Promise<Uint8Array | undefined>): Attach {
  async function readSmall(id: string, format: string): Promise<Blob | undefined> {
    const content = await readFile(id);
    if (!content || content.length <= pictureLimits.mostBytes) {
      return content && new Blob([new Uint8Array(content)], { type: format });
    }
    const picture = await decodePicture(new Blob([new Uint8Array(content)], { type: format }));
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
        const filename = `picture-${index + 1}.${/^image\/([\w-]+)/.exec(mimeType)?.[1]}`;
        attachments.push({ filename, mimeType, bytesBase64: await toBase64(picture) });
      }
    }
    return { attachments, leftOut: all.length - attachments.length };
  };
}
