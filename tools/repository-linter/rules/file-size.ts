import { statSync } from "node:fs";
import { join } from "node:path/posix";

import type { Report } from "../report.ts";
import type { HeldFiles } from "../repository.ts";
import { optionsOf, type Settings } from "../settings.ts";

const bytesPerMegabyte = 1_000_000;

export function whatIsTooLarge(settings: Settings, bytes: number): string | undefined {
  const limit = optionsOf(settings, "file-size")?.maxMegabytes ?? Number.POSITIVE_INFINITY;
  const megabytes = bytes / bytesPerMegabyte;
  return megabytes > limit
    ? `is ${megabytes.toFixed(1)} MB, and the limit is ${limit} MB`
    : undefined;
}

export function checkFileSize({ root, files, settings }: HeldFiles, report: Report): void {
  for (const path of files) {
    const what = whatIsTooLarge(settings, statSync(join(root, path)).size);
    if (what) {
      report.refuse(path, `${what}. Git keeps every version of it for good`, "Make it smaller");
    }
  }
}
