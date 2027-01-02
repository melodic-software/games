import { existsSync, readFileSync } from "node:fs";

import { settingsFileOfPerson } from "@melodic-software/command-runtime/settings.ts";

import { wrongRequest } from "./command-error.ts";
import { isOnWindows } from "./is-on-windows.ts";

export interface HeadedBrowserSettings {
  readonly headedBrowsers: readonly string[];
  readonly persistentProfile: boolean;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function read(path: string): { readonly settings?: object } {
  const content = parse(readFileSync(path, "utf8"));
  if (typeof content !== "object" || content === null) {
    throw wrongRequest(
      `${path} has to hold an object of JSON. Correct it, or delete it to use the defaults.`,
    );
  }
  return content;
}

const areNames = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length > 0 && value.every((name) => typeof name === "string");

const usual: HeadedBrowserSettings = {
  headedBrowsers: [isOnWindows ? "windows-chrome" : "local-chromium"],
  persistentProfile: true,
};

export function readHeadedBrowserSettings(): HeadedBrowserSettings {
  const path = settingsFileOfPerson();
  const { settings } = existsSync(path) ? read(path) : {};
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
