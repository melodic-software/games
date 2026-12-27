import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Refusal } from "./http-error.ts";
import words from "./local-web-server.en.json" with { type: "json" };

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

interface JsonFolder {
  names(): Promise<string[]>;
  read(name: string): Promise<unknown>;
  write(name: string, content: unknown): Promise<void>;
  within(name: string): JsonFolder;
}

/** Keeps what a page sends, one JSON file for each name. The page may choose the name, and nothing else. */
export function jsonFolder(folder: string): JsonFolder {
  function placeOf(name: string): string {
    const composed = name.normalize("NFC");
    const objection = objectionTo(composed);
    if (objection) {
      throw new Refusal(objection);
    }
    return join(folder, composed);
  }
  const fileOf = (name: string): string => placeOf(name) + ending;

  return {
    within: (name) => jsonFolder(placeOf(name)),
    async names() {
      const files = await readdir(folder).catch(ifMissing([] as string[]));
      return files
        .filter((file) => file.endsWith(ending))
        .map((file) => file.slice(0, -ending.length))
        .filter((name) => !objectionTo(name))
        .toSorted();
    },
    async read(name) {
      const text = await readFile(fileOf(name), "utf8").catch(ifMissing(undefined));
      return text === undefined ? undefined : JSON.parse(text);
    },
    async write(name, content) {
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
