import { existsSync, readFileSync } from "node:fs";

import { settingsFileOfPerson } from "@melodic-software/command-runtime/settings.ts";

import { wrongRequest } from "./command-error.ts";

/** In the settings.json of the person, below ~/.config/toolbox. Each has a default. */
export interface SettingsForPerson {
  /** Names of files in browsers/, the first choice first. They count in WSL. */
  readonly browsersForPerson: readonly string[];
  /** False keeps nothing and gives nothing that was kept before. */
  readonly keepSignIns: boolean;
}

const usual: SettingsForPerson = {
  browsersForPerson: ["windows-chrome", "windows-edge"],
  keepSignIns: true,
};

function read(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw wrongRequest(
      `${path} is not readable as JSON. Correct it, or delete it to use the defaults.`,
    );
  }
}

const areNames = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length > 0 && value.every((name) => typeof name === "string");

/** From the settings of the person, which every tool shares. They are read at each start. */
export function readSettingsForPerson(): SettingsForPerson {
  const path = settingsFileOfPerson();
  const { settings } = (existsSync(path) ? read(path) : {}) as {
    settings?: object;
  };
  const { browsersForPerson, keepSignIns }: Record<keyof SettingsForPerson, unknown> = {
    ...usual,
    ...settings,
  };
  if (!areNames(browsersForPerson)) {
    throw wrongRequest(
      `"browsersForPerson" in ${path} has to list browsers, such as ${JSON.stringify(usual.browsersForPerson)}.`,
    );
  }
  if (typeof keepSignIns !== "boolean") {
    throw wrongRequest(`"keepSignIns" in ${path} has to be true or false.`);
  }
  return { browsersForPerson, keepSignIns };
}
