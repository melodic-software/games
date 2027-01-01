import { basename } from "node:path/posix";

import type { Report } from "../report.ts";
import {
  type HeldFiles,
  lineOf,
  matches,
  readText,
  selectedFiles,
  wordsOf,
} from "../repository.ts";
import { isBelowParentFolder, isVendored, optionsOf, parentFoldersOf } from "../settings.ts";
import { nameOf, nodesIn } from "../syntax-tree.ts";

const givesName =
  /^(?:(?:Class|Function|TSEnum|TSInterface|TSTypeAlias)Declaration|TSDeclareFunction|VariableDeclarator)$/;
const wordsThatJoinTwoJobs = ["and", "or"];

const wordIn = (name: string, forbidden: readonly string[]): string | undefined =>
  wordsOf(name).find((word) => forbidden.includes(word));

export function checkNaming(held: HeldFiles, report: Report): void {
  const options = optionsOf(held.settings, "naming");
  if (!options) {
    return;
  }
  const files = selectedFiles(held).filter(
    (path) => isBelowParentFolder(held.settings, path) && !isVendored(held.settings, path),
  );
  const parents = parentFoldersOf(held.settings);
  const leadsToModules = (path: string): boolean =>
    parents.some((parent) => `${parent}/`.startsWith(`${path}/`));
  const paths = files.flatMap(withFoldersAbove).filter((path) => !leadsToModules(path));
  checkNamesOfFiles(new Set(paths), options.forbiddenWords, report);
  checkNamesInCode({ root: held.root, files }, options.forbiddenSuffixes, report);
}

function withFoldersAbove(path: string): string[] {
  const names = path.split("/");
  return names.map((_name, index) => names.slice(0, index + 1).join("/"));
}

function checkNamesOfFiles(
  paths: ReadonlySet<string>,
  forbiddenWords: readonly string[],
  report: Report,
): void {
  for (const path of paths) {
    const word = wordIn(basename(path), forbiddenWords);
    if (word) {
      report.refuse(
        path,
        `has "${word}" in its name, which hides two jobs or none`,
        "Name it after the one thing it does",
      );
    }
  }
}

function checkNamesInCode(
  { root, files }: Pick<HeldFiles, "root" | "files">,
  forbiddenSuffixes: readonly string[],
  report: Report,
): void {
  const code = files.filter((path) => path.endsWith(".ts") && !matches(path, ["**/generated/**"]));
  for (const path of code) {
    const text = readText(root, path);
    for (const { node } of nodesIn(path, text).filter((place) => givesName.test(place.node.type))) {
      const name = nameOf(node["id"]);
      const where = `${path}:${lineOf(text, node.start)}`;
      const word = wordIn(name, wordsThatJoinTwoJobs);
      if (word) {
        report.refuse(
          where,
          `calls something ${name}, and "${word}" hides two jobs`,
          "Name it after the one thing it does, or make two of it",
        );
      }
      const suffix = wordsOf(name).filter(Boolean).at(-1) ?? "";
      if (forbiddenSuffixes.includes(suffix)) {
        report.refuse(
          where,
          `calls something ${name}, and "${suffix}" does not say what it is`,
          "Name it after the thing it holds or the one job it does",
        );
      }
    }
  }
}
