import { dirname, join } from "node:path";

import type { Report } from "../report.ts";
import { isOfFormats, type Repository, readText, scope, textFilesIn } from "../repository.ts";

interface Owner {
  readonly folder: string;
  readonly isHome: boolean;
}

export const shareThroughLibrary =
  "Move the part both need to libraries/ and import it by its package name";

/** Games, experiments and tools stay apart: they meet only through tools with a name. */
export function checkBorrowing(repository: Repository, report: Report): void {
  const owners: Owner[] = [
    ...repository.homes.map(({ folder }) => ({ folder, isHome: true })),
    ...repository.pieces.map(({ folder }) => ({ folder, isHome: false })),
  ];
  for (const owner of owners) {
    const paths = textFilesIn(repository, owner.folder);
    for (const path of paths.filter((one) => owner.isHome || !isOfFormats(one))) {
      const text = readText(repository.root, path);
      checkPaths({ owner, path, text }, report);
      checkCardsAskForPackages(repository, { owner, path, text }, report);
      checkMentions(repository, { owner, path, text }, report);
    }
  }
}

const scopedNameParts = 2;

interface File {
  readonly owner: Owner;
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

function checkPaths(file: File, report: Report): void {
  const { owner, path, text } = file;
  for (const [, target = ""] of text.matchAll(/["'`(:=\s]((?:\.\/)?\.\.\/[^"'`)\s,]*)/g)) {
    const reached = join(dirname(path), target);
    const allowed =
      `${reached}/`.startsWith(`${owner.folder}/`) ||
      reached.endsWith(".schema.json") ||
      (!owner.isHome && reached.startsWith(join(dirname(owner.folder), "schemas")));
    if (!allowed) {
      report.refuse(path, `reaches outside its own folder: ${target}`, instead(reached));
    }
  }
}

function instead(reached: string): string {
  const [, part] = /^(?:libraries|tools)\/([^/]+)/.exec(reached) ?? [];
  return part
    ? `Ask for the tool by its name in package.json, such as "${scope}${part}": "*"`
    : shareThroughLibrary;
}

function checkMentions(repository: Repository, { owner, path, text }: File, report: Report): void {
  for (const { folder } of repository.homes) {
    if (folder !== owner.folder && text.includes(`${folder}/`)) {
      report.refuse(path, `uses ${folder}`, shareThroughLibrary);
    }
  }
}
