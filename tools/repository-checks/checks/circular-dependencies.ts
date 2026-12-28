import { dirname, join } from "node:path";

import { isCode, linksBetween } from "../imports.ts";
import type { Report } from "../report.ts";
import { type CodeFiles, filesIn, isOthersCode, type Repository, readText } from "../repository.ts";

type Dependencies = CodeFiles & Pick<Repository, "capabilities" | "packages">;

/** What needs itself, on any way round, cannot be changed or taken out alone. */
export function checkCircles(
  repository: Dependencies,
  report: Report,
  { includeDevDependencies = false }: { readonly includeDevDependencies?: boolean } = {},
): void {
  const { capabilities, files, packages, root } = repository;
  const kinds = includeDevDependencies ? ["dependencies", "devDependencies"] : ["dependencies"];
  const parts = new Map(capabilities.map((name) => [name, usedBy(repository, name, kinds)]));
  for (const circle of circlesIn(parts)) {
    report.refuse(
      circle[0] ?? "",
      `needs itself: ${circle.join(" -> ")}`,
      "Move what both need into one of them, or into a third",
    );
  }
  const code = files.filter((path) => isCode(path) && !isOthersCode(path));
  const links = linksBetween(code, (path) => readText(root, path), packages);
  for (const circle of circlesIn(links)) {
    report.refuse(
      circle[0] ?? "",
      `imports itself: ${circle.join(" -> ")}`,
      "Files that need each other are one file, or need a third that holds what both use",
    );
  }
}

const moduleOf = (path: string): string => path.split("/").slice(0, 2).join("/");

function usedBy(repository: Dependencies, name: string, kinds: readonly string[]): string[] {
  const asked = repository.packages
    .filter(({ folder }) => `${folder}/`.startsWith(`${name}/`))
    .flatMap(({ manifest }) => kinds.flatMap((kind) => Object.keys(manifest[kind] ?? {})))
    .flatMap((wanted) => repository.packages.find((one) => one.name === wanted)?.folder ?? [])
    .map(moduleOf);
  const contracts = filesIn(repository, `${name}/schemas`).flatMap((path) =>
    [...readText(repository.root, path).matchAll(/"\$ref": "(\.\.\/[^"#]+)/g)].map(
      ([, other = ""]) => moduleOf(join(dirname(path), other)),
    ),
  );
  return [...new Set([...asked, ...contracts])].filter((other) => other !== name);
}

function circlesIn(uses: ReadonlyMap<string, readonly string[]>): string[][] {
  const circles: string[][] = [];
  const done = new Set<string>();
  const follow = (path: string[]): void => {
    const name = path.at(-1) ?? "";
    for (const next of uses.get(name) ?? []) {
      if (path.includes(next)) {
        circles.push([...path.slice(path.indexOf(next)), next]);
      } else if (!done.has(next)) {
        follow([...path, next]);
      }
    }
    done.add(name);
  };
  for (const name of uses.keys()) {
    if (!done.has(name)) {
      follow([name]);
    }
  }
  return circles;
}
