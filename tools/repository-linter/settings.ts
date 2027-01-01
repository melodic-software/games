import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";

import schema from "./schemas/settings.schema.json" with { type: "json" };

export const settingsFile = "repository-linter.json";

export type RuleName = keyof typeof schema.properties.rules.properties;

interface RuleOptions {
  readonly "file-size": { readonly maxMegabytes: number };
  readonly naming: {
    readonly forbiddenWords: readonly string[];
    readonly forbiddenSuffixes: readonly string[];
  };
}

type RulesWithOptions = {
  readonly [Name in keyof RuleOptions]: "off" | RuleOptions[Name];
};
type RuleSettings = RulesWithOptions & {
  readonly [Name in Exclude<RuleName, keyof RuleOptions>]?: "off";
};

export interface Settings {
  readonly modules: readonly string[];
  readonly sourceSets: readonly string[];
  readonly vendorDirectories: readonly string[];
  readonly root: {
    readonly allowedDirectories: readonly string[];
    readonly allowedFiles: readonly string[];
  };
  readonly rules: RuleSettings;
}

export class WrongSettings extends Error {}

const wrong = (what: string, fix: string): string => `${settingsFile}: ${what}. Fix: ${fix}.`;

const fits = new Ajv2020({
  allErrors: true,
  allowUnionTypes: true,
  strict: false,
  useDefaults: true,
  verbose: true,
}).compile<Settings>(schema);

const keyOf = ({ instancePath }: ErrorObject, ...inside: string[]): string =>
  [...instancePath.split("/").slice(1), ...inside].join("/");

const knownIn = ({ parentSchema }: ErrorObject): string[] =>
  Object.keys(parentSchema?.["properties"] ?? {});

const explanations: Readonly<Record<string, (error: ErrorObject) => string>> = {
  additionalProperties: (error) =>
    wrong(
      `"${keyOf(error, error.params["additionalProperty"])}" is not a setting`,
      `Correct the name, or take it out. What can stand here: ${knownIn(error).join(", ")}`,
    ),
  const: (error) =>
    wrong(
      `"${keyOf(error)}" is ${JSON.stringify(error.data)}, and this rule has no options`,
      'Write "off", or take it out, and the rule runs',
    ),
  not: (error) => {
    const meaning: string = error.parentSchema?.["description"];
    return wrong(`"${keyOf(error)}" cannot be set. ${meaning.replace(/\.$/, "")}`, "Take it out");
  },
  required: (error) => {
    const name: string = error.params["missingProperty"];
    const meaning: string = error.parentSchema?.["properties"][name].description;
    return wrong(`"${keyOf(error, name)}" is missing`, `Add it. ${meaning.replace(/\.$/, "")}`);
  },
};

function explain(error: ErrorObject): string {
  const options = knownIn(error);
  const canBeOff = error.parentSchema?.["pattern"] === "^off$";
  const fix =
    options.length > 0
      ? `Write ${canBeOff ? '"off", or ' : ""}an object with any of: ${options.join(", ")}`
      : "Follow the description of this setting in schemas/settings.schema.json of the linter";
  return (
    explanations[error.keyword]?.(error) ??
    wrong(`"${keyOf(error)}" is ${JSON.stringify(error.data)}, and ${error.message}`, fix)
  );
}

function parse(root: string): unknown {
  const path = join(root, settingsFile);
  if (!existsSync(path)) {
    throw new WrongSettings(
      wrong(
        "The file is missing at the top of the repository",
        "Add it, as schemas/settings.schema.json of the linter describes",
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

export const parentFoldersOf = ({ modules }: Pick<Settings, "modules">): string[] =>
  modules.map((pattern) => pattern.slice(0, -"/*".length));

const namedFolders = (settings: Settings): (readonly [key: string, folder: string])[] => [
  ...parentFoldersOf(settings).map((folder) => ["modules", folder] as const),
  ...settings.root.allowedDirectories.map((folder) => ["root/allowedDirectories", folder] as const),
];

export const foldersNamedIn = (settings: Settings): string[] => [
  ...new Set(namedFolders(settings).map(([, folder]) => folder)),
];

const isFolder = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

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

export const runs = ({ rules }: Settings, name: RuleName): boolean => rules[name] !== "off";

export function optionsOf<Name extends keyof RuleOptions>(
  settings: { readonly rules: RulesWithOptions },
  name: Name,
): RuleOptions[Name] | undefined {
  const given: "off" | RuleOptions[Name] = settings.rules[name];
  return given === "off" ? undefined : given;
}

export const isBelowParentFolder = (settings: Settings, path: string): boolean =>
  parentFoldersOf(settings).some((parent) => path.startsWith(`${parent}/`));

export function moduleOf(settings: Settings, path: string): string | undefined {
  const parent = parentFoldersOf(settings).find((one) => path.startsWith(`${one}/`));
  const [name] = parent === undefined ? [] : path.slice(parent.length + 1).split("/");
  return name && `${parent}/${name}`;
}

export const isVendored = (
  { vendorDirectories }: Pick<Settings, "vendorDirectories">,
  path: string,
): boolean => path.split("/").some((folder) => vendorDirectories.includes(folder));
