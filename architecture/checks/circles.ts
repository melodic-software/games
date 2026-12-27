import { isCode, linksBetween } from "../imports.ts";
import type { Report } from "../report.ts";
import { filesIn, isOthersCode, type Repository, readText } from "../repository.ts";

/** What needs itself, on any way round, cannot be changed or taken out alone. */
export function checkCircles(repository: Repository, report: Report): void {
  const { capabilities, files, root } = repository;
  const parts = new Map(capabilities.map((name) => [name, usedBy(repository, name)]));
  for (const circle of circlesIn(parts)) {
    report.refuse(
      `capabilities/${circle[0]}`,
      `needs itself: ${circle.join(" -> ")}`,
      "Move what both need into one of them, or into a third",
    );
  }
  const code = files.filter((path) => isCode(path) && !isOthersCode(path));
  for (const circle of circlesIn(linksBetween(code, (path) => readText(root, path)))) {
    report.refuse(
      circle[0] ?? "",
      `imports itself: ${circle.join(" -> ")}`,
      "Files that need each other are one file, or need a third that holds what both use",
    );
  }
}

function usedBy(repository: Repository, name: string): string[] {
  const asked = repository.packages
    .filter(({ folder }) => `${folder}/`.startsWith(`capabilities/${name}/`))
    .flatMap(({ manifest }) => Object.keys(manifest["dependencies"] ?? {}))
    .flatMap((wanted) => repository.packages.find((one) => one.name === wanted)?.folder ?? [])
    .map((folder) => folder.split("/")[1] ?? "");
  const contracts = filesIn(repository, `capabilities/${name}/contract`).flatMap((path) =>
    [...readText(repository.root, path).matchAll(/"\$ref": "\.\.\/\.\.\/([^/]+)\//g)].map(
      ([, other = ""]) => other,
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
