import { realpathSync } from "node:fs";

import { copiesOfCode } from "../checks/duplicate-code.ts";
import { copiedFacts } from "../checks/named-values.ts";
import { readCommandLine } from "../command-line.ts";
import { openCode } from "../inspect.ts";
import { copiesIn, locations } from "../named-values/copies.ts";
import { describePlace, leftByFolder } from "../named-values/left-by-folder.ts";
import { readValues } from "../named-values/values.ts";
import { countsOf } from "../open-projects/known-violations.ts";
import { hiderFor } from "../private-words.ts";
import { Report } from "../report.ts";
import { house } from "../repository.ts";

const help = `Shows what still needs a name or a single home. Add --root <folder> for another repository.

  npm run values-left                 unnamed numbers by package
  npm run values-left -- <folder>     unnamed numbers by file or folder
  npm run values-left -- <file>       numbers with their lines
  npm run values-left -- --methods    functions that cite the method their numbers come from
  npm run values-left -- --copies     repeated facts, and which of them are refused
  npm run values-left -- --counts     current counts of what the checks refuse, as JSON
`;

const { values, positionals } = readCommandLine(
  {
    root: { type: "string", default: house },
    methods: { type: "boolean" },
    copies: { type: "boolean" },
    counts: { type: "boolean" },
  },
  help,
);
const root = realpathSync(values.root);
const hide = hiderFor(root);
const report = new Report(hide);
const repository = openCode(root, report);
if (!repository) {
  report.print();
  process.exit(1);
}
const found = readValues(repository);

const linesToPrint = (): string[] => {
  if (values.counts) {
    const searches = [copiedFacts(found), copiesOfCode(repository, report)];
    if (report.problems.length) {
      report.print();
      process.exitCode = 1;
      return [];
    }
    return [JSON.stringify(countsOf(searches), null, 2)];
  }
  if (values.copies) {
    return copiesIn(found.facts)
      .map(
        ({ name, places, refused }) =>
          `${refused ? "" : "Listed only: "}${name}: ${locations(places)}`,
      )
      .sort((a, b) => a.localeCompare(b));
  }
  if (values.methods) {
    return found.methods.map(describePlace);
  }
  return leftByFolder(found.numbers, positionals[0]);
};

for (const line of linesToPrint()) {
  process.stdout.write(`${hide(line)}\n`);
}
