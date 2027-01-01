import { dirname, join } from "node:path/posix";

import { isCode, linksFrom } from "../imports.ts";
import type { Report } from "../report.ts";
import {
  filesIn,
  type HeldFiles,
  type Repository,
  readText,
  selectedFiles,
} from "../repository.ts";
import { isVendored, moduleOf } from "../settings.ts";

const kinds = ["dependencies", "devDependencies"];

type Dependencies = HeldFiles & Pick<Repository, "modules" | "packages">;

/** What needs itself, on any way round, cannot be changed or taken out alone. */
export function checkCircles(repository: Dependencies, report: Report): void {
  const { modules, files, packages, root, selection, settings } = repository;
  for (const circle of circlesFrom(modules, (name) => usedBy(repository, name))) {
    report.refuse(
      circle[0] ?? "",
      `needs itself: ${circle.join(" -> ")}`,
      "Move what both need into one of them, or into a third",
    );
  }
  const isOwnCode = (path: string): boolean => isCode(path) && !isVendored(settings, path);
  const code = files.filter(isOwnCode);
  const known = new Set(code);
  const mayLeadElsewhere = selection.includesSome(
    (path) => path.endsWith("package.json") || (isOwnCode(path) && !known.has(path)),
  );
  const starts = mayLeadElsewhere ? code : selectedFiles(repository).filter(isOwnCode);
  const linksOf = linksFrom(code, (path) => readText(root, path), packages);
  for (const circle of circlesFrom(starts, linksOf)) {
    report.refuse(
      circle[0] ?? "",
      `imports itself: ${circle.join(" -> ")}`,
      "Files that need each other are one file, or need a third that holds what both use",
    );
  }
}

function usedBy(repository: Dependencies, name: string): string[] {
  const moduleAt = (path: string): string => moduleOf(repository.settings, path) ?? path;
  const asked = repository.packages
    .filter(({ folder }) => `${folder}/`.startsWith(`${name}/`))
    .flatMap(({ manifest }) => kinds.flatMap((kind) => Object.keys(manifest[kind] ?? {})))
    .flatMap((wanted) => repository.packages.find((one) => one.name === wanted)?.folder ?? [])
    .map(moduleAt);
  const contracts = filesIn(repository, `${name}/schemas`).flatMap((path) =>
    [...readText(repository.root, path).matchAll(/"\$ref": "(\.\.\/[^"#]+)/g)].map(
      ([, other = ""]) => moduleAt(join(dirname(path), other)),
    ),
  );
  return [...new Set([...asked, ...contracts])].filter((other) => other !== name);
}

function closedFromFirst(names: readonly string[]): string[] {
  const first = names.indexOf(names.toSorted()[0] ?? "");
  return [...names.slice(first), ...names.slice(0, first + 1)];
}

function circlesFrom(
  starts: readonly string[],
  usesOf: (name: string) => readonly string[],
): string[][] {
  const circles: string[][] = [];
  const done = new Set<string>();
  const follow = (path: string[]): void => {
    const name = path.at(-1) ?? "";
    for (const next of usesOf(name)) {
      if (path.includes(next)) {
        circles.push(closedFromFirst(path.slice(path.indexOf(next))));
      } else if (!done.has(next)) {
        follow([...path, next]);
      }
    }
    done.add(name);
  };
  for (const name of starts) {
    if (!done.has(name)) {
      follow([name]);
    }
  }
  return circles;
}
