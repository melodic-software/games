import type { Report } from "./report.ts";
import {
  BrokenJson,
  listFiles,
  type Opening,
  openRepository,
  type Repository,
} from "./repository.ts";
import { checkReferences } from "./rules/asset-references.ts";
import { checkAssets } from "./rules/assets.ts";
import { checkBrowserAutomation } from "./rules/browser-automation.ts";
import { checkCircles } from "./rules/circular-dependencies.ts";
import { checkFileSize } from "./rules/file-size.ts";
import { checkGenerated } from "./rules/generated.ts";
import { checkWords } from "./rules/hardcoded-strings.ts";
import { checkHistory } from "./rules/history.ts";
import { checkLayout } from "./rules/layout.ts";
import { checkBorrowing } from "./rules/module-boundaries.ts";
import { checkModules } from "./rules/modules.ts";
import { checkNaming } from "./rules/naming.ts";
import { checkObservers } from "./rules/observers.ts";
import { checkDoors } from "./rules/package-exports.ts";
import { checkPackages } from "./rules/packages.ts";
import { checkPorts } from "./rules/ports.ts";
import { checkPrivateWords } from "./rules/private-words.ts";
import { checkPublishing } from "./rules/publishing.ts";
import { checkFormats } from "./rules/schemas.ts";
import { checkStyleVariables } from "./rules/style-variables.ts";
import { checkUses } from "./rules/uses.ts";
import { Selection } from "./selection.ts";
import { type RuleName, readSettings, runs, settingsFile } from "./settings.ts";

type Check = (repository: Repository, report: Report) => void | Promise<void>;

export const rulesAfterLayout: readonly (readonly [RuleName, Check])[] = [
  ["naming", checkNaming],
  ["module-boundaries", checkBorrowing],
  ["browser-automation", checkBrowserAutomation],
  ["observers", checkObservers],
  ["packages", checkPackages],
  ["modules", checkModules],
  ["circular-dependencies", checkCircles],
  ["package-exports", checkDoors],
  ["style-variables", checkStyleVariables],
  ["uses", checkUses],
  ["hardcoded-strings", checkWords],
  ["publishing", checkPublishing],
  ["history", checkHistory],
  ["private-words", checkPrivateWords],
  ["generated", checkGenerated],
  ["asset-references", checkReferences],
  ["file-size", checkFileSize],
  ["assets", checkAssets],
  ["ports", checkPorts],
];

/** Any rule may read a file that this commit does not touch, so each broken one ends here. */
export async function inspect(
  root: string,
  report: Report,
  opening: Opening = {},
): Promise<Repository | undefined> {
  try {
    return await applyRules(root, report, opening);
  } catch (error) {
    if (!(error instanceof BrokenJson)) {
      throw error;
    }
    error.refuseIn(report);
    return undefined;
  }
}

async function applyRules(
  root: string,
  report: Report,
  { outgoing, selection = Selection.everything, settings = readSettings(root) }: Opening,
): Promise<Repository | undefined> {
  const files = listFiles(root, selection);
  checkFormats({ root, files, selection, settings }, report);
  if (report.problems.length > 0) {
    return undefined;
  }
  const repository = openRepository(root, { ...(outgoing && { outgoing }), selection, settings });
  checkLayout(repository, report);
  if (report.problems.length > 0) {
    return undefined;
  }
  for (const [name, check] of rulesAfterLayout) {
    if (runs(settings, name)) {
      await check(repository, report);
    }
  }
  for (const [name, options] of Object.entries(settings.rules)) {
    if (options === "off") {
      report.cannotCheck("Every file", `The rule ${name}. ${settingsFile} turns it off`);
    }
  }
  return repository;
}
