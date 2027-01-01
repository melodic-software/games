import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";

import schema from "./schemas/settings.schema.json" with { type: "json" };

export const settingsFile = "repository-checks.json";

/** What the checks hold one repository to. The schema says what each setting means. */
export interface Settings {
  readonly parts: readonly string[];
  readonly otherPackages: readonly string[];
  readonly rootFolders: readonly string[];
  readonly rootFiles: readonly string[];
  readonly foldersOfPackages: readonly string[];
  readonly checks?: readonly string[];
  readonly circlesIncludeDevDependencies: boolean;
  readonly wordsBannedInNames: readonly string[];
  readonly roleSuffixesBannedInNames: readonly string[];
  readonly foldersForCodeOthersWrote: readonly string[];
  readonly largestFileMegabytes: number;
}

export class WrongSettings extends Error {}

const wrong = (what: string, fix: string): string => `${settingsFile}: ${what}. Fix: ${fix}.`;

const fits = new Ajv2020({
  allErrors: true,
  strict: false,
  useDefaults: true,
  verbose: true,
}).compile<Settings>(schema);

function explain({ instancePath, keyword, params, data, message }: ErrorObject): string {
  const key = instancePath.slice(1);
  if (keyword === "additionalProperties") {
    const known = Object.keys(schema.properties).join(", ");
    return wrong(
      `"${params["additionalProperty"]}" is not a setting`,
      `Correct the name, or take it out. The settings are: ${known}`,
    );
  }
  if (keyword === "required") {
    const name: string = params["missingProperty"];
    const meanings: Record<string, { readonly description?: string }> = schema.properties;
    const meaning = meanings[name]?.description?.replace(/\.$/, "");
    return wrong(`"${name}" is missing`, `Add it. ${meaning}`);
  }
  if (keyword === "enum") {
    return wrong(
      `"${key}" is ${JSON.stringify(data)}, which is not known`,
      `Use one of: ${params["allowedValues"].join(", ")}`,
    );
  }
  return wrong(
    `"${key}" is ${JSON.stringify(data)}, and ${message}`,
    "Follow the description of this setting in schemas/settings.schema.json of the checks",
  );
}

function parse(root: string): unknown {
  const path = join(root, settingsFile);
  if (!existsSync(path)) {
    throw new WrongSettings(
      wrong(
        "The file is missing at the top of the repository",
        "Add it, as schemas/settings.schema.json of the checks describes",
      ),
    );
  }
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new WrongSettings(wrong(`It is not valid JSON: ${reason}`, "Correct the file"));
  }
}

const folderOfAll = (pattern: string): string => pattern.slice(0, -"/*".length);

/** The folders that hold parts, such as libraries. */
export const homesOf = ({ parts }: Pick<Settings, "parts">): string[] => parts.map(folderOfAll);

const namedFolders = (settings: Settings): (readonly [key: string, folder: string])[] => [
  ...homesOf(settings).map((folder) => ["parts", folder] as const),
  ...settings.otherPackages.map((pattern) => ["otherPackages", folderOfAll(pattern)] as const),
  ...settings.rootFolders.map((folder) => ["rootFolders", folder] as const),
];

/** Every folder that a setting names, once. */
export const foldersNamedIn = (settings: Settings): string[] => [
  ...new Set(namedFolders(settings).map(([, folder]) => folder)),
];

const isFolder = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Nothing is checked by settings that are wrong, because the checks would then quietly pass by what they should look at. */
export function readSettings(root: string): Settings {
  const settings = parse(root);
  if (!fits(settings)) {
    throw new WrongSettings((fits.errors ?? []).map(explain).join("\n"));
  }
  const missing = namedFolders(settings).filter(([, folder]) => !isFolder(join(root, folder)));
  if (missing.length > 0) {
    const problems = missing.map(([key, folder]) =>
      wrong(
        `"${key}" names ${folder}, which is not a folder here`,
        "Correct the name, or take it out",
      ),
    );
    throw new WrongSettings(problems.join("\n"));
  }
  return settings;
}

export const runs = ({ checks }: Settings, name: string): boolean => checks?.includes(name) ?? true;

export const isInHome = (settings: Settings, path: string): boolean =>
  homesOf(settings).some((home) => path.startsWith(`${home}/`));

/** The folder of the part that a path names or lies in, such as libraries/words. */
export function partOf(settings: Settings, path: string): string | undefined {
  const home = homesOf(settings).find((one) => path.startsWith(`${one}/`));
  const [name] = home === undefined ? [] : path.slice(home.length + 1).split("/");
  return name && `${home}/${name}`;
}

export const isFromOthers = ({ foldersForCodeOthersWrote }: Settings, path: string): boolean =>
  path.split("/").some((folder) => foldersForCodeOthersWrote.includes(folder));
