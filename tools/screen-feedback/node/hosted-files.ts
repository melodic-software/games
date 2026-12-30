import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { licensesOfLetters } from "@melodic-software/design-system/look-text.ts";

import { type Bundle, bundle, bundleWithLicenses } from "./bundle.ts";

const versionOf = ({ code }: Bundle): string =>
  createHash("sha256").update(code).digest("hex").slice(0, 12);

/**
 * What a page that is online needs, by file name. The page loads the launcher, which loads the tool
 * from beside it, and that loads what draws the page when somebody wants a picture. Both have a new
 * name for each version, so a browser never mixes two of them.
 */
export async function hostedFiles(name: string): Promise<ReadonlyMap<string, string>> {
  const camera = await bundleWithLicenses("picture/page-picture.ts", { isModule: true });
  const picture = `${name}-picture-${versionOf(camera)}.js`;
  const whole = await bundleWithLicenses("hosted.ts", { isModule: true, picture });
  const tool = `${name}-${versionOf(whole)}.js`;
  const nameOfLicenses = `${name}.licenses.md`;
  const notice = `/*! The licenses of what is in this file: ${nameOfLicenses} */\n`;
  const letters = licensesOfLetters.map((file) => readFileSync(file, "utf8"));
  return new Map([
    [`${name}.js`, notice + (await bundle("launcher.ts", { tool }))],
    [tool, notice + whole.code],
    [picture, notice + camera.code],
    [
      nameOfLicenses,
      [whole.licenses, "# Pictures of the page", camera.licenses, "# Fonts", ...letters].join(
        "\n\n",
      ),
    ],
  ]);
}
