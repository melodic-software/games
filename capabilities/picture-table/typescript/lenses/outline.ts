import { tokenOf } from "@melodic-software/screen-parts";

const tallest = 1024;
const nearNeighbor = 9;
const nearEdge = 70;
const paper = "cap";
const ink = "slot";

interface Dots {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly count: number;
}

const apart = (data: Uint8ClampedArray, one: number, other: number): number =>
  Math.abs((data[one * 4] ?? 0) - (data[other * 4] ?? 0)) +
  Math.abs((data[one * 4 + 1] ?? 0) - (data[other * 4 + 1] ?? 0)) +
  Math.abs((data[one * 4 + 2] ?? 0) - (data[other * 4 + 2] ?? 0));

function neighborsOf(index: number, { width, count }: Dots): readonly number[] {
  const x = index % width;
  return [
    x > 0 ? index - 1 : -1,
    x < width - 1 ? index + 1 : -1,
    index - width,
    index + width,
  ].filter((next) => next >= 0 && next < count);
}

const isStartOfFlood = (index: number, { data, width, count }: Dots): boolean =>
  index < width ||
  index % width === 0 ||
  index % width === width - 1 ||
  (index >= count - width && apart(data, 0, index) < nearEdge);

function backdropOf(dots: Dots): Uint8Array {
  const { data, count } = dots;
  const isBackdrop = new Uint8Array(count);
  const waiting = new Int32Array(count);
  let last = 0;
  const take = (index: number): void => {
    isBackdrop[index] = 1;
    waiting[last] = index;
    last += 1;
  };
  for (let index = 0; index < count; index += 1) {
    if (isStartOfFlood(index, dots)) {
      take(index);
    }
  }
  for (let first = 0; first < last; first += 1) {
    const index = waiting[first] ?? 0;
    for (const next of neighborsOf(index, dots)) {
      const isLikeBoth = apart(data, index, next) < nearNeighbor && apart(data, 0, next) < nearEdge;
      if (isBackdrop[next] === 0 && isLikeBoth) {
        take(next);
      }
    }
  }
  return isBackdrop;
}

/** Paints everything black that is not backdrop. The backdrop is what can be reached from the edge. */
export function outlineOf(picture: HTMLImageElement): HTMLCanvasElement {
  const scale = Math.min(1, tallest / picture.naturalHeight);
  const width = Math.round(picture.naturalWidth * scale);
  const height = Math.round(picture.naturalHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) {
    return canvas;
  }
  const light = bytesOf(pen, tokenOf(picture, paper));
  const dark = bytesOf(pen, tokenOf(picture, ink));
  pen.drawImage(picture, 0, 0, width, height);
  const image = pen.getImageData(0, 0, width, height);
  const { data } = image;
  const isBackdrop = backdropOf({ data, width, count: width * height });
  for (let index = 0; index < isBackdrop.length; index += 1) {
    data.set(isBackdrop[index] ? light : dark, index * 4);
    data[index * 4 + 3] = 255;
  }
  pen.putImageData(image, 0, 0);
  return canvas;
}

function bytesOf(pen: CanvasRenderingContext2D, color: string): Uint8ClampedArray {
  pen.fillStyle = color;
  pen.fillRect(0, 0, 1, 1);
  const { data } = pen.getImageData(0, 0, 1, 1);
  pen.clearRect(0, 0, 1, 1);
  return data;
}
