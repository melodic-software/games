import type { BrowserContext } from "playwright-core";

import { keepSignIns } from "./keep-sign-ins.ts";
import { codeOf, openSignInFile, signInFilePath } from "./sign-in-file.ts";

type Environment = NodeJS.ProcessEnv;

const isTest = (env: Environment): boolean =>
  Boolean(env["NODE_TEST_CONTEXT"] || env["CI"] || env["NODE_ENV"] === "test");

// Why: Playwright then writes down everything that it sends to the browser, sign-ins too.
const isLogged = (env: Environment): boolean => /(?:^|[\s,])(?:\*|pw)/.test(env["DEBUG"] ?? "");

/** The one door to the file of the person. A window opens without the sign-ins rather than not at all. */
export async function keepSignInsOfPerson(
  context: BrowserContext,
  cleanUp: AsyncDisposableStack,
  tell: (problem: string) => void = (problem) => process.emitWarning(problem),
): Promise<void> {
  if (isTest(process.env)) {
    return;
  }
  if (isLogged(process.env)) {
    tell("DEBUG makes Playwright write down what it does, so this window has no kept sign-ins.");
    return;
  }
  const path = signInFilePath();
  try {
    await keepSignIns({ context, path, tell, file: openSignInFile(path, tell) }, cleanUp);
  } catch (error) {
    tell(`This window has no kept sign-ins (${codeOf(error)}): ${path}`);
  }
}
