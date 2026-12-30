import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import { hostedFiles } from "./hosted-files.ts";

const [given] = process.argv.slice(2);
if (given === undefined) {
  process.stderr.write("Say where the script goes: build-hosted.ts public/screen-feedback.js\n");
  process.exit(2);
}
const file = resolve(process.env.INIT_CWD ?? process.cwd(), given);
const folder = dirname(file);
mkdirSync(folder, { recursive: true });
for (const [name, text] of await hostedFiles(basename(file, ".js"))) {
  writeFileSync(join(folder, name), text);
  process.stdout.write(`${join(folder, name)}\n`);
}
