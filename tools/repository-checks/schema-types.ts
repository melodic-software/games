import { basename, dirname, join } from "node:path";

import { compileFromFile } from "json-schema-to-typescript";

import { filesIn, matches, packageFolderOf, type Repository, readText } from "./repository.ts";

const marker = "// @generated from";
const importedType = /\{([^{}]*)\}\s*from "(\.\.?\/(?:[^"/]+\/)*generated\/([^"/]+)\.ts)"/g;
const exportedName = /^export (?=(?:type|interface) (\w+))/gm;

const codeIn = (repository: Repository): string[] =>
  [...repository.pieces, ...repository.homes.filter(({ kind }) => kind === "experiment")]
    .flatMap(({ folder }) => filesIn(repository, folder))
    .filter((path) => path.endsWith(".ts"));

/** Two capabilities may use the same word, so the contract beside the code comes first. */
function contractFor({ files }: Repository, path: string, name: string): string | undefined {
  const own = packageFolderOf(path);
  const contracts = files.filter((file) =>
    matches(file, [`{experiments,libraries,tools}/*/schemas/${name}.schema.json`]),
  );
  return contracts.find((file) => file.startsWith(`${own}/`)) ?? contracts[0];
}

const namesIn = (list: string): string[] =>
  list
    .split(",")
    .map(
      (name) =>
        name
          .trim()
          .replace(/^type\s+/, "")
          .split(/\s+as\s+/)[0] ?? "",
    )
    .filter(Boolean);

/** The helper types of a format stay inside its file until somebody imports them. */
const exportOnly = (code: string, names: Set<string>): string =>
  code.replace(exportedName, (found, name: string) => (names.has(name) ? found : ""));

/** A tool gets the type of a format by importing it from ./generated/<format>.ts. */
export async function contractTypes(repository: Repository): Promise<Map<string, string>> {
  const wanted = new Map<string, { contract: string; names: Set<string> }>();
  for (const path of codeIn(repository)) {
    for (const [, list = "", address = "", name = ""] of readText(repository.root, path).matchAll(
      importedType,
    )) {
      const contract = contractFor(repository, path, name);
      if (contract) {
        const file = join(dirname(path), address);
        const names = wanted.get(file)?.names ?? new Set<string>();
        wanted.set(file, { contract, names: names.union(new Set(namesIn(list))) });
      }
    }
  }
  const types = [...wanted].map(
    async ([path, { contract, names }]) =>
      [
        path,
        exportOnly(
          await compileFromFile(join(repository.root, contract), {
            bannerComment: `${marker} ${contract} by npm run generate`,
            cwd: join(repository.root, dirname(contract)),
            $refOptions: { resolve: { http: false } },
            style: { printWidth: 100 },
          }),
          names,
        ),
      ] as const,
  );
  return new Map(await Promise.all(types));
}

/** Types that were made once, and that nobody imports any more or whose format is gone. */
export const forgottenTypes = (repository: Repository, current: Map<string, string>): string[] =>
  codeIn(repository).filter(
    (path) =>
      basename(dirname(path)) === "generated" &&
      !current.has(path) &&
      readText(repository.root, path).startsWith(marker),
  );
