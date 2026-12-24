import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, matchesGlob, relative, resolve } from "node:path";

import type { Engine } from "./engine.ts";
import layout from "./layout.json" with { type: "json" };
import { type Outgoing, whatIsCheckedOut } from "./outgoing.ts";
import { askGit } from "./run.ts";

export const house = realpathSync(join(import.meta.dirname, ".."));
export const scope = "@melodic-software/";

export interface Game {
  readonly title: string;
  readonly summary: string;
  readonly engine: string;
  readonly engineVersion?: string;
  readonly start: string[];
  readonly test?: string[];
  readonly places: { kind: string; name?: string }[];
  readonly mayBeSold: boolean;
  readonly largestFileMegabytes?: number;
}

/** A folder that holds one game, one experiment or one starter. */
export interface Home {
  readonly folder: string;
  readonly kind: "game" | "experiment" | "starter";
  readonly game: Game | undefined;
  readonly engine: Engine | undefined;
}

interface Capability {
  readonly summary: string;
  readonly useWhen: string[];
  readonly provenBy?: string;
  readonly pieces: Record<
    string,
    { readonly test?: string[]; readonly engineVersion?: string; readonly notTested?: string }
  >;
}

/** One part of a capability: its command, its library, or its add-on for one engine. */
export interface Piece {
  readonly folder: string;
  readonly capability: string;
  readonly host: string;
  readonly engine: Engine | undefined;
}

/** A game, an experiment or a piece that npm knows by a name. */
export interface Package {
  readonly folder: string;
  readonly name: string;
  readonly manifest: Record<string, Record<string, string> | undefined>;
}

export interface Repository {
  readonly root: string;
  /** Every file Git holds or would add. */
  readonly files: string[];
  readonly engines: Map<string, Engine>;
  readonly homes: Home[];
  readonly capabilities: string[];
  readonly pieces: Piece[];
  readonly packages: Package[];
  readonly everyoneCanRead: boolean;
  readonly outgoing: Outgoing;
}

export const readText = (root: string, path: string): string =>
  readFileSync(join(root, path), "utf8");
export const readJson = (root: string, path: string) => JSON.parse(readText(root, path));
export const readCapability = (root: string, name: string): Capability =>
  readJson(root, `capabilities/${name}/capability.json`);

const lengthOfStart = 8000;

/** Git decides the same way: a zero byte near the start means that a file is not text. */
export function isText(root: string, path: string): boolean {
  const start = Buffer.alloc(lengthOfStart);
  const file = openSync(join(root, path), "r");
  const length = readSync(file, start);
  closeSync(file);
  return !start.subarray(0, length).includes(0);
}

/** The same question for a file that was already read as latin1, where each byte is one letter. */
export const isBinary = (bytes: string): boolean => bytes.slice(0, lengthOfStart).includes("\0");

export const lineOf = (text: string, index: number): number =>
  text.slice(0, index).split("\n").length;

/** A star skips names that start with a dot, and hidden folders are where things get lost. */
const showHidden = (path: string): string => path.replace(/(^|\/)\.(?=[^./])/g, "$1%");

export const matches = (path: string, patterns: readonly string[] = []): boolean =>
  patterns.some((pattern) =>
    matchesGlob(showHidden(path.toLowerCase()), showHidden(pattern.toLowerCase())),
  );

export const isOthersCode = (path: string): boolean =>
  path.split("/").some((part) => layout.foldersForCodeOthersWrote.includes(part));

export const filesIn = (repository: Repository, folder: string): string[] =>
  repository.files.filter((path) => path.startsWith(`${folder}/`));

/** The patterns count from inside the folder. */
export const filesMatching = (
  repository: Repository,
  folder: string,
  patterns: readonly string[],
): string[] =>
  filesIn(repository, folder).filter((path) => matches(path.slice(folder.length + 1), patterns));

