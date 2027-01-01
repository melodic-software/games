import { globSync } from "node:fs";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

import type { BrowserAdapter } from "./browser-adapter.ts";
import { keepRealMouseFree } from "./fake-pointer-lock.ts";

export type { BrowserAdapter } from "./browser-adapter.ts";

const folder = join(import.meta.dirname, "browsers");

/** Every browser that --browser knows as well, by the name of its file. */
export const browserNames = (): string[] =>
  globSync("*.ts", { cwd: folder })
    .map((file) => basename(file, ".ts"))
    .sort();

export const adapterNamed = (name: string): Promise<BrowserAdapter> =>
  import(pathToFileURL(join(folder, `${name}.ts`)).href);

/** For a program that drives a page by itself. No page in this browser can take the real mouse. */
export async function browserNamed(name: string): Promise<Omit<BrowserAdapter, "headed">> {
  if (!browserNames().includes(name)) {
    throw new Error(`There is no browser ${name}. Choose from: ${browserNames().join(", ")}.`);
  }
  const { headed: _visible, ...adapter } = await adapterNamed(name);
  return { ...adapter, open: async (cleanUp) => keepRealMouseFree(await adapter.open(cleanUp)) };
}

export async function browserForThisComputer(): Promise<string> {
  const chrome = await adapterNamed("windows-chrome");
  return chrome.whyNotHere?.() === undefined ? chrome.name : "local-chromium";
}
