import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { bundle } from "./bundle.ts";

const [given] = process.argv.slice(2);
if (given === undefined) {
  process.stderr.write("Say where the script goes: build-hosted.ts public/screen-feedback.js\n");
  process.exit(2);
}
const file = resolve(process.env.INIT_CWD ?? process.cwd(), given);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, await bundle("hosted.ts"));
