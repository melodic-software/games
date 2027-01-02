import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";

import { LocalFile } from "./file-at.ts";
import type { Answer } from "./request-handler.ts";
import { homesOf, type Pages, pagesFrom } from "./static-files.ts";

const isLeftOut = (name: string): boolean => name.startsWith(".") || name === "node_modules";

async function filesBelow(
  folder: string,
  before: string,
  above: readonly string[] = [],
): Promise<readonly string[]> {
  const home = await realpath(folder);
  const [root = home] = above;
  const isInside = `${home}${sep}`.startsWith(`${root}${sep}`);
  if (!isInside || above.includes(home)) {
    return [];
  }
  const names = (await readdir(home)).filter((name) => !isLeftOut(name));
  const found = names.map(async (name) => {
    const path = join(home, name);
    const entry = await stat(path).catch(() => undefined);
    if (entry?.isDirectory()) {
      return filesBelow(path, `${before}${name}/`, [...above, home]);
    }
    return entry?.isFile() ? [`${before}${name}`] : [];
  });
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
  function keepFailure(name: string, error: unknown): void {
    loaded.set(name, () => {
      throw error;
    });
  }
  await Promise.all(
    names.flat().map((name) => load(name).catch((error: unknown) => keepFailure(name, error))),
  );
  return ({ rest }) => loaded.get(rest || pages.start)?.();
}
