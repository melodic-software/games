import { basename } from "node:path";

import layout from "../layout.json" with { type: "json" };
import type { Report } from "../report.ts";
import {
  filesIn,
  filesMatching,
  isOfFormats,
  isText,
  lineOf,
  matches,
  type Piece,
  type Repository,
  readCapability,
  readText,
} from "../repository.ts";

const manifest = "capability.json";
const besidePackage = [manifest, "package.json", "README.md"];

export function checkCapabilities(repository: Repository, report: Report): void {
  for (const name of repository.capabilities) {
    checkContents(repository, name, report);
  }
  for (const piece of repository.pieces) {
    checkPiece(repository, piece, report);
  }
  const shared = sharedCode(repository);
  checkEngineNames(repository, shared, report);
  checkGameNames(repository, shared, report);
}

function checkContents(repository: Repository, name: string, report: Report): void {
  const folder = `capabilities/${name}`;
  const isPackage = repository.files.includes(`${folder}/package.json`);
  const atTop = isPackage ? besidePackage : [manifest];
  for (const path of filesIn(repository, folder)) {
    const [first = "", ...rest] = path.slice(folder.length + 1).split("/");
    if (rest.length === 0 && !atTop.includes(first)) {
      report.refuse(
        path,
        "lies loose in a capability",
        "Move it into the folder that uses it, such as commands, core, node, browser, or one named after an engine",
      );
    }
    if (first === "contract" && !/\.(schema|example)\.json$/.test(path)) {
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
        `${folder}/capability.json`,
        `names a piece that is not here: "${host}"`,
        "Correct the name, or take it out",
      );
    }
  }
  const libraries = pieces.filter(({ host }) => host !== "command");
  if (libraries.length > 1 && filesIn(repository, `${folder}/contract`).length === 0) {
    report.refuse(
      folder,
      "has several pieces with nothing they agree on",
      `Describe what they share in ${folder}/contract/<name>.schema.json, with an example`,
    );
  }
}

function checkPiece(
  repository: Repository,
  { folder, host, capability, engine }: Piece,
  report: Report,
): void {
  const { root } = repository;
  if (!readCapability(root, capability).pieces[host]) {
    report.refuse(
      folder,
      `is not named in capabilities/${capability}/capability.json, so nobody would notice when its tests fail`,
      `Add "${host}" to "pieces", with the command that tests it, or, if it has no tests, with "notTested" and the reason`,
    );
  }
  const wanted = host === "typescript" ? "package.json" : engine?.toolFile;
  if (wanted && filesMatching(repository, folder, [wanted]).length === 0) {
    report.refuse(folder, "cannot be used by anybody", `Add ${wanted}`);
  }
  const hasContract = filesIn(repository, `capabilities/${capability}/contract`).length > 0;
  const readsContract = filesIn(repository, folder).some(
    (path) =>
      !isOfFormats(path) && isText(root, path) && readText(root, path).includes("../contract/"),
  );
  if (hasContract && !readsContract) {
    report.refuse(
      folder,
      "never reads the examples in ../contract/, so it may drift away from the other pieces",
      "Use an example in one of its tests",
    );
  }
}

interface File {
  readonly path: string;
  readonly text: string;
}

function sharedCode({ root, files, engines }: Repository): File[] {
  const notShared = [
    "architecture/engines/**",
    "architecture/*.test.ts",
    "capabilities/README.md",
    "capabilities/*/capability.json",
    ...[...engines.keys()]
      .filter((id) => !layout.foldersOfPackages.includes(id))
      .map((id) => `capabilities/*/${id}/**`),
  ];
  return files
    .filter(
      (path) =>
        matches(path, ["architecture/**", "capabilities/**"]) &&
        !matches(path, notShared) &&
        isText(root, path),
    )
    .map((path) => ({ path, text: readText(root, path) }));
}

function checkEngineNames({ engines }: Repository, shared: File[], report: Report): void {
  for (const [id, engine] of engines) {
    if (engine.namesInCode.length === 0) {
      continue;
    }
    const inSmallLetters = `["'\`/_]${id}|(?<![A-Za-z])${id}["'\`/_A-Z]`;
    const names = [...engine.namesInCode, `\\b${id.toUpperCase()}_`, inSmallLetters];
    const pattern = new RegExp(names.join("|"));
    for (const { path, text } of shared) {
      const found = pattern.exec(text);
      if (found) {
        report.refuse(
          `${path}:${lineOf(text, found.index)}`,
          `is shared by every engine, but names one: ${engine.name}`,
          `Move that part to ${path.startsWith("capabilities/") ? `capabilities/${path.split("/")[1]}/${id}/` : `architecture/engines/${id}/engine.json`}, and keep only what is true for all`,
        );
      }
    }
  }
}

/** Games are often called by an everyday word, so only a line that also speaks of a game counts. */
function checkGameNames({ homes }: Repository, shared: File[], report: Report): void {
  const games = homes.filter(({ kind }) => kind !== "starter").map(({ folder }) => folder);
  for (const { path, text } of shared) {
    for (const [index, line] of text.split("\n").entries()) {
      const known = games.find((folder) =>
        ['"', "'", "`"].some((mark) => line.includes(`${mark}${basename(folder)}${mark}`)),
      );
      if (known && /game/i.test(line)) {
        report.refuse(
          `${path}:${index + 1}`,
          `is shared, but knows one game: ${known}`,
          "Let the game hand in what is special about it. In an example, use an invented name",
        );
      }
    }
  }
}
