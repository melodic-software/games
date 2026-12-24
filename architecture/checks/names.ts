import type { Report } from "../report.ts";
import { isOthersCode, lineOf, matches, type Repository, readText } from "../repository.ts";
import { nameOf, nodesIn } from "../syntax.ts";
import { bannedWord } from "./layout.ts";

const givesName =
  /^(?:(?:Class|Function|TSEnum|TSInterface|TSTypeAlias)Declaration|TSDeclareFunction|VariableDeclarator)$/;

/** In shared code, a name in the code is held to the same rule as the name of a file. */
export function checkNamesInCode(repository: Repository, report: Report): void {
  const { files, root } = repository;
  const shared = files.filter(
    (path) =>
      matches(path, ["{architecture,capabilities}/**/*.ts"]) &&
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
    }
  }
}
