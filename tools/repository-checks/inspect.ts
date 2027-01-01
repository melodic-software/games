import { checkReferences } from "./checks/asset-references.ts";
import { checkAssets } from "./checks/assets.ts";
import { checkBrowserAutomation } from "./checks/browser-automation.ts";
import { checkCircles } from "./checks/circular-dependencies.ts";
import { checkGenerated } from "./checks/generated.ts";
import { checkWords } from "./checks/hardcoded-strings.ts";
import { checkHistory } from "./checks/history.ts";
import { checkNamesInCode } from "./checks/identifiers.ts";
import { checkLayout } from "./checks/layout.ts";
import { checkBorrowing } from "./checks/module-boundaries.ts";
import { checkCapabilities } from "./checks/modules.ts";
import { checkObservers } from "./checks/observers.ts";
import { checkDoors } from "./checks/package-exports.ts";
import { checkPackages } from "./checks/packages.ts";
import { checkPorts } from "./checks/ports.ts";
import { checkPrivateWords } from "./checks/private-words.ts";
import { checkPublishing } from "./checks/publishing.ts";
import { checkFormats } from "./checks/schemas.ts";
import { checkStyleVariables } from "./checks/style-variables.ts";
import { checkUses } from "./checks/uses.ts";
import { whatIsCheckedOut } from "./outgoing-commits.ts";
import type { Report } from "./report.ts";
import { listFiles, openRepository, type Repository } from "./repository.ts";
import { readSettings, runs } from "./settings.ts";

type Check = (repository: Repository, report: Report) => void | Promise<void>;

/** By the names that the settings use, in the order of the report. */
export const checksAfterLayout: Readonly<Record<string, Check>> = {
  "module-boundaries": checkBorrowing,
  "browser-automation": checkBrowserAutomation,
  observers: checkObservers,
  packages: checkPackages,
  modules: checkCapabilities,
  "circular-dependencies": checkCircles,
  "package-exports": checkDoors,
  identifiers: checkNamesInCode,
  "style-variables": checkStyleVariables,
  uses: checkUses,
  "hardcoded-strings": checkWords,
  publishing: checkPublishing,
  history: checkHistory,
  "private-words": checkPrivateWords,
  generated: checkGenerated,
  "asset-references": checkReferences,
  assets: checkAssets,
  ports: checkPorts,
};

/** Every check that only reads files. Stops early when a file others depend on is broken. */
export async function inspect(
  root: string,
  report: Report,
  outgoing = whatIsCheckedOut(root),
  settings = readSettings(root),
): Promise<Repository | undefined> {
  if (runs(settings, "schemas")) {
    checkFormats({ root, files: listFiles(root), settings }, report);
  }
  if (report.problems.length > 0) {
    return undefined;
  }
  const repository = openRepository(root, outgoing, settings);
  if (runs(settings, "layout")) {
    checkLayout(repository, report);
  }
  if (report.problems.length > 0) {
    return undefined;
  }
  for (const [name, check] of Object.entries(checksAfterLayout)) {
    if (runs(settings, name)) {
      await check(repository, report);
    }
  }
  return repository;
}
