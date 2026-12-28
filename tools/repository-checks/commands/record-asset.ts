import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import records from "../asset-policy.json" with { type: "json" };
import { afterField, hashOf, recordFields, recordOf } from "../checks/assets.ts";
import { exitCodes, readCommandLine } from "../command-line.ts";

const list = (choices: Record<string, string>): string =>
  Object.entries(choices)
    .map(([code, meaning]) => `    ${code.padEnd(38)} ${meaning}`)
    .join("\n");

const help = `Writes down who made a picture, sound, model or font, from what, and what may be done with it.

  npm run record -- <file> [more files] --owner "..." --license <license> \\
    --how <how> --made-with "..." --made-from "..."

  --owner      who made it, or who owns it
  --made-with  the program, script or AI model, with its version
  --made-from  the source file, the prompt, or the web page
  --license
${list(records.licenses)}
  --how
${list(records.howMade)}

What an older record says is kept, unless you say it again.
`;

const { values, positionals } = readCommandLine(
  {
    owner: { type: "string" },
    license: { type: "string" },
    how: { type: "string" },
    "made-with": { type: "string" },
    "made-from": { type: "string" },
  },
  help,
);

function writeRecord(path: string): boolean {
  const place = resolve(path);
  const record = recordOf(place);
  const older = existsSync(record) ? readFileSync(record, "utf8") : "";
  const kept = (field: string): string | undefined =>
    older
      .split("\n")
      .find((line) => line.startsWith(`${field}${afterField}`))
      ?.slice(field.length + afterField.length);
  const given: Record<string, string | undefined> = {
    "SPDX-FileCopyrightText": values.owner,
    "SPDX-License-Identifier": values.license,
    digitalSourceType: values.how,
    madeWith: values["made-with"],
    madeFrom: values["made-from"],
    sha256: hashOf(place),
  };
  const fields = Object.keys(recordFields).map(
    (field) => [field, given[field] ?? kept(field)] as const,
  );
  const missing = fields.filter(([, value]) => !value).map(([field]) => field);
  if (missing.length > 0) {
    process.stderr.write(`${path}: still missing ${missing.join(", ")}.\n\n${help}`);
    return false;
  }
  writeFileSync(
    record,
    `${fields.map(([field, value]) => `${field}${afterField}${value}`).join("\n")}\n`,
  );
  process.stdout.write(`Wrote ${recordOf(path)}\n`);
  return true;
}

if (positionals.length === 0) {
  process.stderr.write(help);
  process.exitCode = exitCodes.wrongRequest;
}
for (const path of positionals) {
  if (!existsSync(resolve(path))) {
    process.stderr.write(`${path} does not exist.\n`);
    process.exitCode = exitCodes.wrongRequest;
  } else if (!writeRecord(path)) {
    process.exitCode = exitCodes.wrongRequest;
  }
}
