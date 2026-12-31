import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

import type { BrowserContext } from "playwright-core";

/** The storage state of Playwright. It writes the databases too, and leaves them out of its types. */
export type Snapshot = Exclude<Parameters<BrowserContext["setStorageState"]>[0], string>;
export type StorageOfSite = Snapshot["origins"][number] & { readonly indexedDB: readonly object[] };
/** A domain that has cookies, such as example.com, or a site that has storage, such as https://example.com. */
export type Place = string;

const ownerOnly = { folder: 0o700, file: 0o600 };
const marker = "nothing-forgotten-since";
const ending = /\.json(?:\.[\da-f-]{36})?$/;

export function folderOfPerson(env: NodeJS.ProcessEnv = process.env): string {
  const given = env["XDG_STATE_HOME"] ?? "";
  const state = isAbsolute(given) ? given : join(homedir(), ".local", "state");
  return join(state, "toolbox", "sign-ins");
}

export const isSite = (place: Place): boolean => place.includes("://");
const fileOf = (folder: string, place: Place): string =>
  join(folder, `${encodeURIComponent(place)}.json`);
const filesIn = (folder: string): string[] =>
  existsSync(folder) ? readdirSync(folder).filter((name) => ending.test(name)) : [];
const placeOf = (file: string): Place => decodeURIComponent(file.replace(ending, ""));

export const placesIn = (folder: string): Place[] =>
  filesIn(folder)
    .filter((name) => name.endsWith(".json"))
    .map(placeOf);

function parse(text: string): Snapshot | undefined {
  try {
    const { cookies, origins } = JSON.parse(text);
    return Array.isArray(cookies) && Array.isArray(origins) ? { cookies, origins } : undefined;
  } catch {
    return undefined;
  }
}

/** A damaged one is deleted, since nobody can sign in with it. */
export function readSnapshot(
  folder: string,
  place: Place,
  tell: (problem: string) => void,
): Snapshot | undefined {
  const file = fileOf(folder, place);
  if (!existsSync(file)) {
    return undefined;
  }
  const snapshot = parse(readFileSync(file, "utf8"));
  if (!snapshot) {
    rmSync(file, { force: true });
    tell("A kept sign-in was damaged and is gone. The person has to sign in there again.");
  }
  return snapshot;
}

const keepOutOfGit = (folder: string): void => writeFileSync(join(folder, ".gitignore"), "*\n");

/** It is another one after each forgetting, so that a window that was open before can tell. */
export function stampOf(folder: string): string | undefined {
  const found = statSync(join(folder, marker), { throwIfNoEntry: false });
  return found && `${found.ino} ${found.birthtimeMs}`;
}

export function openFolder(folder: string): string | undefined {
  if (mkdirSync(folder, { recursive: true, mode: ownerOnly.folder })) {
    keepOutOfGit(folder);
  }
  writeFileSync(join(folder, marker), "", { flag: "a", mode: ownerOnly.file });
  return stampOf(folder);
}

/** Replaces the one before it. Whoever is interrupted leaves that one. */
export function writeSnapshot(folder: string, place: Place, text: string): void {
  const file = fileOf(folder, place);
  const half = `${file}.${randomUUID()}`;
  writeFileSync(half, text, { mode: ownerOnly.file });
  renameSync(half, file);
}

/** Forgets one host with the names below it, or everything. */
export function forgetSnapshots(folder: string, host?: string): void {
  rmSync(join(folder, marker), { force: true });
  if (host === undefined) {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
    return;
  }
  for (const name of filesIn(folder)) {
    const place = placeOf(name);
    const own = isSite(place) ? new URL(place).hostname : place;
    if (`.${own}`.endsWith(`.${host}`)) {
      rmSync(join(folder, name), { force: true });
    }
  }
}
