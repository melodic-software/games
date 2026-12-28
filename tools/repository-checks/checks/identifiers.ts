import layout from "../layout.json" with { type: "json" };
import type { Report } from "../report.ts";
import {
  isOthersCode,
  lineOf,
  matches,
  type Repository,
  readText,
  wordsOf,
} from "../repository.ts";
import { nameOf, nodesIn } from "../syntax-tree.ts";
import { bannedWord } from "./layout.ts";

const givesName =
  /^(?:(?:Class|Function|TSEnum|TSInterface|TSTypeAlias)Declaration|TSDeclareFunction|VariableDeclarator)$/;

/** In shared code, a name in the code is held to the same rule as the name of a file. */
export function checkNamesInCode(
  repository: Pick<Repository, "files" | "root">,
  report: Report,
  { banRoleSuffixes = false }: { readonly banRoleSuffixes?: boolean } = {},
): void {
  const { files, root } = repository;
  const shared = files.filter(
    (path) =>
      matches(path, ["{libraries,tools}/**/*.ts"]) &&
      !matches(path, ["**/generated/**"]) &&
      !isOthersCode(path),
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
      if (banRoleSuffixes && layout.roleSuffixesBannedInNames.includes(suffix)) {
        report.refuse(
          `${path}:${lineOf(text, node.start)}`,
          `calls something ${name}, and "${suffix}" does not say what it is`,
          "Name it after the thing it holds or the one job it does",
        );
      }
    }
  }
}
