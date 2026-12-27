import { join, relative } from "node:path";

import { getJscpdReport, type JscpdDuplicate, type JscpdFragment } from "jscpd";

import type { Report } from "../report.ts";
import { filesIn, house, type Repository, readJson } from "../repository.ts";

const settings: { readonly path: string[] } = readJson(house, ".jscpd.json");

/**
 * Looks only where tools and checks live. A game or an experiment copies what it needs on purpose.
 * The settings of this repository count for a private one too, so it cannot switch this off.
 */
export function checkCopies(repository: Repository, report: Report): void {
  const folders = settings.path.filter((folder) => filesIn(repository, folder).length > 0);
  const place = ({ name, start }: JscpdFragment): string =>
    `${relative(repository.root, name)}:${start}`;
  for (const { firstFile, secondFile, lines } of findCopies(repository.root, folders, report)) {
    report.refuse(
      place(firstFile),
      `holds the same ${lines} lines as ${place(secondFile)}, so a correction in one would be missing in the other`,
      "Keep them in one place, and use that from both. Between two tools, one offers them through its door and the other asks for it by name in package.json. A format points at the other one with $ref",
    );
  }
}

function findCopies(root: string, folders: string[], report: Report): JscpdDuplicate[] {
  if (folders.length === 0) {
    return [];
  }
  const words = ["--config", join(house, ".jscpd.json"), "--absolute", ...folders];
  try {
    return getJscpdReport(words, { cwd: root }).duplicates;
  } catch (error) {
    const reason = String(error instanceof Error ? error.message : error);
    report.refuse(
      "Copied code",
      `could not be looked for, because jscpd failed: ${reason.trim().split("\n").at(-1)}`,
      "Correct what it names. In a fresh copy, run npm install first",
    );
    return [];
  }
}
