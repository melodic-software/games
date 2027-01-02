import type { Report } from "../report.ts";
import {
  filesIn,
  isOfFormats,
  isText,
  type Repository,
  readModuleManifest,
  readText,
  type Target,
} from "../repository.ts";

const manifest = "module.json";
const besidePackage = [manifest, "package.json"];

export function checkModules(repository: Repository, report: Report): void {
  const isSelected = (module: string): boolean => repository.selection.includesPartOf(module);
  for (const name of repository.modules.filter(isSelected)) {
    checkContents(repository, name, report);
  }
  for (const target of repository.targets.filter(({ module }) => isSelected(module))) {
    checkTarget(repository, target, report);
  }
}

function checkContents(repository: Repository, name: string, report: Report): void {
  const folder = name;
  const isPackage = repository.files.includes(`${folder}/package.json`);
  const atTop = isPackage ? besidePackage : [manifest];
  for (const path of filesIn(repository, folder)) {
    const [first = "", ...rest] = path.slice(folder.length + 1).split("/");
    if (rest.length === 0 && !atTop.includes(first)) {
      report.refuse(
        path,
        "lies loose in a module",
        `Move it into the folder that uses it, such as ${repository.settings.sourceSets.join(", ")}, or one named after a language`,
      );
    }
    if (first === "schemas" && !/\.(schema|example)\.json$/.test(path)) {
      report.refuse(
        path,
        "is in a contract, which holds only formats and examples",
        "Move it into a target",
      );
    }
  }
  const targets = repository.targets.filter(({ module }) => module === name);
  for (const host of Object.keys(readModuleManifest(repository.root, name).targets)) {
    if (!targets.some((target) => target.host === host)) {
      report.refuse(
        `${folder}/module.json`,
        `names a target that is not here: "${host}"`,
        "Correct the name, or take it out",
      );
    }
  }
  const libraries = targets.filter(({ host }) => host !== "command");
  if (libraries.length > 1 && filesIn(repository, `${folder}/schemas`).length === 0) {
    report.refuse(
      folder,
      "has several targets with nothing they agree on",
      `Describe what they share in ${folder}/schemas/<name>.schema.json, with an example`,
    );
  }
}

function checkTarget(
  repository: Repository,
  { folder, host, module }: Target,
  report: Report,
): void {
  const { root } = repository;
  if (!readModuleManifest(root, module).targets[host]) {
    report.refuse(
      folder,
      `is not named in ${module}/module.json, so nobody would notice when its tests fail`,
      `Add "${host}" to "targets", with the command that tests it, or, if it has no tests, with "notTested" and the reason`,
    );
  }
  if (host === "typescript" && !repository.files.includes(`${folder}/package.json`)) {
    report.refuse(folder, "cannot be used by anybody", "Add package.json");
  }
  const hasContract = filesIn(repository, `${module}/schemas`).length > 0;
  const readsContract = filesIn(repository, folder).some(
    (path) =>
      !isOfFormats(module, path) &&
      isText(root, path) &&
      readText(root, path).includes("../schemas/"),
  );
  if (hasContract && !readsContract) {
    report.refuse(
      folder,
      "never reads the examples in ../schemas/, so it may drift away from the other targets",
      "Use an example in one of its tests",
    );
  }
}
