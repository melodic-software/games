import { basename, dirname, join } from "node:path";

import type { Report } from "../report.ts";
import {
  isCopy,
  isOfFormats,
  type Piece,
  type Repository,
  readText,
  scope,
  sharedPartIn,
  textFilesIn,
} from "../repository.ts";

const shareThroughLibrary =
  "Move the part both need to libraries/ and import it by its package name";

/** Libraries and tools stay apart: they meet only by the names of their packages. */
export function checkBorrowing(repository: Repository, report: Report): void {
  for (const owner of repository.pieces) {
    const paths = textFilesIn(repository, owner.folder);
    for (const path of paths.filter((one) => !isOfFormats(one))) {
      const text = readText(repository.root, path);
      checkPaths(repository, { owner, path, text }, report);
      checkCardsAskForPackages(repository, { owner, path, text }, report);
    }
  }
}

const manifests = ["package.json", "package-lock.json"];
const settingsOfServer = "vite.config.ts";
const scopedNameParts = 2;

interface File {
  readonly owner: Piece;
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
  for (const [, target = ""] of text.matchAll(/["'`(:=\s]((?:\.\/)?\.\.\/[^"'`)\s,]*)/g)) {
    const reached = join(dirname(path), target);
    const allowed =
      `${reached}/`.startsWith(`${owner.folder}/`) ||
      reached.endsWith(".schema.json") ||
      reached.startsWith(join(dirname(owner.folder), "schemas")) ||
      (linksParts && sharedPartIn(join(root, reached))) ||
      (opensCopy && isCopy(join(root, reached)));
    if (!allowed) {
      report.refuse(path, `reaches outside its own folder: ${target}`, instead(owner, reached));
    }
  }
}

function instead({ folder }: Piece, reached: string): string {
  const [, before = "", home = "", part] = /^(.*?)\b(libraries|tools)\/([^/]+)/.exec(reached) ?? [];
  if (!part) {
    return shareThroughLibrary;
  }
  return before === ""
    ? `Ask for the tool by its name in package.json, such as "${scope}${part}": "*"`
    : `Link the tool and import it by its name: npm install ${before}${home}/${part} --workspace ${folder}. See README.md`;
}
