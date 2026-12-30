import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const usual = ["libraries/*", "tools/*"];

// Why: a repository already tells npm where its modules lie, so it need not say it twice.
export function moduleFolders(root: string): string {
  const manifest = join(root, "package.json");
  const { workspaces = [] }: { workspaces?: string[] | { packages?: string[] } } = existsSync(
    manifest,
  )
    ? JSON.parse(readFileSync(manifest, "utf8"))
    : {};
  const named = Array.isArray(workspaces) ? workspaces : (workspaces.packages ?? []);
  const wanted = named.filter((pattern) => !pattern.startsWith("!"));
  return `{${[...new Set([...usual, ...wanted])].join(",")}}`;
}
