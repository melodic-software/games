import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { slicesWithAgent } from "../browser/slices.ts";
import { toolNamesIn } from "../browser/tools-in.ts";
import { callerFolder } from "./caller-folder.ts";
import { hostedFiles } from "./hosted-files.ts";
import { WrongRequest } from "./responses.ts";
import { readCallouts } from "./slices/callouts/read-callouts.ts";
import { readRequest } from "./slices/request/read-request.ts";

const help = `Say where the script goes: build-hosted.ts public/screen-feedback.js
  --request <file>   also check a request that the page asks by data-request
  --callouts <file>  also check callouts that the page shows by data-callouts
`;
const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { request: { type: "string" }, callouts: { type: "string" } },
});
const [given] = positionals;
if (given === undefined) {
  process.stderr.write(help);
  process.exit(2);
}
const readers = {
  request: (json: string) => readRequest(json, { tools: toolNamesIn(slicesWithAgent) }),
  callouts: readCallouts,
};
for (const name of ["request", "callouts"] as const) {
  const { [name]: path } = values;
  try {
    if (path !== undefined) {
      readers[name](readFileSync(resolve(callerFolder, path), "utf8"));
    }
  } catch (error) {
    if (!(error instanceof WrongRequest)) {
      throw error;
    }
    process.stderr.write(`${path}: ${error.message}\n`);
    process.exit(1);
  }
}
const file = resolve(callerFolder, given);
const folder = dirname(file);
mkdirSync(folder, { recursive: true });
for (const [name, text] of await hostedFiles(basename(file, ".js"))) {
  writeFileSync(join(folder, name), text);
  process.stdout.write(`${join(folder, name)}\n`);
}
