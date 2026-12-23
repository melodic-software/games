import { generatedFiles } from "../generate.ts";
import type { Report } from "../report.ts";
import { type Repository, readText } from "../repository.ts";

export function checkGenerated(repository: Repository, report: Report): void {
  for (const [path, text] of generatedFiles(repository)) {
    if (!repository.files.includes(path) || readText(repository.root, path) !== text) {
      report.refuse(path, "does not match what it is made from", "Run: npm run generate");
    }
  }
}
