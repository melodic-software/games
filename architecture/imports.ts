import { dirname, join } from "node:path";

const imported =
  /(?:^|;)[^\S\n]*(?:import\s*|(?:import|export|\})[^"'\n]*\bfrom\s*)["']([^"'\n]+)["']|\b(?:import|require)\(\s*["']([^"'\n]+)["']/gm;
const endings = ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.js"];

export interface Import {
  readonly address: string;
  readonly index: number;
}

export const isCode = (path: string): boolean => /\.[cm]?[jt]sx?$/.test(path);

export const importsIn = (code: string): Import[] =>
  [...code.matchAll(imported)].map(({ index, 1: first, 2: second }) => ({
    address: first ?? second ?? "",
    index,
  }));

/** Which of these files each one imports by its path. */
export function linksBetween(
  files: readonly string[],
  read: (path: string) => string,
): Map<string, string[]> {
  const known = new Set(files);
  const find = (from: string, address: string): string[] => {
    const target = join(dirname(from), address);
    return endings.map((ending) => target + ending).filter((path) => known.has(path));
  };
  return new Map(
    files.map((path) => [
      path,
      importsIn(read(path)).flatMap(({ address }) =>
        address.startsWith(".") ? find(path, address).slice(0, 1) : [],
      ),
    ]),
  );
}
