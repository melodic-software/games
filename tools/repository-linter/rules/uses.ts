import { importsIn, isCode } from "../imports.ts";
import type { Report } from "../report.ts";
import {
  filesIn,
  isText,
  matches,
  type Repository,
  readText,
  selectedTargets,
  testFiles,
} from "../repository.ts";

const promisedTest = /\b(?:describe|it|suite|test)\.todo\(|\btodo:\s*(?:true\b|["'`])/;
const proofless = ["**/*.{license,md}", "**/{package,package-lock}.json", ...testFiles];

export function checkUses(repository: Repository, report: Report): void {
  for (const { folder } of selectedTargets(repository)) {
    for (const path of promisedTests(repository, folder)) {
      report.refuse(
        path,
        "promises a test that does not exist, so it looks tested and is not",
        'Write the test. What stays untested belongs in "notTested" in module.json',
      );
    }
  }
}

export function realUsers(repository: Repository, name: string): string[] {
  const { packages, targets, root } = repository;
  const own = `${name}/`;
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
  const others = targets.filter(({ folder }) => !`${folder}/`.startsWith(own));
  const users = others.filter(({ folder }) => {
    const proof = filesIn(repository, folder).filter(
      (path) => !matches(path, proofless) && isText(root, path),
    );
    return proof.some(isAskedForIn) && promisedTests(repository, folder).length === 0;
  });
  return [...new Set(users.map(({ module }) => module))];
}

const promisedTests = (repository: Repository, folder: string): string[] =>
  filesIn(repository, folder).filter(
    (path) =>
      matches(path, ["**/*.{spec,test}.*"]) && promisedTest.test(readText(repository.root, path)),
  );
