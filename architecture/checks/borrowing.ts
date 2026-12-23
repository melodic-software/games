import { dirname, join } from "node:path";

import type { Report } from "../report.ts";
import { filesIn, isText, matches, type Repository, readText, scope } from "../repository.ts";

interface Owner {
  readonly folder: string;
  readonly isHome: boolean;
  readonly linksToolsFrom: string[];
}

/** Games, experiments and tools stay apart: they meet only through tools with a name. */
export function checkBorrowing(repository: Repository, report: Report): void {
  const owners: Owner[] = [
    ...repository.homes.map(({ folder, engine }) => ({
      folder,
      isHome: true,
      linksToolsFrom: engine?.linksToolsFrom ?? [],
    })),
    ...repository.pieces.map(({ folder }) => ({ folder, isHome: false, linksToolsFrom: [] })),
  ];
  for (const owner of owners) {
    const files = filesIn(repository, owner.folder).filter(
      (path) => !/\.(md|license)$/.test(path) && isText(repository.root, path),
    );
    for (const path of files) {
      const text = readText(repository.root, path);
      checkPaths(path, { owner, text }, report);
      checkMentions(repository, { owner, path, text }, report);
    }
  }
}

function checkPaths(
  path: string,
  { owner, text }: { owner: Owner; text: string },
  report: Report,
): void {
  const linksTools = matches(path.slice(owner.folder.length + 1), owner.linksToolsFrom);
  for (const [, target = ""] of text.matchAll(/["'`(:=\s]((?:\.\/)?\.\.\/[^"'`)\s,]*)/g)) {
    const reached = join(dirname(path), target);
    const allowed =
      `${reached}/`.startsWith(`${owner.folder}/`) ||
      reached.endsWith(".schema.json") ||
      (!owner.isHome && reached.startsWith(join(dirname(owner.folder), "contract"))) ||
      (linksTools && reached.startsWith("capabilities/"));
    if (!allowed) {
      report.refuse(
        path,
        `reaches outside its own folder: ${target}`,
        reached.startsWith("capabilities/")
          ? `Ask for the tool by its name in package.json, such as "${scope}${reached.split("/")[1]}": "*"`
          : "Copy what you need into this folder. When two games need it, move it to capabilities/",
      );
    }
  }
}

function checkMentions(
  repository: Repository,
  { owner, path, text }: { owner: Owner; path: string; text: string },
  report: Report,
): void {
  for (const { folder } of repository.homes) {
    if (folder !== owner.folder && text.includes(`${folder}/`)) {
      report.refuse(
        path,
        `uses ${folder}`,
        "Copy what you need. Every game and experiment must be free to change or disappear",
      );
    }
  }
}
