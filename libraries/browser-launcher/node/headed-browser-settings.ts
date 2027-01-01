import { existsSync, readFileSync } from "node:fs";

import { settingsFileOfPerson } from "@melodic-software/command-runtime/settings.ts";

import { wrongRequest } from "./command-error.ts";
import { isOnWindows } from "./is-on-windows.ts";

/** In the settings.json of the person, below ~/.config/toolbox. Each has a default. */
export interface HeadedBrowserSettings {
  /**
   * Names of files in browsers/, the first choice first. On Windows and in WSL it is Chrome of
   * Windows unless the person says otherwise, and elsewhere Chromium of this computer.
   */
  readonly headedBrowsers: readonly string[];
  /** False gives every window a temporary profile. */
  readonly persistentProfile: boolean;
}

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

const usual: HeadedBrowserSettings = {
  headedBrowsers: [isOnWindows ? "windows-chrome" : "local-chromium"],
  persistentProfile: true,
};

/** From the settings of the person, which every tool shares. They are read at each start. */
export function readHeadedBrowserSettings(): HeadedBrowserSettings {
  const path = settingsFileOfPerson();
  const { settings } = (existsSync(path) ? read(path) : {}) as { settings?: object };
  const given: Partial<Record<keyof HeadedBrowserSettings, unknown>> = { ...usual, ...settings };
  const { headedBrowsers, persistentProfile } = given;
  if (!areNames(headedBrowsers)) {
    throw wrongRequest(
      `"headedBrowsers" in ${path} has to list browsers, such as ${JSON.stringify(usual.headedBrowsers)}.`,
    );
  }
  if (typeof persistentProfile !== "boolean") {
    throw wrongRequest(`"persistentProfile" in ${path} has to be true or false.`);
  }
  return { headedBrowsers, persistentProfile };
}
