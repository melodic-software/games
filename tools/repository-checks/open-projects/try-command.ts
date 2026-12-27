import type { Report } from "../report.ts";
import { run } from "../run.ts";

const patience = 60;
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

/** Runs one command of a game or a tool. False when it failed or could not run. */
export function tryCommand(command: Command, place: Place, report: Report): boolean {
  const { words, mustNotSay = [], blockedWhen = [], isTest = false } = command;
  const [first = "", ...parameters] = words.map((word) => word.replace("{program}", place.program));
  const { status, output, errors, isMissing, isTooSlow } = run(first, parameters, {
    cwd: place.cwd,
    seconds: patience,
    env: {
      ...process.env,
      NODE_TEST_CONTEXT: undefined,
      npm_config_loglevel: undefined,
      ...place.settings,
    },
  });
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
    const reason = bad.length > 0 ? [...new Set(bad)].slice(0, 5) : explain(lines);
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
      `What some tests of "${spoken}" would show. They did not run: ${[...new Set(told)].slice(0, 5).join(". ")}`,
    );
  }
}

/** The lines around the first one that names an error, without the inner workings of the program. */
function explain(lines: string[]): string[] {
  const told = lines.filter((line) => line.trim() !== "" && !/^\s+at |^> /.test(line));
  const first = told.findIndex((line) => /error|could not|cannot|not ok|✖|failed/i.test(line));
  return told.slice(Math.max(first, 0), Math.max(first, 0) + 6);
}
