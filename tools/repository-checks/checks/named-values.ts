import { copiesIn, locations } from "../named-values/copies.ts";
import { readValues } from "../named-values/values.ts";
import { refuseNew, type Search } from "../open-projects/known-violations.ts";
import type { Report } from "../report.ts";
import type { CodeFiles } from "../repository.ts";

export function namedValues({ numbers, facts }: ReturnType<typeof readValues>): Search[] {
  return [
    {
      check: "unnamedNumbers",
      found: numbers.map(({ path, line, name }) => ({
        path,
        line,
        what: `uses ${name} without a name`,
      })),
      fix: "Give the number a name that says what it decides",
    },
    {
      check: "copiedFacts",
      found: copiesIn(facts)
        .filter(({ refused }) => refused)
        .flatMap(({ name, places }) => {
          const what = `repeats ${name} at ${locations(places)}`;
          return places.map(({ path, line }) => ({ path, line, what }));
        }),
      fix: "Keep one definition and import it everywhere it is used",
    },
  ];
}

export function checkNamedValues(repository: CodeFiles, report: Report): void {
  for (const search of namedValues(readValues(repository))) {
    refuseNew(repository, report, search);
  }
}
