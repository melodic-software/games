import { existsSync, readFileSync } from "node:fs";
import { posix, win32 } from "node:path";

import { settingsFileOfPerson } from "@melodic-software/command-runtime/settings.ts";

import { wrongRequest } from "./command-error.ts";

/** In the settings.json of the person, below ~/.config/toolbox. Each has a default. */
export interface SettingsForPerson {
  /** Names of files in browsers/, the first choice first. They count on Windows and in WSL. */
  readonly browsersForPerson: readonly string[];
  /** Holds one user data directory for each browser. In WSL it is a folder of Windows, such as "D:\\browsers". */
  readonly browserUserDataDir?: string | undefined;
  /** False gives every window a temporary profile. */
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

const isDriveOfWindows = (value: string): boolean => /^[a-z]:[\\/]/i.test(win32.normalize(value));

/** From the settings of the person, which every tool shares. They are read at each start. */
export function readSettingsForPerson(isWindows: boolean): SettingsForPerson {
  const path = settingsFileOfPerson();
  const { settings } = (existsSync(path) ? read(path) : {}) as { settings?: object };
  const given: Partial<Record<keyof SettingsForPerson, unknown>> = { ...usual, ...settings };
  const { browsersForPerson, browserUserDataDir, keepSignIns } = given;
  if (!areNames(browsersForPerson)) {
    throw wrongRequest(
      `"browsersForPerson" in ${path} has to list browsers, such as ${JSON.stringify(usual.browsersForPerson)}.`,
    );
  }
  if (typeof keepSignIns !== "boolean") {
    throw wrongRequest(`"keepSignIns" in ${path} has to be true or false.`);
  }
  const isFolder = isWindows ? isDriveOfWindows : posix.isAbsolute;
  if (
    browserUserDataDir !== undefined &&
    !(typeof browserUserDataDir === "string" && isFolder(browserUserDataDir))
  ) {
    const example = isWindows ? "D:\\\\browsers" : "/home/me/browsers";
    throw wrongRequest(
      `"browserUserDataDir" in ${path} has to be a full path, such as "${example}".`,
    );
  }
  return { browsersForPerson, browserUserDataDir, keepSignIns };
}
