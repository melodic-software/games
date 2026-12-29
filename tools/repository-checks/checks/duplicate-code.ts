import { join, relative, sep } from "node:path";

import { getJscpdReport, type JscpdDuplicate, type JscpdFragment } from "jscpd";

import { type Copy, copiedLines } from "../open-projects/copied-lines.ts";
import { refuseNew, type Search } from "../open-projects/known-violations.ts";
import type { Report } from "../report.ts";
import { type CodeFiles, filesIn, house, readJson } from "../repository.ts";

const settings: { readonly path: string[] } = readJson(house, ".jscpd.json");

function* fragments(repository: CodeFiles, report: Report): Generator<Copy> {
  const folders = settings.path.filter((folder) => filesIn(repository, folder).length > 0);
  const pathOf = ({ name }: JscpdFragment) => relative(repository.root, name).replaceAll(sep, "/");
  const fragment = (one: JscpdFragment, other: JscpdFragment): Copy => ({
    path: pathOf(one),
    lines: Array.from({ length: one.end - one.start + 1 }, (_, at) => one.start + at),
    from: pathOf(other),
    start: other.start,
  });
  const pairs = findCopies(repository.root, folders, report);
  if (!pairs) {
    return;
  }
  for (const { firstFile, secondFile } of pairs) {
    if (firstFile.name === secondFile.name) {
      continue;
    }
    yield fragment(firstFile, secondFile);
    yield fragment(secondFile, firstFile);
  }
  yield* copiedLines(repository);
}

export function copiesOfCode(repository: CodeFiles, report: Report): Search {
  const files = Map.groupBy(fragments(repository, report), ({ path }) => path);
  const found = [...files].map(([path, copies]) => {
    const lines = new Set(copies.flatMap((copy) => copy.lines));
    const from = new Map<string, number>();
    for (const copy of copies) {
      from.set(copy.from, Math.min(copy.start, from.get(copy.from) ?? copy.start));
    }
    const sources = [...from].map(([name, start]) => `${name}:${start}`);
    return {
      path,
      line: lines.values().reduce((first, line) => Math.min(first, line)),
      amount: lines.size,
      what: `holds the same ${lines.size} lines as ${sources.join(", ")}`,
    };
  });
  return {
    check: "copiedLines",
    found,
    fix: "Keep them in one place, and use that from both. Between packages, export the code from one and import it in the other. A format points at the other one with $ref",
  };
}

export function checkCopies(repository: CodeFiles, report: Report): void {
  const before = report.problems.length;
  const copies = copiesOfCode(repository, report);
  if (report.problems.length === before) {
    refuseNew(repository, report, copies);
  }
}

function findCopies(root: string, folders: string[], report: Report): JscpdDuplicate[] | undefined {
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
    return undefined;
  }
}
