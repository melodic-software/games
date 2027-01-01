import type { Report } from "../report.ts";
import { type HeldFiles, lineOf, matches, readText, wordsOf } from "../repository.ts";
import { homesOf, isFromOthers } from "../settings.ts";
import { nameOf, nodesIn } from "../syntax-tree.ts";
import { bannedWord } from "./layout.ts";

const givesName =
  /^(?:(?:Class|Function|TSEnum|TSInterface|TSTypeAlias)Declaration|TSDeclareFunction|VariableDeclarator)$/;

/** In shared code, a name in the code is held to the same rule as the name of a file. */
export function checkNamesInCode({ files, root, settings }: HeldFiles, report: Report): void {
  const code = homesOf(settings).map((home) => `${home}/**/*.ts`);
  const shared = files.filter(
    (path) =>
      matches(path, code) && !matches(path, ["**/generated/**"]) && !isFromOthers(settings, path),
  );
  for (const path of shared) {
    const text = readText(root, path);
    for (const { node } of nodesIn(path, text)) {
      if (!givesName.test(node.type)) {
        continue;
      }
      const name = nameOf(node["id"]);
      const word = bannedWord(name, ["and", "or"]);
      if (word) {
        report.refuse(
          `${path}:${lineOf(text, node.start)}`,
          `calls something ${name}, and "${word}" hides two jobs`,
          "Name it after the one thing it does, or make two of it",
        );
      }
      const suffix = wordsOf(name).filter(Boolean).at(-1) ?? "";
      if (settings.roleSuffixesBannedInNames.includes(suffix)) {
        report.refuse(
          `${path}:${lineOf(text, node.start)}`,
          `calls something ${name}, and "${suffix}" does not say what it is`,
          "Name it after the thing it holds or the one job it does",
        );
      }
    }
  }
}
