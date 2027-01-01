import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { licensesOfLetters } from "@melodic-software/design-system/look-text.ts";

import { type Bundle, bundle, bundleWithLicenses } from "./bundle.ts";

const versionOf = ({ code }: Bundle): string =>
  createHash("sha256").update(code).digest("hex").slice(0, 12);

export async function hostedFiles(name: string): Promise<ReadonlyMap<string, string>> {
  const camera = await bundleWithLicenses("picture/page-picture.ts", { isModule: true });
  const picture = `${name}-picture-${versionOf(camera)}.js`;
  const reader = await bundleWithLicenses("files-of-author.ts", { isModule: true });
  const files = `${name}-files-${versionOf(reader)}.js`;
  const whole = await bundleWithLicenses("hosted.ts", { isModule: true, picture, files });
  const tool = `${name}-${versionOf(whole)}.js`;
  const nameOfLicenses = `${name}.licenses.md`;
  const notice = `/*! The licenses of what is in this file: ${nameOfLicenses} */\n`;
  const letters = licensesOfLetters.map((file) => readFileSync(file, "utf8"));
  return new Map([
    [`${name}.js`, notice + (await bundle("launcher.ts", { tool }))],
    [tool, notice + whole.code],
    [picture, notice + camera.code],
    [files, notice + reader.code],
    [
      nameOfLicenses,
      [
        whole.licenses,
        "# Pictures of the page",
        camera.licenses,
        "# Files beside the page",
        reader.licenses,
        "# Fonts",
        ...letters,
      ].join("\n\n"),
    ],
  ]);
}
