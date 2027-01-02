import type { Asked, FilePiece } from "../../core/wire.ts";

const usualMilliseconds = 3000;
const withFileMilliseconds = 30_000;
const withFile: readonly string[] = ["keep-file", "file-piece", "read-file", "picture"];

const slowestBytesPerMillisecond = 1000;

export function patienceFor(asked: Asked | FilePiece): number {
  const more = asked.type === "keep-file" ? asked.bytes / slowestBytesPerMillisecond : 0;
  return more + (withFile.includes(asked.type) ? withFileMilliseconds : usualMilliseconds);
}
