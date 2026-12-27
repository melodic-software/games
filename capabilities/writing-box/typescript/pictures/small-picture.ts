import type { PictureLimits } from "./limits.ts";

export const chosenKinds: readonly string[] = ["image/png", "image/jpeg", "image/webp"];
const sentKind = "image/webp";
const mostBytesToRead = 30_000_000;
const tries = [
  { share: 1, quality: 0.85 },
  { share: 1, quality: 0.6 },
  { share: 0.75, quality: 0.6 },
  { share: 0.5, quality: 0.6 },
  { share: 0.25, quality: 0.5 },
] as const;

/** Draws a picture anew, as good as it can be within the limits. What a camera wrote into it is gone. */
export async function drawSmall(
  picture: ImageBitmap | HTMLCanvasElement,
  { mostBytes, longestSide }: Pick<PictureLimits, "mostBytes" | "longestSide">,
): Promise<Blob | undefined> {
  const { width, height } = picture;
  const largest = Math.min(1, longestSide / Math.max(width, height));
  const canvas = document.createElement("canvas");
  for (const { share, quality } of tries) {
    canvas.width = Math.max(1, Math.round(width * largest * share));
    canvas.height = Math.max(1, Math.round(height * largest * share));
    canvas.getContext("2d")?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const { promise, resolve } = Promise.withResolvers<Blob | null>();
    canvas.toBlob(resolve, sentKind, quality);
    const drawn = await promise;
    if (drawn && drawn.size <= mostBytes) {
      return drawn;
    }
  }
  return undefined;
}

/** Nothing, when the file is no picture that can be sent. */
export async function pictureFrom(file: Blob, limits: PictureLimits): Promise<Blob | undefined> {
  if (!chosenKinds.includes(file.type) || file.size > mostBytesToRead) {
    return undefined;
  }
  let picture: ImageBitmap | undefined;
  try {
    picture = await createImageBitmap(file);
    return await drawSmall(picture, limits);
  } catch {
    return undefined;
  } finally {
    picture?.close();
  }
}
