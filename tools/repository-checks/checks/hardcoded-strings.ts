import { basename } from "node:path/posix";

import { type LooseWord, looseWordsIn, looseWordsInPage } from "../hardcoded-strings.ts";
import { isCode, linksBetween } from "../imports.ts";
import type { Report } from "../report.ts";
import {
  filesIn,
  matches,
  type Piece,
  type Repository,
  readText,
  testFiles,
} from "../repository.ts";
import { isFromOthers } from "../settings.ts";

const usesPage =
  /\b(?:textContent|innerHTML|innerText|createElement|querySelector|getElementById|HTML\w*Element)\b/;
const isPage = (path: string): boolean => /\.html?$/.test(path);
const notShown = [...testFiles, "**/{example,examples}/**"];

/**
 * Every part is held to this, not only those that have a file of words already. What a command says to
 * whoever started it may stay in its code.
 */
export function checkWords(repository: Repository, report: Report): void {
  for (const piece of repository.pieces) {
    const words = `a file of its own, such as ${piece.folder}/browser/${basename(piece.capability)}.en.json`;
    for (const { path, line, text } of looseWords(repository, piece)) {
      report.refuse(
        `${path}:${line}`,
        `says "${text}" to people, in the code`,
        `Move the text to ${words}, and ask for it by an id`,
      );
    }
  }
}

function looseWords(repository: Repository, { folder, host }: Piece) {
  const files = filesIn(repository, folder).filter(
    (path) => !matches(path, notShown) && !isFromOthers(repository.settings, path),
  );
  const code = files.filter(isCode);
  const read = (path: string): string => readText(repository.root, path);
  const isLibrary = host !== "command";
  const onPage = filesReachedByPages(repository, code, read);
  const isShown = (path: string, kind: LooseWord["kind"]): boolean =>
    kind === "sure"
      ? isLibrary || onPage.has(path)
      : onPage.has(path) && !(isLibrary && kind === "error");
  const inPages = files
    .filter(isPage)
    .flatMap((path) => looseWordsInPage(read(path)).map((word) => ({ path, ...word })));
  const inCode = code
    .flatMap((path) => looseWordsIn(path, read(path)).map((word) => ({ path, ...word })))
    .filter(({ path, kind }) => isShown(path, kind));
  return [...inPages, ...inCode];
}

function filesReachedByPages(
  { packages }: Repository,
  code: string[],
  read: (path: string) => string,
): Set<string> {
  const links = linksBetween(code, read, packages);
  const found = new Set<string>();
  const follow = (path: string): void => {
    if (!found.has(path)) {
      found.add(path);
      links.get(path)?.forEach(follow);
    }
  };
  code.filter((path) => usesPage.test(read(path))).forEach(follow);
  return found;
}
