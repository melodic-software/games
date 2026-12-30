import { newId, timeNow } from "../../core/annotation.ts";
import type { Box, FrameMark } from "../../core/contracts.ts";
import type { Moment } from "../../core/generated/feedback-log.ts";
import { Refused } from "../../core/refused.ts";
import type { DocumentSession, UnstoredFile } from "../../core/wire.ts";
import { addressHere } from "../surface/describe.ts";
import type { StepAside } from "./step-aside.ts";

interface Given {
  readonly session: DocumentSession;
  readonly stepAside: StepAside;
  readonly host: HTMLElement;
  readonly signal: AbortSignal;
}
interface Picture {
  readonly image: ImageBitmap;
  readonly covered: readonly Box[];
  readonly width: number;
}
type Drawn = Pick<FrameMark, "path" | "from">;
interface Part {
  readonly area?: Box;
  readonly mark?: Drawn | undefined;
}
export interface Pictures {
  /** The moment itself is there at once, its pictures come after it. */
  begin(mark?: Omit<FrameMark, "gesture" | "box">): {
    readonly moment: Moment;
    readonly files: ReadonlyMap<string, UnstoredFile>;
  };
  /** What the person asks for: a part of the window, or all of it. */
  take(what: { readonly withMarks: boolean; readonly area?: Box }): Promise<Blob>;
}

const coverColor = "#5b5b5b";
const mostTries = 3;
const longer = 3;
// Why: the browser needs 24 of them on a fast computer, and at 60 pictures a second these are two.
let milliseconds = 34;

/** Pictures of the window as the person sees it, without the tool, and with secrets covered. */
export function openPictures({ session, stepAside, host, signal }: Given): Pictures {
  let last: Promise<unknown> = Promise.resolve();
  const over = Promise.withResolvers<never>();
  over.promise.catch(() => undefined);
  signal.addEventListener("abort", () => over.reject(new Refused("no-picture", "")));

  async function takeNow(withMarks: boolean): Promise<Picture> {
    try {
      for (let left = mostTries; left > 0; left -= 1) {
        const { innerWidth: width } = globalThis;
        const { content, covered } = await session.takePicture({ withMarks, milliseconds });
        const image = await createImageBitmap(content);
        if (!stepAside.isIn(image)) {
          return { image, covered, width };
        }
        image.close();
        milliseconds *= longer;
      }
      throw new Refused("no-picture", "");
    } finally {
      stepAside.comeBack();
    }
  }
  // Why: a tool that comes back for one picture would be in the next.
  function takeInTurn(withMarks: boolean): Promise<Picture> {
    const taken = last.then(() => Promise.race([takeNow(withMarks), over.promise]));
    last = taken.catch(() => undefined);
    return taken;
  }

  function draw({ image, covered, width }: Picture, { area, mark }: Part): Promise<Blob> {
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
    pen.fillStyle = coverColor;
    for (const box of covered) {
      // Why: a box can end within a pixel, and what is in that pixel must not be seen either.
      pen.fillRect(box.x - 1, box.y - 1, box.width + 2, box.height + 2);
    }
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

  return {
    begin(mark) {
      const picture = takeInTurn(false);
      const files = new Map<string, UnstoredFile>();
      function file(name: string, part: Part): string {
        const id = newId();
        const content = picture.then((one) => draw(one, part));
        // Why: whoever stores it hears of it, and that can be later.
        content.catch(() => undefined);
        files.set(id, { name, content });
        return id;
      }
      const moment: Moment = {
        type: "TimeState",
        id: newId(),
        sourceDate: timeNow(),
        "sf:unmarked": file("page.png", {}),
        ...(mark && { "sf:marked": file("page-with-mark.png", { mark }) }),
        "sf:moment": {
          address: addressHere(),
          window: { width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio },
          ...(mark?.frame && { frame: { address: mark.mark.spot.source, ...mark.frame } }),
        },
      };
      void Promise.allSettled([...files.values()].map(({ content }) => content)).then(async () =>
        (await picture.catch(() => undefined))?.image.close(),
      );
      return { moment, files };
    },
    async take({ withMarks, area }) {
      const picture = await takeInTurn(withMarks);
      const drawn = await draw(picture, area ? { area } : {});
      picture.image.close();
      return drawn;
    },
  };
}

/** What a picture is called that the person has asked for. */
export const pictureFile = (content: Blob, kind: "mark" | "area" | "page"): File =>
  new File([content], `${kind}.png`, { type: content.type });
