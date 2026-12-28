import { basename, dirname, join } from "node:path";

import type { Report } from "../report.ts";
import {
  isCopy,
  isOfFormats,
  matches,
  type Repository,
  readText,
  scope,
  sharedFolder,
  sharedPartIn,
  textFilesIn,
} from "../repository.ts";

interface Owner {
  readonly folder: string;
  readonly isHome: boolean;
  readonly linksToolsFrom: string[];
}

export const shareThroughLibrary =
  "Move the part both need to libraries/ and import it by its package name";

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
    const paths = textFilesIn(repository, owner.folder);
    for (const path of paths.filter((one) => owner.isHome || !isOfFormats(one))) {
      const text = readText(repository.root, path);
      checkPaths(repository, { owner, path, text }, report);
      checkCardsAskForPackages(repository, { owner, path, text }, report);
      checkMentions(repository, { owner, path, text }, report);
    }
  }
}

const manifests = ["package.json", "package-lock.json"];
const settingsOfServer = "vite.config.ts";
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

function checkPaths(repository: Repository, file: File, report: Report): void {
  const { root, everyoneCanRead } = repository;
  const { owner, path, text } = file;
  const linksParts = !everyoneCanRead && manifests.includes(basename(path));
  const opensCopy = !everyoneCanRead && basename(path) === settingsOfServer;
  const linksTools = matches(path.slice(owner.folder.length + 1), owner.linksToolsFrom);
  for (const [, target = ""] of text.matchAll(/["'`(:=\s]((?:\.\/)?\.\.\/[^"'`)\s,]*)/g)) {
    const reached = join(dirname(path), target);
    const allowed =
      `${reached}/`.startsWith(`${owner.folder}/`) ||
      reached.endsWith(".schema.json") ||
      (!owner.isHome && reached.startsWith(join(dirname(owner.folder), "schemas"))) ||
      (linksTools && sharedFolder.test(reached)) ||
      (linksParts && sharedPartIn(join(root, reached))) ||
      (opensCopy && isCopy(join(root, reached)));
    if (!allowed) {
      report.refuse(path, `reaches outside its own folder: ${target}`, instead(owner, reached));
    }
  }
}

function instead({ folder }: Owner, reached: string): string {
  const [, before = "", home = "", part] = /^(.*?)\b(libraries|tools)\/([^/]+)/.exec(reached) ?? [];
  if (!part) {
    return shareThroughLibrary;
  }
  return before === ""
    ? `Ask for the tool by its name in package.json, such as "${scope}${part}": "*"`
    : `Link the tool and import it by its name: npm install ${before}${home}/${part} --workspace ${folder}. See README.md`;
}

function checkMentions(repository: Repository, { owner, path, text }: File, report: Report): void {
  for (const { folder } of repository.homes) {
    if (folder !== owner.folder && text.includes(`${folder}/`)) {
      report.refuse(path, `uses ${folder}`, shareThroughLibrary);
    }
  }
}
