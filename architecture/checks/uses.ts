import { importsIn, isCode } from "../imports.ts";
import type { Report } from "../report.ts";
import { filesIn, isText, matches, type Repository, readText } from "../repository.ts";

const promisedTest = /\b(?:describe|it|suite|test)\.todo\(|\btodo:\s*(?:true\b|["'`])/;
const proofless = [
  "**/*.{license,md}",
  "**/{package,package-lock}.json",
  "**/*.{spec,test}.*",
  "**/fixtures/**",
];

/** A part may be shared with one use or none. What it promises to test must be tested. */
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
}

/** Which games, experiments and other parts build on this part. A starter, a test, and whoever only promises tests do not count. */
export function realUsers(repository: Repository, name: string): string[] {
  const { homes, packages, pieces, root } = repository;
  const own = `capabilities/${name}/`;
  const names = packages
    .filter(({ folder }) => `${folder}/`.startsWith(own))
    .map((one) => one.name);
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
  ].filter(({ folder }) => !`${folder}/`.startsWith(own));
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
