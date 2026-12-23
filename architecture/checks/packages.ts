import { isBuiltin } from "node:module";
import { isDeepStrictEqual } from "node:util";

import type { Report } from "../report.ts";
import {
  filesIn,
  lineOf,
  type Package,
  type Repository,
  readJson,
  readText,
  scope,
} from "../repository.ts";

const kinds = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const runOnInstall = ["preinstall", "install", "postinstall", "prepare"];
const importedName =
  /(?:^|;)[^\S\n]*(?:import\s*|(?:import|export|\})[^"'\n]*\bfrom\s*)["']([^"'\n]+)["']|\b(?:import|require)\(\s*["']([^"'\n]+)["']/gm;

/** What npm knows about games and tools has to agree with what they really use. */
export function checkPackages(repository: Repository, report: Report): void {
  const { files, packages, root } = repository;
  const locked = files.includes("package-lock.json")
    ? readJson(root, "package-lock.json").packages
    : {};
  for (const one of packages) {
    checkTwin(one, packages, report);
    checkScripts(one, report);
    checkAsked(repository, one, report);
    checkImports(repository, one, report);
    if (!files.includes(`${one.folder}/package-lock.json`)) {
      checkLock(one, locked, report);
    }
  }
}

function checkTwin({ folder, name }: Package, packages: Package[], report: Report): void {
  const twin = packages.find((other) => other.name === name && other.folder < folder);
  if (twin) {
    report.refuse(
      `${folder}/package.json`,
      `has the name ${name}, and so has ${twin.folder}. npm would then install nothing at all`,
      "Give one of them another name",
    );
  }
}

function checkScripts({ folder, manifest }: Package, report: Report): void {
  const script = runOnInstall.find((name) => manifest["scripts"]?.[name]);
  if (script) {
    report.refuse(
      `${folder}/package.json`,
      `runs a program on the computer of everybody who installs this repository: "${script}"`,
      "Give the script another name, and run it when it is needed",
    );
  }
}

const askedBy = ({ manifest }: Package): Map<string, string> =>
  new Map(kinds.flatMap((kind) => Object.entries(manifest[kind] ?? {})));

function checkAsked(repository: Repository, one: Package, report: Report): void {
  const { pieces, packages, engines, homes } = repository;
  const path = `${one.folder}/package.json`;
  const own = pieces.find(({ folder }) => folder === one.folder);
  for (const [name, version] of askedBy(one)) {
    const folder = packages.find((other) => other.name === name)?.folder;
    const tool = pieces.find((piece) => piece.folder === folder);
    if (homes.some((home) => home.folder === folder)) {
      report.refuse(
        path,
        `asks for ${name}, which is no tool, but the game in ${folder}`,
        "Copy what you need. Every game and experiment must be free to change or disappear",
      );
    } else if (!tool && name.startsWith(scope) && !version.startsWith("https://")) {
      report.refuse(
        path,
        `asks for ${name}, which is no tool in capabilities/. npm would look for a stranger's package of that name`,
        "Correct the name, or give the full address of a released file",
      );
    } else if (!own && tool?.host === "command") {
      report.refuse(
        path,
        `builds a command into a game: ${name}`,
        "A game uses libraries. Run commands from a shell",
      );
    } else if (own && tool && engines.has(tool.host) && tool.host !== own.host) {
      report.refuse(
        path,
        `asks for ${name}, which works only with ${tool.host}`,
        "A piece may use pieces that fit every engine, and pieces for its own engine",
      );
    }
  }
}

/** The clean copy finds packages that a neighbor asked for, so what is imported is compared by name. */
function checkImports(repository: Repository, one: Package, report: Report): void {
  const known = new Set([one.name, ...askedBy(one).keys()]);
  const code = filesIn(repository, one.folder).filter((path) => /\.[cm]?[jt]sx?$/.test(path));
  for (const path of code) {
    const text = readText(repository.root, path);
    for (const { index, 1: first, 2: second } of text.matchAll(importedName)) {
      const address = first ?? second ?? "";
      const [name = ""] = /^(?:@[^/]+\/)?[^/]+/.exec(address) ?? [];
      const isPackage = !/^[./#~]|^@\/|:/.test(address) && !isBuiltin(address);
      if (isPackage && !known.has(name)) {
        report.refuse(
          `${path}:${lineOf(text, index)}`,
          `uses ${name}, which its package.json does not ask for. It would break as soon as the game that asks for it is gone`,
          `Run: npm install ${name} --workspace ${one.folder}. If it is a game, copy what you need instead`,
        );
      }
    }
  }
}

function checkLock(
  { folder, name, manifest }: Package,
  locked: Record<string, Record<string, unknown> | undefined>,
  report: Report,
): void {
  const entry = locked[folder];
  const isCurrent =
    locked[`node_modules/${name}`]?.["resolved"] === folder &&
    kinds.every((kind) => isDeepStrictEqual(entry?.[kind] ?? {}, manifest[kind] ?? {}));
  if (!isCurrent) {
    report.refuse(
      `${folder}/package.json`,
      "does not match package-lock.json, so a fresh copy of the repository could not be installed",
      "Run: npm install, and commit package-lock.json",
    );
  }
}
