import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import type { Settings } from "./generated/settings.ts";
import type { Formats } from "./schema-validation.ts";

export interface Layer {
  readonly from: string;
  readonly settings: Settings["settings"];
}

/** Later layers win. The built-in defaults come before these, and the command after them. */
export function settingsLayers(formats: Formats, root: string, game?: string): Layer[] {
  const personal = process.env["XDG_CONFIG_HOME"] || join(homedir(), ".config");
  const homes = [root, ...(game ? [game] : []), join(personal, "toolbox")];
  return homes
    .map((home) => join(home, "settings.json"))
    .filter((path) => existsSync(path))
    .map((from) => ({ from, settings: (formats.open(from, "settings/1") as Settings).settings }));
}
