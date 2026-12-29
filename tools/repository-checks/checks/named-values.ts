import { copiesIn, locations } from "../named-values/copies.ts";
import { readValues } from "../named-values/values.ts";
import { refuseNew, type Search } from "../open-projects/known-violations.ts";
import type { Report } from "../report.ts";
import type { CodeFiles } from "../repository.ts";

export const copiedFacts = ({ facts }: ReturnType<typeof readValues>): Search => ({
  check: "copiedFacts",
  found: copiesIn(facts)
    .filter(({ refused }) => refused)
    .flatMap(({ name, places }) => {
      const what = `repeats ${name} at ${locations(places)}`;
      return places.map(({ path, line }) => ({ path, line, what }));
    }),
  fix: "Keep one definition and import it everywhere it is used",
});

/** Unnamed numbers and other repeated facts are not refused: `npm run values-left` lists them for a reviewer. */
export function checkNamedValues(repository: CodeFiles, report: Report): void {
  refuseNew(repository, report, copiedFacts(readValues(repository)));
}
