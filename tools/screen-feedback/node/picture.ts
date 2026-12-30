import { setTimeout } from "node:timers/promises";

import type { Box } from "../core/contracts.ts";
import { Refused } from "../core/refused.ts";
import type { Hiding, ToolInPage } from "../core/wire.ts";
import { boxFrom, type Part, placedOnPage } from "./frames.ts";

const patienceMilliseconds = 2500;
const framesStayHiddenMilliseconds = 100;

export interface DocumentInPicture {
  readonly part: Part;
  readonly frame: string;
  /** Calls the tool in it. Undefined: the document is gone. */
  call<Name extends "covered" | "hide">(
    name: Name,
    ...given: Parameters<ToolInPage[Name]>
  ): Promise<Awaited<ReturnType<ToolInPage[Name]>> | undefined>;
}
interface Picture {
  readonly content: string;
  readonly covered: readonly Box[];
}

async function coveredIn({ part, frame, call }: DocumentInPicture): Promise<Box[]> {
  const { boxes = [], windowWidth = 1 } = (await call("covered")) ?? {};
  if (boxes.length === 0) {
    return [];
  }
  const placed = await placedOnPage(part, frame, windowWidth);
  return boxes.map((box) => boxFrom(placed, box));
}

/**
 * A picture of the window without the tool. The browser always takes the whole window: a part of it
 * would move the page in front of the person for a moment.
 */
export async function takePicture(
  outermost: DocumentInPicture,
  frames: readonly DocumentInPicture[],
  hiding: Hiding,
): Promise<Picture> {
  const covered = async (): Promise<Box[]> =>
    (await Promise.all([outermost, ...frames].map(coveredIn))).flat();
  async function take(): Promise<Picture> {
    // Why: the page may scroll meanwhile, so what must not be seen is looked for twice.
    const before = await covered();
    if (!hiding.withMarks) {
      // Why: the outermost tool tells if the picture came too late, so the others come back after it.
      const milliseconds = hiding.milliseconds + framesStayHiddenMilliseconds;
      await Promise.all(frames.map(({ call }) => call("hide", { ...hiding, milliseconds })));
    }
    await outermost.call("hide", hiding);
    const { data } = await outermost.part.protocol.send<{ data: string }>(
      "Page.captureScreenshot",
      { format: "png", optimizeForSpeed: true },
    );
    return { content: data, covered: [...before, ...(await covered())] };
  }
  const taken = await Promise.race([
    take(),
    setTimeout(patienceMilliseconds, undefined, { ref: false }),
  ]);
  if (!taken) {
    throw new Refused("no-picture", "");
  }
  return taken;
}
