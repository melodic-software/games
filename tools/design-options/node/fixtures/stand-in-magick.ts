import { mkdirSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";

import type { Size } from "@melodic-software/image-resizing";

/**
 * Where programs are looked for, with one at the end that hands pictures of this size on as they
 * are. It is used only on a computer without ImageMagick, where a blind round would not start.
 */
export function pathWithMagick(folder: string, { width, height }: Size): string {
  const programs = join(folder, "programs");
  mkdirSync(programs, { recursive: true });
  const program = `#!/bin/sh
case $1 in
  -version) ;;
  identify) echo "${width} ${height}" ;;
  *) cat ;;
esac
`;
  writeFileSync(join(programs, "magick"), program, { mode: 0o755 });
  return [process.env["PATH"], programs].join(delimiter);
}
