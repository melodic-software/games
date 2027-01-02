import type { Report } from "../report.ts";
import { type Repository, readText } from "../repository.ts";
import { contractTypes, forgottenTypes, selectedTypes, wantedTypes } from "../schema-types.ts";

export async function checkGenerated(repository: Repository, report: Report): Promise<void> {
  const wanted = wantedTypes(repository);
  const current = await contractTypes(repository, selectedTypes(repository, wanted));
  for (const [path, text] of current) {
    if (!repository.files.includes(path) || readText(repository.root, path) !== text) {
      report.refuse(path, "does not match what it is made from", "Run: npm run generate");
    }
  }
  for (const path of forgottenTypes(repository, wanted)) {
    report.refuse(
      path,
      "is made from a format that is gone, or no file imports it",
      "Delete it, or correct the name in the import",
    );
  }
}
