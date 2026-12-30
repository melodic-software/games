import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { readCommandLine } from "./command-line.ts";
import { house, openRepository } from "./repository.ts";
import { contractTypes } from "./schema-types.ts";

export async function generate(root: string): Promise<void> {
  for (const [path, text] of await contractTypes(openRepository(root))) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

if (import.meta.main) {
  const help = `Writes the TypeScript types of every format that a tool imports from ./generated/<format>.ts.

  npm run generate
  npm run generate -- --root <a private repository>
`;
  const { values } = readCommandLine({ root: { type: "string", default: house } }, help);
  await generate(values.root);
}
