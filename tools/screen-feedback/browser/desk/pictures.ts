import { newIdAlsoOnPlainHttp, timeNow } from "../../core/annotation.ts";
import type { FrameMark } from "../../core/contracts.ts";
import type { Details } from "../../core/details.ts";
import type { Comment, Snapshot } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import type { Box } from "../../core/shapes.ts";
import type { UnstoredFile } from "../../core/wire.ts";
import { urlHere } from "../surface/describe.ts";

interface Given {
  readonly takePicture: (withMarks: boolean) => Promise<Blob>;
  readonly isAutomatic: () => boolean;
  readonly takesOnePicture?: boolean;
  readonly version?: string;
  readonly host: HTMLElement;
  readonly details: (joined: Comment | undefined) => Details;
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
type Joined = Omit<FrameMark, "gesture" | "box">;
export interface Pictures {
  begin(
    joined?: Comment,
    mark?: Joined,
  ): { readonly snapshot: Snapshot; readonly files: ReadonlyMap<string, UnstoredFile> };
  take(what: { readonly withMarks: boolean; readonly area?: Box }): Promise<Blob>;
}

export function openPictures({
  takePicture,
  isAutomatic,
  takesOnePicture = false,
  version,
  host,
  details,
  signal,
}: Given): Pictures {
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
      const id = newIdAlsoOnPlainHttp();
      const content = picture.then((one) => draw(one, part));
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

  const isAnotherShown = (joined: Comment | undefined, mark: Joined | undefined): boolean =>
    joined?.target.some(
      ({ id, state }) =>
        id !== mark?.mark.target.id && typeof state === "object" && "sf:unmarked" in state,
    ) ?? false;

  return {
    begin(joined, mark) {
      const isToTake = isAutomatic() && !(takesOnePicture && isAnotherShown(joined, mark));
      const { ids, files } = isToTake ? takePages(mark) : { ids: {}, files: new Map() };
      const snapshot: Snapshot = {
        type: "TimeState",
        id: newIdAlsoOnPlainHttp(),
        sourceDate: timeNow(),
        ...ids,
        "sf:snapshot": {
          ...(version !== undefined && { version }),
          url: urlHere(),
          viewport: { width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio },
          title: document.title,
          scroll: { x: Math.round(scrollX), y: Math.round(scrollY) },
          ...(mark?.frame && { frame: { url: mark.mark.target.source, ...mark.frame } }),
          ...details(joined),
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
