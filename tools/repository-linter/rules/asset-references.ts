import { dirname, join } from "node:path/posix";

import records from "../asset-policy.json" with { type: "json" };
import type { Report } from "../report.ts";
import { isOfFormats, type Repository, readText, textFilesIn } from "../repository.ts";

const reference = new RegExp(
  `["'\`(](\\.{1,2}/[^"'\`()\\s?#*$]+\\.(?:${records.assetFiles.join("|")}))["'\`)?#]`,
  "gi",
);

/** Programs that build a page often only warn about a missing picture, or say nothing at all. */
export function checkReferences(repository: Repository, report: Report): void {
  const known = new Set(repository.files);
  const { selection } = repository;
  const isOneGone = selection.includesSome((path) => !known.has(path));
  const files = repository.files.filter((path) => isOneGone || selection.includes(path));
  for (const { folder, module } of repository.targets) {
    const paths = textFilesIn({ ...repository, files }, folder).filter(
      (one) => !isOfFormats(module, one),
    );
    for (const path of paths) {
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
