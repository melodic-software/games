import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { Settings } from "./generated/settings.ts";
import type { Formats } from "./schema-validation.ts";

export interface Layer {
  readonly from: string;
  readonly settings: Settings["settings"];
}

const nameOfFile = "settings.json";

/** Where a person writes down their own choices, for every tool and library. */
export const settingsFileOfPerson = (): string =>
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "toolbox", nameOfFile);

export function settingsLayers(formats: Formats, root: string, game?: string): Layer[] {
  const ofRepositories = [root, ...(game ? [game] : [])].map((home) => join(home, nameOfFile));
  return [...ofRepositories, settingsFileOfPerson()]
    .filter((path) => existsSync(path))
    .map((from) => ({ from, settings: (formats.open(from, "settings/1") as Settings).settings }));
}
