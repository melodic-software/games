import { isCode, linksBetween } from "../imports.ts";
import { type LooseWord, looseWordsIn } from "../loose-words.ts";
import type { Report } from "../report.ts";
import {
  filesIn,
  isOthersCode,
  matches,
  type Piece,
  type Repository,
  readText,
} from "../repository.ts";

const usesPage =
  /\b(?:textContent|innerHTML|innerText|createElement|querySelector|getElementById|HTML\w*Element)\b/;
const notShown = ["**/generated/**", "**/fixtures/**", "**/example/**", "**/*.{spec,test}.*"];

/**
 * Every part is held to this, not only those that have a file of words already. What a command says to
 * whoever started it may stay in its code.
 */
export function checkWords(repository: Repository, report: Report): void {
  for (const piece of repository.pieces) {
    const words = `${piece.folder}/words/en.json`;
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
  const code = filesIn(repository, folder).filter(
    (path) => isCode(path) && !matches(path, notShown) && !isOthersCode(path),
  );
  const read = (path: string): string => readText(repository.root, path);
  const isLibrary = host !== "command";
  const onPage = filesReachedByPages(code, read);
  const isShown = (path: string, kind: LooseWord["kind"]): boolean =>
    kind === "sure"
      ? isLibrary || onPage.has(path)
      : onPage.has(path) && !(isLibrary && kind === "error");
  return code
    .filter((path) => isLibrary || onPage.has(path))
    .flatMap((path) =>
      looseWordsIn(path, read(path))
        .filter(({ kind }) => isShown(path, kind))
        .map(({ line, text }) => ({ path, line, text })),
    );
}

function filesReachedByPages(code: string[], read: (path: string) => string): Set<string> {
  const links = linksBetween(code, read);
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
