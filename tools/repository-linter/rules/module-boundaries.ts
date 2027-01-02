import { basename, dirname, join } from "node:path/posix";

import type { Report } from "../report.ts";
import {
  isOfFormats,
  type Repository,
  readText,
  scope,
  selectedTargets,
  type Target,
  textFilesIn,
} from "../repository.ts";
import { moduleOf, parentFoldersOf, type Settings } from "../settings.ts";

/** Libraries and tools stay apart: they meet only by the names of their packages. */
export function checkBorrowing(repository: Repository, report: Report): void {
  for (const owner of selectedTargets(repository)) {
    const paths = textFilesIn(repository, owner.folder);
    for (const path of paths.filter((one) => !isOfFormats(owner.module, one))) {
      const text = readText(repository.root, path);
      checkPaths(repository.settings, { owner, path, text }, report);
      checkCardsAskForPackages(repository, { owner, path, text }, report);
    }
  }
}

const scopedNameParts = 2;

interface File {
  readonly owner: Target;
  readonly path: string;
  readonly text: string;
}

function checkCardsAskForPackages(
  { packages }: Repository,
  { owner, path, text }: File,
  report: Report,
): void {
  const own = packages.find(({ folder }) => folder === owner.folder);
  const addresses = path.endsWith(".tool.json")
    ? text.matchAll(/"(adapters|extends)"\s*:\s*"([^."][^"]*)"/g)
    : [];
  for (const [, word = "", address = ""] of addresses) {
    const name = address.split("/").slice(0, scopedNameParts).join("/");
    if (!name.startsWith(scope) || own?.manifest["dependencies"]?.[name] === undefined) {
      report.refuse(
        path,
        `takes its ${word === "extends" ? "card" : word} from ${address}, which is no library or tool of ours that its package.json asks for`,
        `Keep it beside the card, or run: npm install ${name} --workspace ${owner.folder}`,
      );
    }
  }
}

function checkPaths(settings: Settings, file: File, report: Report): void {
  const { owner, path, text } = file;
  for (const [, target = ""] of text.matchAll(/["'`(:=\s]((?:\.\/)?\.\.\/[^"'`)\s,]*)/g)) {
    const reached = join(dirname(path), target);
    const allowed =
      `${reached}/`.startsWith(`${owner.folder}/`) ||
      reached.endsWith(".schema.json") ||
      reached.startsWith(join(dirname(owner.folder), "schemas"));
    if (!allowed) {
      report.refuse(path, `reaches outside its own folder: ${target}`, instead(settings, reached));
    }
  }
}

function instead(settings: Settings, reached: string): string {
  const module = moduleOf(settings, reached);
  return module
    ? `Ask for the tool by its name in package.json, such as "${scope}${basename(module)}": "*"`
    : `Move what both need to ${parentFoldersOf(settings)[0]}/ and import it by its package name`;
}
