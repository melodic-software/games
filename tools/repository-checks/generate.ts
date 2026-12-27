import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { readCommandLine } from "./command-line.ts";
import { house, openRepository, type Repository } from "./repository.ts";
import { contractTypes } from "./schema-types.ts";

const settingsFiles = [".editorconfig", ".gitattributes", "_typos.toml"];
const marker = "# From here on: made from tools/repository-checks/engines by npm run generate";

/** The part above the marker is written by hand and stays as it is. */
function joinSettings(repository: Repository, name: string): string {
  const own = join(repository.root, name);
  const text = readFileSync(existsSync(own) ? own : join(house, name), "utf8");
  const byHand = (text.split(marker)[0] ?? "").trimEnd();
  const parts = [...repository.engines].flatMap(([id, engine]) => {
    const part = join(house, "tools/repository-checks/engines", id, "settings", name);
    return existsSync(part) ? [`# ${engine.name}\n${readFileSync(part, "utf8").trimEnd()}`] : [];
  });
  return `${[byHand, marker, ...parts].join("\n\n")}\n`;
}

export async function generatedFiles(repository: Repository): Promise<Map<string, string>> {
  const settings = settingsFiles.map((name) => [name, joinSettings(repository, name)] as const);
  return new Map([...settings, ...(await contractTypes(repository))]);
}

export async function generate(root: string): Promise<void> {
  for (const [path, text] of await generatedFiles(openRepository(root))) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

if (import.meta.main) {
  const help = `Writes what is made from other files: the settings of every engine at the top, and
the TypeScript types of every format that a tool imports from ./generated/<format>.ts.

  npm run generate
  npm run generate -- --root <a private repository>
`;
  const { values } = readCommandLine({ root: { type: "string", default: house } }, help);
  await generate(values.root);
}
