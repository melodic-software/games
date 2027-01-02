import { Refused } from "../../core/refused.ts";
import { drawMarks } from "./draw-marks.ts";

const patienceMilliseconds = 10_000;

export async function pictureOfPage(
  screenshot: () => Promise<Blob | undefined>,
  { root, withMarks }: { readonly root: ShadowRoot; readonly withMarks: boolean },
): Promise<Blob> {
  const { innerWidth: width, innerHeight: height, devicePixelRatio: scale } = globalThis;
  const marks = withMarks ? drawMarks(root) : undefined;
  const limit = AbortSignal.timeout(patienceMilliseconds);
  const isOver = new Promise<never>((_, reject) =>
    limit.addEventListener("abort", () => reject(new Refused("no-picture", "late-capturing"))),
  );
  const given = await Promise.race([screenshot().catch(() => undefined), isOver]);
  const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale));
  const pen = canvas.getContext("2d");
  if (!(given && pen)) {
    throw new Refused("no-picture", "failed");
  }
  const image = await createImageBitmap(given);
  pen.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  pen.setTransform(scale, 0, 0, scale, 0, 0);
  marks?.(pen);
  return canvas.convertToBlob();
}
