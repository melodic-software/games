import type { PictureLimits } from "./limits.ts";

const sentKind = "image/webp";
const drawing = "image/svg+xml";
const usualSide = 512;
const longestDrawn = 4096;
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

/** Fails when this browser cannot read the picture. */
export const decodePicture = (picture: Blob): Promise<ImageBitmap> =>
  picture.type === drawing ? decodeDrawing(picture) : createImageBitmap(picture);

async function decodeDrawing(picture: Blob): Promise<ImageBitmap> {
  const address = URL.createObjectURL(picture);
  const image = new Image();
  try {
    image.src = address;
    await image.decode();
    const width = image.naturalWidth || usualSide;
    const height = image.naturalHeight || usualSide;
    const share = Math.min(1, longestDrawn / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * share));
    canvas.height = Math.max(1, Math.round(height * share));
    canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(address);
  }
}

export async function redrawPicture(file: File, limits: PictureLimits): Promise<Blob | undefined> {
  const picture = await decodePicture(file);
  try {
    return await drawSmall(picture, limits);
  } finally {
    picture.close();
  }
}
