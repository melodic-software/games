import { basename, dirname, join } from "node:path/posix";

import {
  filesIn,
  matches,
  type Repository,
  readJson,
  readText,
  selectedPieces,
} from "./repository.ts";
import { moduleOf } from "./settings.ts";

const marker = "// @generated from";
const importedType = /\{([^{}]*)\}\s*from "(\.\.?\/(?:[^"/]+\/)*generated\/([^"/]+)\.ts)"/g;
const exportedName = /^export (?=(?:type|interface) (\w+))/gm;

export const isSchema = (path: string): boolean => path.endsWith(".schema.json");

const codeIn = (repository: Repository): string[] =>
  (repository.selection.includesSome(isSchema) ? repository.pieces : selectedPieces(repository))
    .flatMap(({ folder }) => filesIn(repository, folder))
    .filter((path) => path.endsWith(".ts"));

function contractFor(contracts: string[], own: string, name: string): string | undefined {
  const named = contracts.filter((file) => matches(file, [`**/${name}.schema.json`]));
  return named.find((file) => file.startsWith(`${own}/`)) ?? named[0];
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
const exportOnly = (code: string, names: ReadonlySet<string>): string =>
  code.replace(exportedName, (found, name: string) => (names.has(name) ? found : ""));

async function layOut(code: string): Promise<string> {
  const { format } = await import("prettier");
  return format(code, {
    filepath: "schema.d.ts",
    bracketSpacing: true,
    objectWrap: "collapse",
    printWidth: 100,
    trailingComma: "all",
  });
}

interface WantedType {
  readonly contract: string;
  readonly names: ReadonlySet<string>;
  readonly importers: readonly string[];
}

/** A tool gets the type of a format by importing it from ./generated/<format>.ts. */
export function wantedTypes(repository: Repository): Map<string, WantedType> {
  const wanted = new Map<string, WantedType>();
  const schemas = repository.settings.modules.map((module) => `${module}/schemas/*.schema.json`);
  const contracts = repository.files.filter((file) => matches(file, schemas));
  for (const path of codeIn(repository)) {
    for (const [, list = "", address = "", name = ""] of readText(repository.root, path).matchAll(
      importedType,
    )) {
      const contract = contractFor(contracts, moduleOf(repository.settings, path) ?? path, name);
      if (contract) {
        const file = join(dirname(path), address);
        const { names = [], importers = [] } = wanted.get(file) ?? {};
        wanted.set(file, {
          contract,
          names: new Set([...names, ...namesIn(list)]),
          importers: [...importers, path],
        });
      }
    }
  }
  return wanted;
}

export const leadsToOtherSchemas = (schema: string): boolean => /"\$ref"\s*:\s*"[^#"]/.test(schema);

export function selectedTypes(
  { files, root, selection, settings }: Repository,
  wanted: ReadonlyMap<string, WantedType>,
): Map<string, WantedType> {
  const known = new Set(files);
  const isGone = (path: string): boolean => !known.has(path);
  const isSchemaGone = selection.includesSome((path) => isSchema(path) && isGone(path));
  const isOtherSchemaSelected = selection.includesSome(isSchema);
  const isSelected = ([file, { contract, importers }]: [string, WantedType]): boolean =>
    isSchemaGone ||
    [file, contract, ...importers].some((path) => selection.includes(path)) ||
    selection.includesSome(
      (path) => isGone(path) && moduleOf(settings, path) === moduleOf(settings, file),
    ) ||
    (isOtherSchemaSelected && leadsToOtherSchemas(readText(root, contract)));
  return new Map([...wanted].filter(isSelected));
}

function requireValidSchemas({ files, root }: Repository): void {
  for (const schema of files.filter(isSchema)) {
    readJson(root, schema);
  }
}

export async function contractTypes(
  repository: Repository,
  wanted: ReadonlyMap<string, WantedType> = wantedTypes(repository),
): Promise<Map<string, string>> {
  if (wanted.size === 0) {
    return new Map();
  }
  const { compileFromFile } = await import("json-schema-to-typescript");
  const types = [...wanted].map(async ([path, { contract, names }]) => {
    const code = await compileFromFile(join(repository.root, contract), {
      bannerComment: `${marker} ${contract} by npm run generate`,
      cwd: join(repository.root, dirname(contract)),
      $refOptions: { resolve: { http: false } },
      format: false,
      maxItems: 1,
    });
    return [path, await layOut(exportOnly(code, names))] as const;
  });
  try {
    return new Map(await Promise.all(types));
  } catch (error) {
    requireValidSchemas(repository);
    throw error;
  }
}

/** Types that were made once, and that nobody imports any more or whose format is gone. */
export const forgottenTypes = (
  repository: Repository,
  wanted: ReadonlyMap<string, WantedType>,
): string[] =>
  codeIn(repository).filter(
    (path) =>
      basename(dirname(path)) === "generated" &&
      !wanted.has(path) &&
      readText(repository.root, path).startsWith(marker),
  );
