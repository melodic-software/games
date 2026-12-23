import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { readCommandLine } from "./command-line.ts";
import layout from "./layout.json" with { type: "json" };
import { house, openRepository, type Repository } from "./repository.ts";

const settingsFiles = [".editorconfig", ".gitattributes", "_typos.toml"];
const marker = "# From here on: made from architecture/engines by npm run generate";
const engineReason = "Written by the engine";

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

function listLongFiles({ engines }: Repository): string {
  const written = [...engines.values()].flatMap((engine) =>
    (engine.longFiles ?? []).map((glob) => ({ glob, reason: engineReason })),
  );
  const document = {
    schemaVersion: 1,
    excludeGlobs: [...layout.longFiles, ...written],
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

export function generatedFiles(repository: Repository): Map<string, string> {
  return new Map([
    [".github/max-file-lines.json", listLongFiles(repository)],
    ...settingsFiles.map((name) => [name, joinSettings(repository, name)] as const),
  ]);
}

export function generate(root: string): void {
  for (const [path, text] of generatedFiles(openRepository(root))) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

if (import.meta.main) {
  const help =
    "Writes the settings of every engine into the files at the top.\n\n  npm run generate\n";
  const { values } = readCommandLine({ root: { type: "string", default: house } }, help);
  generate(values.root);
}
