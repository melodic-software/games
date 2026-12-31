import { newId, timeNow } from "../../core/annotation.ts";
import type { Box, FrameMark } from "../../core/contracts.ts";
import type { Snapshot } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import type { UnstoredFile } from "../../core/wire.ts";
import { addressHere } from "../surface/describe.ts";

interface Given {
  readonly takePicture: (withMarks: boolean) => Promise<Blob>;
  readonly isAutomatic: () => boolean;
  readonly host: HTMLElement;
  readonly signal: AbortSignal;
}
interface Picture {
  readonly image: ImageBitmap;
  readonly width: number;
}
type Drawn = Pick<FrameMark, "path" | "from">;
interface Part {
  readonly area?: Box;
  readonly mark?: Drawn | undefined;
}
export interface Pictures {
  /** The snapshot itself is there at once. Its pictures come after it, unless the person wants to ask for each. */
  begin(mark?: Omit<FrameMark, "gesture" | "box">): {
    readonly snapshot: Snapshot;
    readonly files: ReadonlyMap<string, UnstoredFile>;
  };
  /** What the person asks for: a part of the window, or all of it. */
  take(what: { readonly withMarks: boolean; readonly area?: Box }): Promise<Blob>;
}

/** Pictures of the window as the person sees it, and the parts of them that somebody asked for. */
export function openPictures({ takePicture, isAutomatic, host, signal }: Given): Pictures {
  const over = Promise.withResolvers<never>();
  over.promise.catch(() => undefined);
  signal.addEventListener("abort", () => over.reject(new Refused("no-picture", "")));

  async function takeNow(withMarks: boolean): Promise<Picture> {
    const { innerWidth: width } = globalThis;
    const content = await Promise.race([takePicture(withMarks), over.promise]);
    return { image: await createImageBitmap(content), width };
  }

  function draw({ image, width }: Picture, { area, mark }: Part): Promise<Blob> {
    const scale = image.width / width;
    const whole = { x: 0, y: 0, width, height: image.height / scale };
    const shown = area ?? whole;
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(shown.width * scale)),
      Math.max(1, Math.round(shown.height * scale)),
    );
    const pen = canvas.getContext("2d");
    if (!pen) {
      throw new Refused("no-picture", "");
    }
    pen.scale(scale, scale);
    pen.translate(-shown.x, -shown.y);
    pen.drawImage(image, 0, 0, whole.width, whole.height);
    if (mark) {
      drawMark(pen, mark);
    }
    return canvas.convertToBlob();
  }
  function drawMark(pen: OffscreenCanvasRenderingContext2D, { path, from }: Drawn): void {
    const colors = getComputedStyle(host);
    pen.translate(from.x, from.y);
    pen.scale(from.scale, from.scale);
    pen.lineCap = "round";
    pen.lineJoin = "round";
    for (const [name, size] of [
      ["--ink-edge", 5],
      ["--ink", 2.5],
    ] as const) {
      pen.strokeStyle = colors.getPropertyValue(name).trim();
      pen.lineWidth = size / from.scale;
      pen.stroke(new Path2D(path));
    }
  }

  function takePages(mark: Drawn | undefined) {
    const picture = takeNow(false);
    const files = new Map<string, UnstoredFile>();
    function file(name: string, part: Part): string {
      const id = newId();
      const content = picture.then((one) => draw(one, part));
      // Why: whoever stores it hears of it, and that can be later.
      content.catch(() => undefined);
      files.set(id, { name, content });
      return id;
    }
    const ids = {
      "sf:unmarked": file("page.png", {}),
      ...(mark && { "sf:marked": file("page-with-mark.png", { mark }) }),
    };
    void Promise.allSettled([...files.values()].map(({ content }) => content)).then(async () =>
      (await picture.catch(() => undefined))?.image.close(),
    );
    return { ids, files };
  }

  return {
    begin(mark) {
      const { ids, files } = isAutomatic() ? takePages(mark) : { ids: {}, files: new Map() };
      const snapshot: Snapshot = {
        type: "TimeState",
        id: newId(),
        sourceDate: timeNow(),
        ...ids,
        "sf:snapshot": {
          address: addressHere(),
          window: { width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio },
          ...(mark?.frame && { frame: { address: mark.mark.target.source, ...mark.frame } }),
        },
      };
      return { snapshot, files };
    },
    async take({ withMarks, area }) {
      const picture = await takeNow(withMarks);
      const drawn = await draw(picture, area ? { area } : {});
      picture.image.close();
      return drawn;
    },
  };
}

/** What a picture is called that the person has asked for. */
export const pictureFile = (content: Blob, kind: "mark" | "area" | "page"): File =>
  new File([content], `${kind}.png`, { type: content.type });
