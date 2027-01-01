import { dirname, join } from "node:path/posix";

import type { Package } from "./repository.ts";

const imported =
  /(?:^|;)[^\S\n]*(?:import\s*|(?:import|export|\})[^"'\n]*\bfrom\s*)["']([^"'\n]+)["']|\b(?:import|require)\(\s*["']([^"'\n]+)["']/gm;
const endings = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.js"];

export interface Import {
  readonly address: string;
  readonly index: number;
  /** The compiler takes `import type` out, so it loads no file. */
  readonly isTypeOnly: boolean;
}

const typeStatement =
  /(?:^|[;\n])[^\S\n]*(?:import|export)\s+type(?![\w$]|\s*(?:,|from\s*$))[^;"']*\bfrom\s*$/;

export const isCode = (path: string): boolean => /\.[cm]?[jt]sx?$/.test(path);

export const importsIn = (code: string): Import[] =>
  [...code.matchAll(imported)].map(({ index, 0: text, 1: first, 2: second }) => ({
    address: first ?? second ?? "",
    index,
    isTypeOnly: typeStatement.test(code.slice(0, index + text.search(/["']/))),
  }));

/** Which of these files each one loads by its path, or by a name such as "#rules.ts" from the "imports" of its package. */
export function linksBetween(
  files: readonly string[],
  read: (path: string) => string,
  packages: readonly Package[],
): Map<string, string[]> {
  const known = new Set(files);
  const targetOf = (from: string, address: string): string | undefined => {
    if (address.startsWith(".")) {
      return join(dirname(from), address);
    }
    const own = packages.find(({ folder }) => from.startsWith(`${folder}/`));
    const named = own?.manifest["imports"]?.[address];
    return own && named ? join(own.folder, named) : undefined;
  };
  const find = (from: string, address: string): string[] => {
    const target = targetOf(from, address);
    return endings.map((ending) => target + ending).filter((path) => known.has(path));
  };
  return new Map(
    files.map((path) => [
      path,
      importsIn(read(path)).flatMap(({ address, isTypeOnly }) =>
        /^[.#]/.test(address) && !isTypeOnly ? find(path, address).slice(0, 1) : [],
      ),
    ]),
  );
}
