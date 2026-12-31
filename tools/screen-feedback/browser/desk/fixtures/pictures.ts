import { newIdAlsoOnPlainHttp } from "../../../core/annotation.ts";
import { snapshot } from "../../../core/fixtures/conversation.ts";
import type { Pictures } from "../pictures.ts";

const take: Pictures["take"] = () => Promise.reject(new Error("Nobody asks for one."));

export const noPictures: Pictures = {
  begin: () => ({ snapshot: undefined as never, files: new Map() }),
  take,
};
export const fileAtOnce = {
  slice: () => fileAtOnce,
  arrayBuffer: async () => new ArrayBuffer(1),
  async *stream() {
    yield new Uint8Array(1);
  },
} as unknown as Blob;
export const picturesAtOnce: Pictures = {
  begin() {
    const unmarked = newIdAlsoOnPlainHttp();
    const shown = { ...snapshot(0), id: newIdAlsoOnPlainHttp(), "sf:unmarked": unmarked };
    return {
      snapshot: shown,
      files: new Map([[unmarked, { name: "page.png", content: fileAtOnce }]]),
    };
  },
  take,
};
