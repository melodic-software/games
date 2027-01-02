import {
  closeSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  type Stats,
} from "node:fs";
import { basename, isAbsolute, join, matchesGlob, posix, relative } from "node:path";

import { type Outgoing, whatIsCheckedOut } from "./outgoing-commits.ts";
import type { Report } from "./report.ts";
import { askGit } from "./run.ts";
import { Selection } from "./selection.ts";
import { isVendored, moduleOf, readSettings, type Settings } from "./settings.ts";

export const house = realpathSync(join(import.meta.dirname, "../.."));
export const scope = "@melodic-software/";

interface ModuleManifest {
  readonly summary: string;
  readonly useWhen: string[];
  readonly provenBy?: string;
  readonly targets: Record<string, { readonly test?: string[]; readonly notTested?: string }>;
}

export interface Target {
  readonly folder: string;
  readonly module: string;
  /** "command" for a program, "typescript" for a library, else the language. */
  readonly host: string;
}

/** A target that npm knows by a name. */
export interface Package {
  readonly folder: string;
  readonly name: string;
  readonly manifest: Record<string, Record<string, string> | undefined>;
}

export interface Repository {
  readonly root: string;
  readonly settings: Settings;
  /** Every file Git holds or would add. */
  readonly files: string[];
  readonly modules: string[];
  /** https://docs.npmjs.com/cli/v11/configuring-npm/package-json#workspaces */
  readonly workspaces: string[];
  readonly targets: Target[];
  readonly packages: Package[];
  readonly outgoing: Outgoing;
  readonly selection: Selection;
}

export type CodeFiles = Pick<Repository, "root" | "files">;
export type HeldFiles = CodeFiles & Pick<Repository, "selection" | "settings">;

export const readText = (root: string, path: string): string =>
  readFileSync(join(root, path), "utf8");

export class InvalidJson extends Error {
  readonly path: string;

  constructor(path: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.path = path;
  }

  reportTo(report: Report): void {
    report.refuse(this.path, `is not valid JSON: ${this.message}`, "Correct the file");
  }
}

export function parseJson(path: string, text: string) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new InvalidJson(path, error);
  }
}
export const readJson = (root: string, path: string) => parseJson(path, readText(root, path));
export const readModuleManifest = (root: string, name: string): ModuleManifest =>
  readJson(root, `${name}/module.json`);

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

export function matches(path: string, patterns: readonly string[] = []): boolean {
  const shown = showHidden(path.toLowerCase());
  return patterns.some((pattern) => matchesGlob(shown, showHidden(pattern.toLowerCase())));
}

export const testFiles = ["**/*.{spec,test}.*", "**/{fixtures,test,test-support}/**"];
const outsideSource = [...testFiles, "**/fixture-*", "**/generated/**"];
export const isHandwritten = (
  settings: Pick<Settings, "vendorDirectories">,
  path: string,
): boolean => !isVendored(settings, path) && !matches(path, outsideSource);

export const wordsOf = (name: string): string[] =>
  name
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .split(/[^a-z]+/);

export const selectedFiles = ({ files, selection }: HeldFiles): string[] =>
  files.filter((path) => selection.includes(path));

export const selectedTargets = ({ targets, selection }: Repository): Target[] =>
  targets.filter(({ folder }) => selection.includesPartOf(folder));

export const filesIn = (repository: CodeFiles, folder: string): string[] =>
  repository.files.filter((path) => path.startsWith(`${folder}/`));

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

const notInIndex = ["--others", "--exclude-standard"];

export function listFiles(
  root: string,
  {
    isIndexOnly = false,
    statOf = (file) => lstatSync(file, { throwIfNoEntry: false }),
  }: {
    readonly isIndexOnly?: boolean;
    readonly statOf?: (file: string) => Pick<Stats, "isCharacterDevice"> | undefined;
  } = {},
): string[] {
  const others = isIndexOnly ? [] : notInIndex;
  return askGit(root, "ls-files", "-z", "--cached", "--deduplicate", ...others)
    .split("\0")
    .filter((path) => {
      if (path === "") {
        return false;
      }
      const stat = statOf(join(root, path));
      return stat !== undefined && !stat.isCharacterDevice();
    })
    .sort();
}

export const folderOfTheLinter = "tools/repository-linter";

export const isOfFormats = (module: string, path: string): boolean =>
  path.startsWith(`${module}/schemas/`);

function moduleHolding(settings: Settings, path: string): string | undefined {
  const module = moduleOf(settings, path);
  return module === path || module === folderOfTheLinter ? undefined : module;
}

function hostOf({ files, root }: CodeFiles, folder: string, module: string): string {
  const name = basename(folder);
  if (folder !== module) {
    return name;
  }
  const isLibrary =
    files.includes(`${folder}/module.json`) &&
    "typescript" in readModuleManifest(root, folder).targets;
  return isLibrary ? "typescript" : "command";
}

function targetFolderOf(
  { settings }: Pick<HeldFiles, "settings">,
  known: ReadonlySet<string>,
  path: string,
) {
  const module = moduleHolding(settings, path);
  if (module === undefined || isOfFormats(module, path)) {
    return [];
  }
  const [first = "", ...rest] = path.slice(module.length + 1).split("/");
  const isOfWhole = rest.length === 0 || settings.sourceSets.includes(first);
  if (isOfWhole && known.has(`${module}/package.json`)) {
    return [module];
  }
  return rest.length === 0 ? [] : [`${module}/${first}`];
}

function readTargets(held: Omit<HeldFiles, "selection">): Target[] {
  const { files, settings } = held;
  const known = new Set(files);
  const folders = new Set(files.flatMap((path) => targetFolderOf(held, known, path)));
  return [...folders].map((folder) => {
    const module = moduleOf(settings, folder) ?? folder;
    return { folder, module, host: hostOf(held, folder, module) };
  });
}

function readWorkspaces({ files, root }: CodeFiles): string[] {
  const { workspaces = [] } = files.includes("package.json") ? readJson(root, "package.json") : {};
  const patterns: string[] = Array.isArray(workspaces) ? workspaces : (workspaces.packages ?? []);
  return patterns
    .filter((pattern) => !pattern.startsWith("!"))
    .map((pattern) => posix.normalize(pattern));
}

export interface Opening {
  readonly outgoing?: Outgoing;
  readonly selection?: Selection;
  readonly settings?: Settings;
}

export function openRepository(
  root: string,
  {
    outgoing = whatIsCheckedOut(root),
    selection = Selection.everything,
    settings = readSettings(root),
  }: Opening = {},
): Repository {
  const files = listFiles(root, selection);
  const targets = readTargets({ root, files, settings });
  const packages = targets
    .filter(({ folder }) => files.includes(`${folder}/package.json`))
    .map(({ folder }) => {
      const manifest = readJson(root, `${folder}/package.json`);
      return { folder, name: String(manifest.name), manifest };
    });
  return {
    root,
    settings,
    workspaces: readWorkspaces({ files, root }),
    files,
    targets,
    packages,
    modules: [...new Set(files.flatMap((path) => moduleHolding(settings, path) ?? []))],
    outgoing,
    selection,
  };
}
