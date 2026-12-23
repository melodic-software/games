import { basename } from "node:path";

import type { Report } from "../report.ts";
import {
  filesIn,
  isText,
  lineOf,
  matches,
  type Piece,
  type Repository,
  readJson,
  readText,
  scope,
} from "../repository.ts";

export function checkCapabilities(repository: Repository, report: Report): void {
  for (const name of repository.capabilities) {
    checkContents(repository, name, report);
  }
  for (const piece of repository.pieces) {
    checkPiece(repository, piece, report);
  }
  checkCircles(repository, report);
  const shared = sharedCode(repository);
  checkEngineNames(repository, shared, report);
  checkGameNames(repository, shared, report);
}

function checkContents(repository: Repository, name: string, report: Report): void {
  const folder = `capabilities/${name}`;
  for (const path of filesIn(repository, folder)) {
    const [first = "", ...rest] = path.slice(folder.length + 1).split("/");
    if (rest.length === 0 && first !== "capability.json") {
      report.refuse(
        path,
        "lies loose in a capability",
        "Move it into the piece that uses it, such as command, typescript, or a folder named after an engine",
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
  for (const host of Object.keys(readJson(repository.root, `${folder}/capability.json`).pieces)) {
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
  { folder, host, capability }: Piece,
  report: Report,
): void {
  const { root, engines } = repository;
  const manifest = `capabilities/${capability}/capability.json`;
  if (!readJson(root, manifest).pieces[host]) {
    report.refuse(
      folder,
      `is not named in ${manifest}, so nobody would notice when its tests fail`,
      `Add "${host}" to "pieces", with the command that tests it, or, if it has no tests, with "notTested" and the reason`,
    );
  }
  const files = filesIn(repository, folder);
  const wanted = host === "typescript" ? "package.json" : engines.get(host)?.toolFile;
  if (wanted && !files.some((path) => matches(path.slice(folder.length + 1), [wanted]))) {
    report.refuse(folder, "cannot be used by anybody", `Add ${wanted}`);
  } else if (host === "typescript") {
    const { name, exports } = readJson(root, `${folder}/package.json`);
    if (name !== `${scope}${capability}` || exports !== "./index.ts") {
      report.refuse(
        `${folder}/package.json`,
        "gives the tool another name or another door than the rest",
        `Write "name": "${scope}${capability}" and "exports": "./index.ts"`,
      );
    }
  }
  const hasContract = filesIn(repository, `capabilities/${capability}/contract`).length > 0;
  const readsContract = files.some(
    (path) => isText(root, path) && readText(root, path).includes("../contract/"),
  );
  if (hasContract && !readsContract) {
    report.refuse(
      folder,
      "never reads the examples in ../contract/, so it may drift away from the other pieces",
      "Use an example in one of its tests",
    );
  }
}

function usedBy(repository: Repository, name: string): string[] {
  const asked = repository.packages
    .filter(({ folder }) => folder.startsWith(`capabilities/${name}/`))
    .flatMap(({ manifest }) => Object.keys(manifest["dependencies"] ?? {}))
    .flatMap((wanted) => repository.packages.find((one) => one.name === wanted)?.folder ?? [])
    .map((folder) => folder.split("/")[1] ?? "");
  const contracts = filesIn(repository, `capabilities/${name}/contract`).flatMap((path) =>
    [...readText(repository.root, path).matchAll(/"\$ref": "\.\.\/\.\.\/([^/]+)\//g)].map(
      ([, other = ""]) => other,
    ),
  );
  return [...new Set([...asked, ...contracts])].filter((other) => other !== name);
}

/** Each capability is followed once, so the time does not explode when tools use many tools. */
function checkCircles(repository: Repository, report: Report): void {
  const uses = new Map(repository.capabilities.map((name) => [name, usedBy(repository, name)]));
  const done = new Set<string>();
  const follow = (path: string[]): void => {
    const name = path.at(-1) ?? "";
    for (const next of uses.get(name) ?? []) {
      if (path.includes(next)) {
        report.refuse(
          `capabilities/${next}`,
          `needs itself: ${[...path.slice(path.indexOf(next)), next].join(" -> ")}`,
          "Move what both need into one of them, or into a third",
        );
      } else if (!done.has(next)) {
        follow([...path, next]);
      }
    }
    done.add(name);
  };
  for (const name of repository.capabilities.filter((one) => !done.has(one))) {
    follow([name]);
  }
}

function sharedCode({ root, files, engines }: Repository): string[] {
  const notShared = [
    "architecture/engines/**",
    "architecture/*.test.ts",
    "capabilities/README.md",
    "capabilities/*/capability.json",
    ...[...engines.keys()].map((id) => `capabilities/*/${id}/**`),
  ];
  return files.filter(
    (path) =>
      matches(path, ["architecture/**", "capabilities/**"]) &&
      !matches(path, notShared) &&
      isText(root, path),
  );
}

function checkEngineNames(repository: Repository, shared: string[], report: Report): void {
  for (const [id, engine] of repository.engines) {
    const inSmallLetters = `["'\`/_]${id}|(?<![A-Za-z])${id}["'\`/_A-Z]`;
    const names = [...engine.namesInCode, `\\b${id.toUpperCase()}_`, inSmallLetters];
    for (const path of engine.namesInCode.length > 0 ? shared : []) {
      const text = readText(repository.root, path);
      const found = new RegExp(names.join("|")).exec(text);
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
function checkGameNames({ root, homes }: Repository, shared: string[], report: Report): void {
  const games = homes.filter(({ kind }) => kind !== "starter").map(({ folder }) => folder);
  for (const path of shared) {
    for (const [index, line] of readText(root, path).split("\n").entries()) {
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
