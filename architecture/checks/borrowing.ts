import { basename, dirname, join } from "node:path";

import type { Report } from "../report.ts";
import {
  filesIn,
  isCopy,
  isText,
  matches,
  type Repository,
  readText,
  scope,
  sharedPartIn,
} from "../repository.ts";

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
      checkPaths(repository, { owner, path, text }, report);
      checkMentions(repository, { owner, path, text }, report);
    }
  }
}

const manifests = ["package.json", "package-lock.json"];
const settingsOfServer = "vite.config.ts";

interface File {
  readonly owner: Owner;
  readonly path: string;
  readonly text: string;
}

function checkPaths(
  { root, everyoneCanRead }: Repository,
  { owner, path, text }: File,
  report: Report,
): void {
  const linksParts = !everyoneCanRead && manifests.includes(basename(path));
  const opensCopy = !everyoneCanRead && basename(path) === settingsOfServer;
  const linksTools = matches(path.slice(owner.folder.length + 1), owner.linksToolsFrom);
  for (const [, target = ""] of text.matchAll(/["'`(:=\s]((?:\.\/)?\.\.\/[^"'`)\s,]*)/g)) {
    const reached = join(dirname(path), target);
    const allowed =
      `${reached}/`.startsWith(`${owner.folder}/`) ||
      reached.endsWith(".schema.json") ||
      (!owner.isHome && reached.startsWith(join(dirname(owner.folder), "contract"))) ||
      (linksTools && reached.startsWith("capabilities/")) ||
      (linksParts && sharedPartIn(join(root, reached))) ||
      (opensCopy && isCopy(join(root, reached)));
    if (!allowed) {
      report.refuse(path, `reaches outside its own folder: ${target}`, instead(owner, reached));
    }
  }
}

function instead({ folder }: Owner, reached: string): string {
  const [, before = "", part] = /^(.*?)\bcapabilities\/([^/]+)/.exec(reached) ?? [];
  if (!part) {
    return "Copy what you need into this folder. When two games need it, move it to capabilities/";
  }
  return before === ""
    ? `Ask for the tool by its name in package.json, such as "${scope}${part}": "*"`
    : `Link the tool and import it by its name: npm install ${before}capabilities/${part}/typescript --workspace ${folder}. See docs/public-or-private.md`;
}

function checkMentions(repository: Repository, { owner, path, text }: File, report: Report): void {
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
