import { basename } from "node:path/posix";

import { isCode } from "../imports.ts";
import type { Report } from "../report.ts";
import {
  filesIn,
  isText,
  lineOf,
  type Package,
  type Repository,
  readText,
  scope,
  selectedTargets,
  type Target,
} from "../repository.ts";

const library = "./index.ts";
const findsFolderOfPackage =
  /\bdirname\(\s*(?:fileURLToPath\(\s*)?(?:import\.meta|require)\.resolve\(/;

export function checkDoors(repository: Repository, report: Report): void {
  for (const target of repository.targets) {
    const own = repository.packages.find(({ folder }) => folder === target.folder);
    if (own) {
      checkDoor(repository, { target, own }, report);
    }
  }
  for (const { folder } of selectedTargets(repository)) {
    checkBackDoors(repository, folder, report);
  }
}

const nameOfTarget = ({ folder, module, host }: Target): string =>
  `${scope}${basename(module)}${host === "typescript" || folder === module ? "" : `-${host}`}`;

function checkDoor(
  repository: Repository,
  { target, own }: { target: Target; own: Package },
  report: Report,
): void {
  const { packages, settings } = repository;
  const path = `${target.folder}/package.json`;
  const name = nameOfTarget(target);
  const door: unknown = own.manifest["exports"];
  const main = typeof door === "string" ? door : own.manifest["exports"]?.["."];
  if (own.name !== name) {
    report.refuse(
      path,
      `has the name ${own.name}`,
      `Write "name": "${name}", as every module does`,
    );
  }
  const doors =
    target.folder === target.module
      ? settings.sourceSets.map((folder) => `./${folder}/index.ts`)
      : [library];
  if (target.host !== "command" && !doors.some((one) => one === main)) {
    report.refuse(
      path,
      "has another entry point than the rest, or none",
      `Write "exports": "${doors.join('" or "')}", and offer there what others may use`,
    );
  }
  const inside = codeBehindStar(repository, own);
  if (inside) {
    report.refuse(
      path,
      `has a star in an entry point, so ${inside} can be imported, and so can any code that comes later`,
      'Name each file of code that others may use in "exports". A star is for files such as pictures',
    );
  }
  const user = packages.find(
    ({ folder, manifest }) =>
      folder !== own.folder &&
      (manifest["dependencies"]?.[name] ?? manifest["devDependencies"]?.[name]),
  );
  if (!door && user) {
    report.refuse(
      path,
      `is used by ${user.folder}, and has no entry point, so every file in it can be imported`,
      'Name the files that others may use in "exports"',
    );
  }
}

function codeBehindStar(repository: Repository, { folder, manifest }: Package): string | undefined {
  const stars = addressesIn(manifest["exports"])
    .filter((address) => address.includes("*"))
    .map((address) => new RegExp(`^${address.split("*").map(RegExp.escape).join(".*")}$`));
  return filesIn(repository, folder)
    .filter(isCode)
    .map((path) => `.${path.slice(folder.length)}`)
    .find((path) => stars.some((star) => star.test(path)));
}

const addressesIn = (door: unknown): string[] =>
  typeof door === "string" ? [door] : Object.values(door ?? {}).flatMap(addressesIn);

function checkBackDoors(repository: Repository, folder: string, report: Report): void {
  for (const path of filesIn(repository, folder)) {
    const text = isText(repository.root, path) ? readText(repository.root, path) : "";
    const found = text.includes(`"${scope}`) ? findsFolderOfPackage.exec(text) : undefined;
    if (found) {
      report.refuse(
        `${path}:${lineOf(text, found.index)}`,
        "looks for the folder of a module, to read what lies behind its entry points",
        'Let that module offer what you need, in its index.ts or as one more file in its "exports"',
      );
    }
  }
}
