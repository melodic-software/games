import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

import { wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";
import { PNG, type PNGWithMetadata } from "pngjs";

import type { ComparedImages } from "../node/generated/compared-images.ts";

export interface Given {
  readonly before: readonly string[];
  readonly after: string;
}
type Compared = ComparedImages["pictures"][number];
interface Difference {
  readonly result: "changed" | "resized";
  readonly dots: number | null;
  readonly place: Compared["place"];
}
interface Picture {
  readonly bytes: Buffer;
  readonly image: () => PNGWithMetadata;
}

const channelsPerDot = 4;
const channel = { red: 0, green: 1, blue: 2, alpha: 3 };
const nothingToMeasure = { dots: null, place: null };
const endOfEachPng = Buffer.from("0000000049454e44ae426082", "hex");

function openPicture(file: string): Picture {
  const bytes = readFileSync(file);
  if (!bytes.subarray(-endOfEachPng.length).equals(endOfEachPng)) {
    throw wrongRequest(`${file} is not a whole PNG picture. Take it again.`);
  }
  let image: PNGWithMetadata | undefined;
  return {
    bytes,
    image: () => {
      image ??= PNG.sync.read(bytes, { skipRescale: true });
      return image;
    },
  };
}

const colorsFromPalette = 3;
const bitsInPalette = 8;
const bitsOfFinestPng = 16;
const largestIn = (bits: number): number => 2 ** bits - 1;
const stepIn16Bits = ({ colorType, depth }: PNGWithMetadata): number =>
  largestIn(bitsOfFinestPng) /
  largestIn(Number(colorType) === colorsFromPalette ? bitsInPalette : depth);

function findDifference(one: Picture, other: Picture): Difference | undefined {
  if (one.bytes.equals(other.bytes)) {
    return;
  }
  const [image, otherImage] = [one.image(), other.image()];
  const { width, height, data } = image;
  const { width: otherWidth, height: otherHeight, data: otherData } = otherImage;
  if (width !== otherWidth || height !== otherHeight) {
    return { result: "resized", ...nothingToMeasure };
  }
  const [step, otherStep] = [stepIn16Bits(image), stepIn16Bits(otherImage)];
  const differsAt = (at: number): boolean =>
    (data[at] ?? 0) * step !== (otherData[at] ?? 0) * otherStep;
  let dots = 0;
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let dot = 0; dot < width * height; dot++) {
    const at = dot * channelsPerDot;
    if (
      differsAt(at + channel.red) ||
      differsAt(at + channel.green) ||
      differsAt(at + channel.blue) ||
      differsAt(at + channel.alpha)
    ) {
      const across = dot % width;
      const down = Math.floor(dot / width);
      dots += 1;
      left = Math.min(left, across);
      right = Math.max(right, across);
      top = Math.min(top, down);
      bottom = down;
    }
  }
  const place = { left, top, width: right - left + 1, height: bottom - top + 1 };
  return dots > 0 ? { result: "changed", dots, place } : undefined;
}

function neverCameTwice(pictures: readonly Picture[]): boolean {
  const different = pictures.filter(
    (picture, index) =>
      !pictures.slice(0, index).some((earlier) => !findDifference(earlier, picture)),
  );
  return pictures.length > 1 && different.length === pictures.length;
}

function compare(before: readonly Picture[], after: Picture): Omit<Compared, "name"> {
  if (neverCameTwice(before)) {
    return { result: "moving", ...nothingToMeasure };
  }
  const differences = before.map((picture) => findDifference(picture, after));
  if (differences.includes(undefined)) {
    return { result: "same", ...nothingToMeasure };
  }
  const [nearest] = differences
    .filter((difference) => difference !== undefined)
    .toSorted(
      (a, b) => (a.dots ?? Number.POSITIVE_INFINITY) - (b.dots ?? Number.POSITIVE_INFINITY),
    );
  return nearest ?? { result: "new", ...nothingToMeasure };
}

function openFolder(folder: string): Map<string, Picture> {
  const names = readdirSync(folder).filter((name) => name.toLowerCase().endsWith(".png"));
  if (names.length === 0) {
    throw wrongRequest(`There are no PNG pictures in ${folder}.`);
  }
  return new Map(names.toSorted().map((name) => [name, openPicture(join(folder, name))]));
}

export function run({ before, after }: Given): ComparedImages {
  if (before.some((folder) => realpathSync(folder) === realpathSync(after))) {
    throw wrongRequest(`${after} is named before and after the change. Take the pictures again.`);
  }
  const earlier = before.map(openFolder);
  const later = openFolder(after);
  const names = new Set([...earlier, later].flatMap((folder) => [...folder.keys()]));
  const pictures = [...names].map((name): Compared => {
    const picture = later.get(name);
    const known = earlier.flatMap((folder) => folder.get(name) ?? []);
    return {
      name,
      ...(picture ? compare(known, picture) : { result: "gone", ...nothingToMeasure }),
    };
  });
  return {
    format: "compared-images",
    version: 1,
    same: pictures.every(({ result }) => result === "same"),
    pictures,
  };
}
