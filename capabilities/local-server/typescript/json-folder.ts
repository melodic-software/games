import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Refusal } from "./refusal.ts";
import words from "./words/en.json" with { type: "json" };

const ending = ".json";
const plainName = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u;

/** Keeps what a page sends, one JSON file for each name. The page may choose the name, and nothing else. */
export function jsonFolder(folder: string) {
  function fileOf(name: string): string {
    if (!plainName.test(name)) {
      throw new Refusal(words.badName);
    }
    return join(folder, name + ending);
  }

  return {
    async names(): Promise<string[]> {
      const files = await readdir(folder).catch(ifMissing([] as string[]));
      return files
        .filter((file) => file.endsWith(ending))
        .map((file) => file.slice(0, -ending.length))
        .filter((name) => plainName.test(name))
        .toSorted();
    },
    async read(name: string): Promise<unknown> {
      const text = await readFile(fileOf(name), "utf8").catch(ifMissing(undefined));
      return text === undefined ? undefined : JSON.parse(text);
    },
    async write(name: string, content: unknown): Promise<void> {
      const file = fileOf(name);
      const half = join(folder, `${randomUUID()}.part`);
      await mkdir(folder, { recursive: true });
      await writeFile(half, `${JSON.stringify(content, null, 2)}\n`);
      await rename(half, file);
    },
  };
}

const ifMissing =
  <Other>(instead: Other) =>
  (error: NodeJS.ErrnoException): Other => {
    if (error.code === "ENOENT") {
      return instead;
    }
    throw error;
  };