/** The code and data of a folder, which may name other files. */
export const textFilesIn = (repository: Repository, folder: string): string[] =>
  filesIn(repository, folder).filter(
    (path) => !/\.(md|license)$/.test(path) && isText(repository.root, path),
  );

export function isInside(folder: string, path: string): boolean {
  const place = relative(folder, path);
  return !place.startsWith("..") && !isAbsolute(place);
}

/** Whoever asks for the folder also removes it. */
export function makeScratchFolder(root: string, prefix: string): string {
  const scratch = join(root, ".work");
  mkdirSync(scratch, { recursive: true });
  return mkdtempSync(join(scratch, prefix));
}

/** This repository and every copy of it are public. Any other one is taken for somebody's private repository. */
export function isPublic(root: string): boolean {
  return isInside(house, realpathSync(root)) || isCopy(root);
}

export const isCopy = (root: string): boolean => existsSync(join(root, "architecture/check.ts"));

/** Which shared part lies in this folder, when a private repository asks for it by its path in a copy of this one. */
export function sharedPartIn(folder: string): { name: string; host: string } | undefined {
  const copy = resolve(folder, "../../..");
  const isPart =
    basename(resolve(folder, "../..")) === "capabilities" &&
    isCopy(copy) &&
    existsSync(join(folder, "package.json"));
  return isPart
    ? { name: readJson(folder, "package.json").name, host: basename(folder) }
    : undefined;
}

export function listFiles(root: string): string[] {
  const options = ["-z", "--cached", "--others", "--exclude-standard", "--deduplicate"];
  return askGit(root, "ls-files", ...options)
    .split("\0")
    .filter((path) => path !== "" && lstatSync(join(root, path), { throwIfNoEntry: false }))
    .sort();
}

export function readEngines(): Map<string, Engine> {
  const folder = join(house, "architecture/engines");
  const names = readdirSync(folder).filter((name) => existsSync(join(folder, name, "engine.json")));
  return new Map(names.map((name) => [name, readJson(folder, `${name}/engine.json`)]));
}

export const homeFolders = {
  game: /^games\/[^/]+(?=\/)/,
  experiment: /^experiments\/[^/]+(?=\/)/,
  starter: /^architecture\/engines\/[^/]+\/starter(?=\/)/,
};
const pieceFolder = /^capabilities\/[^/]+\/(?!contract\/)[^/]+(?=\/)/;

const foldersThatMatch = (files: string[], pattern: RegExp): string[] => [
  ...new Set(files.flatMap((path) => pattern.exec(path)?.[0] ?? [])),
];

function readHomes(root: string, files: string[], engines: Map<string, Engine>): Home[] {
  const kinds = ["game", "experiment", "starter"] as const;
  return kinds.flatMap((kind) =>
    foldersThatMatch(files, homeFolders[kind]).map((folder): Home => {
      const manifest = `${folder}/game.json`;
      const game: Game | undefined = files.includes(manifest)
        ? readJson(root, manifest)
        : undefined;
      return { folder, kind, game, engine: engines.get(game?.engine ?? "") };
    }),
  );
}

export function openRepository(root: string, outgoing = whatIsCheckedOut(root)): Repository {
  const files = listFiles(root);
  const engines = readEngines();
  const homes = readHomes(root, files, engines);
  const pieces = foldersThatMatch(files, pieceFolder).map((folder) => ({
    folder,
    capability: basename(dirname(folder)),
    host: basename(folder),
    engine: engines.get(basename(folder)),
  }));
  const packages = [...homes, ...pieces]
    .filter(({ folder }) => files.includes(`${folder}/package.json`))
    .map(({ folder }) => {
      const manifest = readJson(root, `${folder}/package.json`);
      return { folder, name: String(manifest.name), manifest };
    });
  return {
    root,
    files,
    engines,
    homes,
    pieces,
    packages,
    capabilities: foldersThatMatch(files, /^capabilities\/[^/]+(?=\/)/).map((path) =>
      basename(path),
    ),
    everyoneCanRead: isPublic(root),
    outgoing,
  };
}
