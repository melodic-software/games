import type { Asked, FilePiece } from "../../core/wire.ts";

const usualMilliseconds = 3000;
const withFileMilliseconds = 30_000;
const withFile: readonly string[] = ["keep-file", "file-piece", "read-file", "picture"];

export const patienceFor = ({ type }: Asked | FilePiece): number =>
  withFile.includes(type) ? withFileMilliseconds : usualMilliseconds;
