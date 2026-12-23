import { dirname, join } from "node:path";

import records from "../asset-records.json" with { type: "json" };
import type { Report } from "../report.ts";
import { filesIn, isText, type Repository, readText } from "../repository.ts";

const reference = new RegExp(
  `["'\`(](\\.{1,2}/[^"'\`()\\s?#*$]+\\.(?:${records.assetFiles.join("|")}))["'\`)?#]`,
  "gi",
);

/** Programs that build a game often only warn about a missing picture, or say nothing at all. */
export function checkReferences(repository: Repository, report: Report): void {
  const known = new Set(repository.files);
  for (const { folder } of repository.homes) {
    const code = filesIn(repository, folder).filter(
      (path) => !/\.(md|license)$/.test(path) && isText(repository.root, path),
    );
    for (const path of code) {
      for (const [, target = ""] of readText(repository.root, path).matchAll(reference)) {
        const places = [dirname(path), folder, `${folder}/public`].map((from) =>
          join(from, target),
        );
        if (!places.some((place) => known.has(place))) {
          report.refuse(
            path,
            `uses ${target}, which is not here`,
            "Add the file, or correct its name. Capital letters count. If it is here on your computer, .gitignore keeps it out",
          );
        }
      }
    }
  }
}
