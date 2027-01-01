import { inflateSync } from "node:zlib";

import type { Picture } from "./acceptance-pixels.ts";

const nearest = (left: number, up: number, corner: number): number => {
  const guess = left + up - corner;
  const [a, b, c] = [left, up, corner].map((one) => Math.abs(guess - one));
  if ((a ?? 0) <= (b ?? 0) && (a ?? 0) <= (c ?? 0)) {
    return left;
  }
  return (b ?? 0) <= (c ?? 0) ? up : corner;
};
const guesses = [
  () => 0,
  (left: number) => left,
  (_: number, up: number) => up,
  (left: number, up: number) => Math.floor((left + up) / 2),
  nearest,
];

function partsOf(png: Buffer): Buffer {
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") {
      parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
    }
  }
  return inflateSync(Buffer.concat(parts));
}
function unpacked(packed: Buffer, line: number, height: number, size: number): Uint8Array {
  const plain = new Uint8Array(line * height);
  const before = (at: number, isThere: boolean): number => (isThere ? (plain[at] ?? 0) : 0);
  for (let y = 0; y < height; y += 1) {
    const from = y * (line + 1);
    const guess = guesses[packed[from] ?? 0] ?? nearest;
    for (let x = 0; x < line; x += 1) {
      const at = y * line + x;
      const [hasLeft, hasUp] = [x >= size, y > 0];
      plain[at] =
        (packed[from + 1 + x] ?? 0) +
        guess(
          before(at - size, hasLeft),
          before(at - line, hasUp),
          before(at - line - size, hasLeft && hasUp),
        );
    }
  }
  return plain;
}

export function pictureIn(png: Buffer): Picture {
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const [depth, kind, , , woven] = png.subarray(24, 29);
  if (depth !== 8 || woven !== 0 || (kind !== 2 && kind !== 6)) {
    throw new Error(`A picture of kind ${kind} and depth ${depth} cannot be read.`);
  }
  const size = kind === 6 ? 4 : 3;
  const plain = unpacked(partsOf(png), width * size, height, size);
  const pixels = new Uint8Array(4 * width * height).fill(255);
  for (const [at, part] of plain.entries()) {
    pixels[4 * Math.floor(at / size) + (at % size)] = part;
  }
  return { width, height, data: pixels };
}
