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

// Why: a repository already tells npm where its modules lie, so it need not say it twice.
export function moduleFolders(root: string): string {
  const { workspaces = [] } = manifestOf(root);
  const named = "packages" in workspaces ? (workspaces.packages ?? []) : workspaces;
  const wanted = (named as readonly string[]).filter((pattern) => !pattern.startsWith("!"));
  return `{${[...new Set([...usual, ...wanted])].join(",")}}`;
}

// Why: a schema may name another one by its web address, but the copy that is checked out counts.
export function webAddressOf(root: string): string | undefined {
  const { repository = "" } = manifestOf(root);
  const place = typeof repository === "string" ? repository : (repository.url ?? "");
  const [, name] =
    /^(?:github:|.*github\.com[/:])?([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(place) ?? [];
  return name && `https://raw.githubusercontent.com/${name}/main/`;
}
