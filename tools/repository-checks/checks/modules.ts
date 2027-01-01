import type { Report } from "../report.ts";
import {
  filesIn,
  isOfFormats,
  isText,
  type Piece,
  type Repository,
  readCapability,
  readText,
} from "../repository.ts";

const manifest = "module.json";
const besidePackage = [manifest, "package.json"];

export function checkCapabilities(repository: Repository, report: Report): void {
  for (const name of repository.capabilities) {
    checkContents(repository, name, report);
  }
  for (const piece of repository.pieces) {
    checkPiece(repository, piece, report);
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
        "lies loose in a capability",
        "Move it into the folder that uses it, such as commands, core, node, browser, or one named after a language",
      );
    }
    if (first === "schemas" && !/\.(schema|example)\.json$/.test(path)) {
      report.refuse(
        path,
        "is in a contract, which holds only formats and examples",
        "Move it into a piece",
      );
    }
  }
  const pieces = repository.pieces.filter(({ capability }) => capability === name);
  for (const host of Object.keys(readCapability(repository.root, name).pieces)) {
    if (!pieces.some((piece) => piece.host === host)) {
      report.refuse(
        `${folder}/module.json`,
        `names a piece that is not here: "${host}"`,
        "Correct the name, or take it out",
      );
    }
  }
  const libraries = pieces.filter(({ host }) => host !== "command");
  if (libraries.length > 1 && filesIn(repository, `${folder}/schemas`).length === 0) {
    report.refuse(
      folder,
      "has several pieces with nothing they agree on",
      `Describe what they share in ${folder}/schemas/<name>.schema.json, with an example`,
    );
  }
}

function checkPiece(
  repository: Repository,
  { folder, host, capability }: Piece,
  report: Report,
): void {
  const { root } = repository;
  if (!readCapability(root, capability).pieces[host]) {
    report.refuse(
      folder,
      `is not named in ${capability}/module.json, so nobody would notice when its tests fail`,
      `Add "${host}" to "pieces", with the command that tests it, or, if it has no tests, with "notTested" and the reason`,
    );
  }
  if (host === "typescript" && !repository.files.includes(`${folder}/package.json`)) {
    report.refuse(folder, "cannot be used by anybody", "Add package.json");
  }
  const hasContract = filesIn(repository, `${capability}/schemas`).length > 0;
  const readsContract = filesIn(repository, folder).some(
    (path) =>
      !isOfFormats(capability, path) &&
      isText(root, path) &&
      readText(root, path).includes("../schemas/"),
  );
  if (hasContract && !readsContract) {
    report.refuse(
      folder,
      "never reads the examples in ../schemas/, so it may drift away from the other pieces",
      "Use an example in one of its tests",
    );
  }
}
