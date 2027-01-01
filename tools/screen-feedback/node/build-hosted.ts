import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { hostedFiles } from "./hosted-files.ts";
import { NotReadable, readCallouts } from "./read-callouts.ts";
import { readRequest } from "./read-request.ts";

const help = `Say where the script goes: build-hosted.ts public/screen-feedback.js
  --request <file>   also check a request that the page asks by data-request
  --callouts <file>  also check callouts that the page shows by data-callouts
`;
const from = process.env.INIT_CWD ?? process.cwd();
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { request: { type: "string" }, callouts: { type: "string" } },
});
const [given] = positionals;
if (given === undefined) {
  process.stderr.write(help);
  process.exit(2);
}
const readers = { request: readRequest, callouts: readCallouts };
for (const name of ["request", "callouts"] as const) {
  const { [name]: path } = values;
  try {
    if (path !== undefined) {
      readers[name](readFileSync(resolve(from, path), "utf8"));
    }
  } catch (error) {
    if (!(error instanceof NotReadable)) {
      throw error;
    }
    process.stderr.write(`${path}: ${error.message}\n`);
    process.exit(1);
  }
}
const file = resolve(from, given);
const folder = dirname(file);
mkdirSync(folder, { recursive: true });
for (const [name, text] of await hostedFiles(basename(file, ".js"))) {
  writeFileSync(join(folder, name), text);
  process.stdout.write(`${join(folder, name)}\n`);
}
