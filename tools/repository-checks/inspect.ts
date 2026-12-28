import { checkReferences } from "./checks/asset-references.ts";
import { checkAssets } from "./checks/assets.ts";
import { checkBrowserAutomation } from "./checks/browser-automation.ts";
import { checkCircles } from "./checks/circular-dependencies.ts";
import { checkPlayRules } from "./checks/determinism.ts";
import { checkExperiments } from "./checks/experiments.ts";
import { checkGenerated } from "./checks/generated.ts";
import { checkWords } from "./checks/hardcoded-strings.ts";
import { checkHistory } from "./checks/history.ts";
import { checkNamesInCode } from "./checks/identifiers.ts";
import { checkLayout, checkLinks } from "./checks/layout.ts";
import { checkBorrowing } from "./checks/module-boundaries.ts";
import { checkCapabilities } from "./checks/modules.ts";
import { checkObservers } from "./checks/observers.ts";
import { checkDoors } from "./checks/package-exports.ts";
import { checkPackages } from "./checks/packages.ts";
import { checkPrivateWords } from "./checks/private-words.ts";
import { checkProjects } from "./checks/projects.ts";
import { checkPublishing } from "./checks/publishing.ts";
import { checkFormats } from "./checks/schemas.ts";
import { checkUses } from "./checks/uses.ts";
import type { Outgoing } from "./outgoing-commits.ts";
import type { Report } from "./report.ts";
import {
  type CodeFiles,
  house,
  isPublic,
  listFiles,
  openRepository,
  type Repository,
} from "./repository.ts";

/** A repository with its own layout can still use the code checks. */
export function openCode(root: string, report: Report): CodeFiles | undefined {
  const repository = { root, files: listFiles(root), everyoneCanRead: isPublic(root) };
  checkLinks(repository, report);
  return report.problems.length ? undefined : repository;
}

/** Every check that only reads files. Stops early when a file others depend on is broken. */
export async function inspect(
  root: string,
  report: Report,
  outgoing?: Outgoing,
): Promise<Repository | undefined> {
  const files = listFiles(root);
  checkFormats(files, root, report);
  if (report.problems.length > 0) {
    return undefined;
  }
  const repository = openRepository(root, outgoing);
  checkLayout(repository, report);
  if (report.problems.length > 0) {
    return undefined;
  }
  checkProjects(repository, report);
  checkPlayRules(repository, report);
  checkBorrowing(repository, report);
  checkBrowserAutomation(repository, report);
  checkObservers(repository, report);
  checkPackages(repository, report);
  checkCapabilities(repository, report);
  checkCircles(repository, report, { includeDevDependencies: root === house });
  checkDoors(repository, report);
  checkNamesInCode(repository, report, { banRoleSuffixes: root === house });
  checkUses(repository, report);
  checkWords(repository, report);
  checkExperiments(repository, report);
  checkPublishing(repository, report);
  checkHistory(repository, report);
  checkPrivateWords(repository, report);
  await checkGenerated(repository, report);
  checkReferences(repository, report);
  await checkAssets(repository, report);
  return repository;
}
