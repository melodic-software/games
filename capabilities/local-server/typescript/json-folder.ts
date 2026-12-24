import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Refusal } from "./refusal.ts";
import words from "./words/en.json" with { type: "json" };

const ending = ".json";
const plainName = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u;
const mostCharacters = 60;

function objectionTo(name: string): string | undefined {
  if (!plainName.test(name)) {
    return words.badName;
  }
  return [...name].length > mostCharacters
    ? words.longName.replace("{most}", String(mostCharacters))
    : undefined;
}

/** Keeps what a page sends, one JSON file for each name. The page may choose the name, and nothing else. */
export function jsonFolder(folder: string) {
  function fileOf(name: string): string {
    const composed = name.normalize("NFC");
    const objection = objectionTo(composed);
    if (objection) {
      throw new Refusal(objection);
    }
    return join(folder, composed + ending);
  }

  return {
    async names(): Promise<string[]> {
      const files = await readdir(folder).catch(ifMissing([] as string[]));
      return files
        .filter((file) => file.endsWith(ending))
        .map((file) => file.slice(0, -ending.length))
        .filter((name) => !objectionTo(name))
        .toSorted();
    },
    async read(name: string): Promise<unknown> {
      const text = await readFile(fileOf(name), "utf8").catch(ifMissing(undefined));
      return text === undefined ? undefined : JSON.parse(text);
    },
    async write(name: string, content: unknown): Promise<void> {
      const file = fileOf(name);
      const text = JSON.stringify(content, null, 2);
      if (text === undefined) {
        throw new Refusal(words.nothingSent);
      }
      const half = join(folder, `${randomUUID()}.part`);
      await mkdir(folder, { recursive: true });
      await writeFile(half, `${text}\n`);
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
