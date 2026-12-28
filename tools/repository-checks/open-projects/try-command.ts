import { nodeTestFlags } from "@melodic-software/command-runner/run-tests.ts";

import type { Report } from "../report.ts";
import { type Outcome, run, runAsync } from "../run.ts";

const patience = 120;
const mostBadLines = 5;
const mostReasonsLeftOut = 5;
const nothingRan = /\btests 0\b|no tests? (?:found|ran)|collected 0 items/i;
/** How test programs in many languages say how much they did. */
const saysHowMany =
  /\btests:?\s+[1-9]|\b[1-9]\d* (?:\w+ )?(?:tests?|passed|passing|ok)\b|passed:\s+[1-9]/i;

/** Such as "skipped 2", "2 skipped" or "Skipped: 2". */
const saysLeftOut =
  /\b(?:skipped|todo|ignored|disabled):?\s+[1-9]\d*\b|\b[1-9]\d* (?:\w+ )?(?:skipped|todo|ignored|disabled)\b/i;
/** Node writes the reason behind a test that it left out. */
const reasonLeftOut = /(?:\([\d.]+ms\) #|# (?:SKIP|TODO)) (?!(?:SKIP|TODO)$)(.+)$/;

export interface Command {
  readonly words: string[];
  readonly mustNotSay?: readonly string[];
  readonly blockedWhen?: readonly string[];
  readonly isTest?: boolean;
}

export interface Place {
  /** The game or the tool that the report is about. */
  readonly owner: string;
  readonly cwd: string;
  readonly program: string;
  readonly settings?: Record<string, string>;
}

function commandSpec(command: Command, place: Place) {
  const [first = "", ...rawParameters] = command.words.map((word) =>
    word.replace("{program}", place.program),
  );
  const parameters =
    first === "node" && rawParameters[0] === "--test"
      ? nodeTestFlags(rawParameters.slice(1))
      : rawParameters;
  const env = {
    ...process.env,
    NODE_TEST_CONTEXT: undefined,
    npm_config_loglevel: undefined,
    ...place.settings,
  };
  return { first, parameters, env };
}

function recordOutcome(
  outcome: Outcome,
  context: { readonly command: Command; readonly place: Place; readonly first: string },
  report: Report,
): boolean {
  const { command, place, first } = context;
  const { words, mustNotSay = [], blockedWhen = [], isTest = false } = command;
  const { status, output, errors, isMissing, isTooSlow } = outcome;
  const spoken = words.join(" ");
  if (isMissing) {
    report.cannotCheck(place.owner, `"${spoken}". ${first} is not on this computer`);
    return false;
  }
  if (isTooSlow) {
    report.refuse(
      place.owner,
      `was still not done after ${patience} seconds with "${spoken}"`,
      "Look for something that never ends, such as a test that waits for a point that never comes",
    );
    return false;
  }
  const lines = `${output}\n${errors}`.split("\n");
  if (lines.some((line) => blockedWhen.some((part) => line.includes(part)))) {
    report.cannotCheck(
      place.owner,
      "Whether it opens, and whether its test passes. This computer, or a sandbox around the agent, stops the engine. Try outside the sandbox",
    );
    return false;
  }
  const bad = lines.filter(
    (line) => mustNotSay.some((part) => line.includes(part)) || (isTest && nothingRan.test(line)),
  );
  if (status !== 0 || bad.length > 0) {
    const reason = bad.length > 0 ? [...new Set(bad)].slice(0, mostBadLines) : explain(lines);
    report.refuse(
      place.owner,
      `fails: "${spoken}" ended with ${status} and said:\n    ${reason.join("\n    ").trim() || "nothing"}`,
      "Correct what it names. It ran in a clean copy, so a file may be missing: git status --ignored shows what Git leaves out",
    );
    return false;
  }
  if (isTest) {
    nameWhatWasNotTested(lines, { spoken, owner: place.owner }, report);
  }
  return true;
}

/** Runs one command of a game or a tool. False when it failed or could not run. */
export function tryCommand(command: Command, place: Place, report: Report): boolean {
  const { first, parameters, env } = commandSpec(command, place);
  const outcome = run(first, parameters, { cwd: place.cwd, seconds: patience, env });
  return recordOutcome(outcome, { command, place, first }, report);
}

/** Runs one command asynchronously so independent suites execute in parallel. */
export async function tryCommandAsync(
  command: Command,
  place: Place,
  report: Report,
): Promise<boolean> {
  const { first, parameters, env } = commandSpec(command, place);
  const outcome = await runAsync(first, parameters, { cwd: place.cwd, seconds: patience, env });
  return recordOutcome(outcome, { command, place, first }, report);
}

function nameWhatWasNotTested(
  lines: string[],
  { spoken, owner }: { spoken: string; owner: string },
  report: Report,
): void {
  if (!lines.some((line) => saysHowMany.test(line))) {
    report.cannotCheck(
      owner,
      `Whether "${spoken}" tests anything. It ended well, but did not say how many tests passed`,
    );
  }
  const counts = lines.filter((line) => saysLeftOut.test(line));
  if (counts.length > 0) {
    const reasons = lines.flatMap((line) => reasonLeftOut.exec(line)?.[1] ?? []);
    const told = [...counts.map((line) => line.replace(/^\W+/, "")), ...reasons];
    report.cannotCheck(
      owner,
      `What some tests of "${spoken}" would show. They did not run: ${[...new Set(told)].slice(0, mostReasonsLeftOut).join(". ")}`,
    );
  }
}

const innerWorkings = /^\s+at |^> /;
const passedTest = /^\s*(?:✔|ok \d)/;
const failedTests = /^✖ failing tests:/;
const namesAnError = /error|could not|cannot|not ok|✖|failed/i;
const mostLinesOfCause = 6;
const mostLinesOfSummary = 12;

/** The first lines that name an error, and what a list of failed tests adds, without the inner workings. */
function explain(lines: string[]): string[] {
  const told = lines.filter(
    (line) => line.trim() !== "" && !innerWorkings.test(line) && !passedTest.test(line),
  );
  const summary = told.findIndex((line) => failedTests.test(line));
  const first = Math.max(
    told.findIndex((line) => namesAnError.test(line)),
    0,
  );
  if (summary < 0) {
    return told.slice(first, first + mostLinesOfCause);
  }
  return [
    ...told.slice(first, Math.min(first + mostLinesOfCause, summary)),
    ...told.slice(summary, summary + mostLinesOfSummary),
  ];
}
