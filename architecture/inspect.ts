import { checkAssets } from "./checks/assets.ts";
import { checkBorrowing } from "./checks/borrowing.ts";
import { checkBrowserAutomation } from "./checks/browser-automation.ts";
import { checkCapabilities } from "./checks/capabilities.ts";
import { checkCircles } from "./checks/circles.ts";
import { checkDoors } from "./checks/doors.ts";
import { checkExperiments } from "./checks/experiments.ts";
import { checkFormats } from "./checks/formats.ts";
import { checkGenerated } from "./checks/generated.ts";
import { checkHistory } from "./checks/history.ts";
import { checkLayout } from "./checks/layout.ts";
import { checkNamesInCode } from "./checks/names.ts";
import { checkPackages } from "./checks/packages.ts";
import { checkPlayRules } from "./checks/play-rules.ts";
import { checkPrivateWords } from "./checks/private-words.ts";
import { checkProjects } from "./checks/projects.ts";
import { checkPublishing } from "./checks/publishing.ts";
import { checkReferences } from "./checks/references.ts";
import { checkUses } from "./checks/uses.ts";
import { checkWords } from "./checks/words.ts";
import type { Outgoing } from "./outgoing.ts";
import type { Report } from "./report.ts";
import { listFiles, openRepository, type Repository } from "./repository.ts";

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
  checkPackages(repository, report);
  checkCapabilities(repository, report);
  checkCircles(repository, report);
  checkDoors(repository, report);
  checkNamesInCode(repository, report);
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
