import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { licensesOfLetters } from "@melodic-software/design-system/look-text.ts";

import { bundle, bundleWithLicenses } from "./bundle.ts";

/**
 * What a page that is online needs, by file name. The page loads the launcher, which loads the tool
 * from beside it. The tool has a new name for each version, so a browser never mixes two of them.
 */
export async function hostedFiles(name: string): Promise<ReadonlyMap<string, string>> {
  const { code, licenses } = await bundleWithLicenses("hosted.ts", { isModule: true });
  const version = createHash("sha256").update(code).digest("hex").slice(0, 12);
  const tool = `${name}-${version}.js`;
  const nameOfLicenses = `${name}.licenses.md`;
  const notice = `/*! The licenses of what is in this file: ${nameOfLicenses} */\n`;
  const letters = licensesOfLetters.map((file) => readFileSync(file, "utf8"));
  return new Map([
    [`${name}.js`, notice + (await bundle("launcher.ts", { tool }))],
    [tool, notice + code],
    [nameOfLicenses, [licenses, "# Fonts", ...letters].join("\n\n")],
  ]);
}
