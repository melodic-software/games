import { importsIn, isCode } from "../imports.ts";
import type { Report } from "../report.ts";
import {
  filesIn,
  isText,
  matches,
  type Repository,
  readCapability,
  readText,
} from "../repository.ts";

const promisedTest = /\b(?:describe|it|suite|test)\.todo\(|\btodo:\s*(?:true\b|["'`])/;
const proofless = [
  "**/*.{license,md}",
  "**/{package,package-lock}.json",
  "**/*.{spec,test}.*",
  "**/fixtures/**",
];

/** A part is general because two uses agree on it, not because somebody hopes so. */
export function checkUses(repository: Repository, report: Report): void {
  for (const { folder } of repository.pieces) {
    for (const path of promisedTests(repository, folder)) {
      report.refuse(
        path,
        "promises a test that does not exist, so it looks tested and is not",
        'Write the test. What stays untested belongs in "notTested" in capability.json',
      );
    }
  }
  for (const name of repository.capabilities) {
    const isLibrary = repository.pieces.some(
      ({ capability, host }) => capability === name && host !== "command",
    );
    if (!isLibrary) {
      continue;
    }
    const users = realUsers(repository, name);
    if (users.length < 2) {
      sayHowFewUse(repository, { name, users }, report);
    }
  }
}

function sayHowFewUse(
  { root }: Repository,
  { name, users }: { name: string; users: string[] },
  report: Report,
): void {
  const folder = `capabilities/${name}`;
  const { provenBy } = readCapability(root, name);
  if (provenBy) {
    report.cannotCheck(folder, `Whether it fits a second real use. Proven by: ${provenBy}`);
    return;
  }
  report.refuse(
    folder,
    `has ${users.length === 0 ? "no real use" : `only one real use, ${users[0]},`} and does not say so`,
    'Keep it inside the one that uses it. If more uses are in private repositories, or the next one is known, say it in "provenBy" in capability.json. Never name a private game',
  );
}

/** Which games, experiments and other parts build on this part. A starter, a test, and whoever only promises tests do not count. */
export function realUsers(repository: Repository, name: string): string[] {
  const { homes, packages, pieces, root } = repository;
  const own = `capabilities/${name}/`;
  const names = packages.filter(({ folder }) => folder.startsWith(own)).map((one) => one.name);
  const isAskedForIn = (path: string): boolean => {
    const text = readText(root, path);
    return isCode(path)
      ? importsIn(text).some(({ address }) =>
          names.some((one) => `${address}/`.startsWith(`${one}/`)),
        )
      : [own, ...names.flatMap((one) => [`"${one}"`, `"${one}/`])].some((mark) =>
          text.includes(mark),
        );
  };
  const others = [
    ...homes
      .filter(({ kind }) => kind !== "starter")
      .map(({ folder }) => ({ folder, owner: folder })),
    ...pieces.map(({ folder, capability }) => ({ folder, owner: `capabilities/${capability}` })),
  ].filter(({ folder }) => !folder.startsWith(own));
  const users = others.filter(({ folder }) => {
    const proof = filesIn(repository, folder).filter(
      (path) => !matches(path, proofless) && isText(root, path),
    );
    return proof.some(isAskedForIn) && promisedTests(repository, folder).length === 0;
  });
  return [...new Set(users.map(({ owner }) => owner))];
}

const promisedTests = (repository: Repository, folder: string): string[] =>
  filesIn(repository, folder).filter(
    (path) =>
      matches(path, ["**/*.{spec,test}.*"]) && promisedTest.test(readText(repository.root, path)),
  );
