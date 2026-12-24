import type { Report } from "../report.ts";
import { isOthersCode, lineOf, matches, type Repository, readText } from "../repository.ts";
import { bannedWord } from "./layout.ts";

const declared = /\b(?:class|const|enum|function|interface|let|type)\s+([A-Za-z_$][\w$]*)/g;
const notShared = ["**/generated/**", "architecture/engines/*/starter/**"];

/** In shared code, a name in the code is held to the same rule as the name of a file. */
export function checkNamesInCode(repository: Repository, report: Report): void {
  const { files, root } = repository;
  const shared = files.filter(
    (path) =>
      matches(path, ["{architecture,capabilities}/**/*.ts"]) &&
      !matches(path, notShared) &&
      !isOthersCode(path),
  );
  for (const path of shared) {
    const text = readText(root, path);
    for (const { index, 1: name = "" } of text.matchAll(declared)) {
      const word = bannedWord(name, ["and", "or"]);
      if (word) {
        report.refuse(
          `${path}:${lineOf(text, index)}`,
          `calls something ${name}, and "${word}" hides two jobs`,
          "Name it after the one thing it does, or make two of it",
        );
      }
    }
  }
}
