import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { readCommandLine } from "./command-line.ts";
import { house, openRepository, type Repository } from "./repository.ts";

const settingsFiles = [".editorconfig", ".gitattributes", "_typos.toml"];
const marker = "# From here on: made from architecture/engines by npm run generate";

/** The part above the marker is written by hand and stays as it is. */
function joinSettings(repository: Repository, name: string): string {
  const own = join(repository.root, name);
  const text = readFileSync(existsSync(own) ? own : join(house, name), "utf8");
  const byHand = (text.split(marker)[0] ?? "").trimEnd();
  const parts = [...repository.engines].flatMap(([id, engine]) => {
    const part = join(house, "architecture/engines", id, "settings", name);
    return existsSync(part) ? [`# ${engine.name}\n${readFileSync(part, "utf8").trimEnd()}`] : [];
  });
  return `${[byHand, marker, ...parts].join("\n\n")}\n`;
}

export function generatedFiles(repository: Repository): Map<string, string> {
  return new Map(settingsFiles.map((name) => [name, joinSettings(repository, name)] as const));
}

export function generate(root: string): void {
  for (const [path, text] of generatedFiles(openRepository(root))) {
    writeFileSync(join(root, path), text);
  }
}

if (import.meta.main) {
  const help =
    "Writes the settings of every engine into the files at the top.\n\n  npm run generate\n";
  const { values } = readCommandLine({ root: { type: "string", default: house } }, help);
  generate(values.root);
}
