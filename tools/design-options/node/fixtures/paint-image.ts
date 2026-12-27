import { crc32, deflateSync } from "node:zlib";

export type Color = readonly [number, number, number];

/** A picture file, painted pixel by pixel, so that a test knows every color in it. */
export function paintPicture(
  { width, height }: { readonly width: number; readonly height: number },
  colorAt: (across: number, down: number) => Color,
): Buffer {
  const piece = (kind: string, content: Buffer): Buffer => {
    const named = Buffer.concat([Buffer.from(kind), content]);
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(content.length);
    check.writeUInt32BE(crc32(named));
    return Buffer.concat([length, named, check]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const rows = Array.from({ length: height }, (_, down) =>
    Buffer.from([0, ...Array.from({ length: width }, (_, across) => colorAt(across, down)).flat()]),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    piece("IHDR", head),
    piece("IDAT", deflateSync(Buffer.concat(rows))),
    piece("IEND", Buffer.alloc(0)),
  ]);
}
