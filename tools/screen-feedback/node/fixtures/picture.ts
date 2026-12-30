import { readFileSync } from "node:fs";

import type { Browser } from "playwright-core";

export interface PictureSeen {
  readonly width: number;
  readonly height: number;
  /** Four numbers for each pixel: red, green, blue and how much of it covers. */
  readonly pixels: Buffer;
  /** How many pixels have this color, such as #ff0000. */
  count(color: string): number;
}

const bytesOfPixel = 4;

/** Reads a picture as a browser shows it. */
export async function seePicture(browser: Browser, file: string | Buffer): Promise<PictureSeen> {
  const page = await browser.newPage();
  const { width, height, drawn } = await page.evaluate(
    async (content) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.fromBase64(content)]));
      const { width, height } = picture;
      const pen = new OffscreenCanvas(width, height).getContext("2d");
      pen?.drawImage(picture, 0, 0);
      const { data } = pen?.getImageData(0, 0, width, height) ?? new ImageData(1, 1);
      return { width, height, drawn: new Uint8Array(data).toBase64() };
    },
    (typeof file === "string" ? readFileSync(file) : file).toString("base64"),
  );
  await page.close();
  const pixels = Buffer.from(drawn, "base64");
  return {
    width,
    height,
    pixels,
    count(color) {
      const wanted = Number.parseInt(`${color.slice(1)}ff`, 16);
      let found = 0;
      for (let at = 0; at < pixels.length; at += bytesOfPixel) {
        found += pixels.readUInt32BE(at) === wanted ? 1 : 0;
      }
      return found;
    },
  };
}
