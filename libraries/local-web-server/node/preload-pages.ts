import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { LocalFile } from "./file-at.ts";
import type { Answer } from "./request-handler.ts";
import { homesOf, type Pages, pagesFrom } from "./static-files.ts";

const isLeftOut = (name: string): boolean => name.startsWith(".") || name === "node_modules";

async function filesBelow(folder: string, before: string): Promise<readonly string[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  const found = entries
    .filter(({ name }) => !isLeftOut(name))
    .map((entry) =>
      entry.isDirectory()
        ? filesBelow(join(folder, entry.name), `${before}${entry.name}/`)
        : [`${before}${entry.name}`],
    );
  return (await Promise.all(found)).flat();
}

/**
 * As pagesFrom(), but with all files as they are now. A page of a working copy stays whole, also when
 * the files are changed, moved or deleted while the server runs.
 */
export async function preloadPages(pages: Pages): Promise<Answer> {
  const answer = pagesFrom(pages);
  const names = await Promise.all(homesOf(pages).map(([home, before]) => filesBelow(home, before)));
  const loaded = new Map<string, () => Response>();
  async function load(name: string): Promise<void> {
    const found = await answer({ rest: name, query: new URLSearchParams(), sent: undefined });
    if (found instanceof LocalFile) {
      const { path, headers } = found;
      const content = new Uint8Array(await readFile(path));
      loaded.set(name, () => new Response(content, { headers }));
    } else if (found instanceof Response) {
      const { headers } = found;
      const content = await found.bytes();
      loaded.set(name, () => new Response(content, { headers }));
    }
  }
  await Promise.all(names.flat().map(load));
  return ({ rest }) => loaded.get(rest || pages.start)?.();
}
