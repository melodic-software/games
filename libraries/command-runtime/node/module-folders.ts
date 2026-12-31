import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface Manifest {
  readonly workspaces?: readonly string[] | { readonly packages?: readonly string[] };
  readonly repository?: string | { readonly url?: string };
}

const usual = ["libraries/*", "tools/*"];

function manifestOf(root: string): Manifest {
  const file = join(root, "package.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
}

export function moduleFolders(root: string): string {
  const { workspaces = [] } = manifestOf(root);
  const named = "packages" in workspaces ? (workspaces.packages ?? []) : workspaces;
  const wanted = (named as readonly string[]).filter((pattern) => !pattern.startsWith("!"));
  return `{${[...new Set([...usual, ...wanted])].join(",")}}`;
}

export function webAddressOf(root: string): string | undefined {
  const { repository = "" } = manifestOf(root);
  const place = typeof repository === "string" ? repository : (repository.url ?? "");
  const [, name] =
    /^(?:github:|.*github\.com[/:])?([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(place) ?? [];
  return name && `https://raw.githubusercontent.com/${name}/main/`;
}
