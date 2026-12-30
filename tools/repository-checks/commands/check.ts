import { realpathSync } from "node:fs";
import { availableParallelism } from "node:os";
import { text } from "node:stream/consumers";

import { checkTypes } from "../check-types.ts";
import { checkDeadCode } from "../checks/dead-code.ts";
import { checkCopies } from "../checks/duplicate-code.ts";
import { checkPorts } from "../checks/ports.ts";
import { checkSecrets } from "../checks/secrets.ts";
import { exitCodes, readCommandLine } from "../command-line.ts";
import { inspect, openCode } from "../inspect.ts";
import { openProjects, testTools } from "../open-projects/open-projects.ts";
import { readPush, whatIsCheckedOut } from "../outgoing-commits.ts";
import { hiderFor } from "../private-words.ts";
import { Report } from "../report.ts";
import { house, isPublic, listFiles } from "../repository.ts";
import { isHookInstalled, millisecondsPerSecond, runBeside } from "../run.ts";

const help = `Looks at every file, checks types, runs every test and opens every project.

  npm run check
  npm run check -- --files-only                    only looks at files
  npm run check -- --only code --root <folder>     only checks ports that two files claim and copied code
  npm run check -- --skip-self-tests               skips re-running repository-checks tests
  npm run check -- --only tools                    runs only shared tool/library tests
  npm run check -- --only servers                  only checks types, and builds and tests the servers
  npm run check -- --only projects                 runs only game/starter clean-copy checks
  npm run check -- --tool-shard 1/2                runs one shard of shared tool/library tests
  npm run check -- games/<name>                    opens only that game
  npm run check -- --root <a private repository>   checks another repository in the same way
  npm run check -- --files-only --before-push      for the hook: Git tells it which branches will be pushed
`;
const { values, positionals } = readCommandLine(
  {
    root: { type: "string", default: house },
    "files-only": { type: "boolean", default: false },
    "before-push": { type: "boolean", default: false },
    "skip-self-tests": { type: "boolean", default: false },
    only: { type: "string", default: "" },
    "tool-shard": { type: "string", default: "" },
  },
  help,
);
const codeOnly = values.only === "code";
const isWanted = (...targets: string[]): boolean => ["", ...targets].includes(values.only);
if (!isWanted("code", "projects", "servers", "tools")) {
  process.stderr.write(
    `Unknown --only target "${values.only}" (expected "code", "projects", "servers" or "tools").\n`,
  );
  process.exit(exitCodes.wrongRequest);
}
const toolShard = (() => {
  if (values["tool-shard"] === "") {
    return undefined;
  }
  const [, indexText, totalText] = /^(\d+)\/(\d+)$/.exec(values["tool-shard"]) ?? [];
  const index = Number(indexText);
  const total = Number(totalText);
  if (!index || !total || index > total) {
    process.stderr.write(
      `Invalid --tool-shard "${values["tool-shard"]}" (expected <index>/<total>, e.g. 1/2).\n`,
    );
    process.exit(exitCodes.wrongRequest);
  }
  return { index, total };
})();
const root = realpathSync(values.root);
const hide = hiderFor(root);
const report = new Report(hide);
const started = Date.now();

const say = (news: string): void => {
  const seconds = ((Date.now() - started) / millisecondsPerSecond).toFixed(1);
  process.stdout.write(`${seconds.padStart(6)} s  ${hide(news)}\n`);
};

interface OwnTests {
  readonly script: string;
  readonly good: string;
  readonly where: string;
  readonly bad: string;
}

async function runOwnTests({ script, good, where, bad }: OwnTests): Promise<void> {
  const { status, output } = await runBeside("npm", ["run", "--silent", script], house);
  if (status === 0) {
    say(good);
  } else {
    process.stdout.write(output);
    report.refuse(where, `${bad}, see above`, `Correct it: npm run ${script}`);
  }
}

const testChecks = (): Promise<void> =>
  runOwnTests({
    script: "tests",
    good: "The checks catch what they should",
    where: "The checks",
    bad: "fail their own tests",
  });

const testServers = (): Promise<void> =>
  runOwnTests({
    script: "check:servers",
    good: "The servers build and pass their tests",
    where: "The servers",
    bad: "do not build, or fail a test",
  });

function namePlainGaps(): void {
  report.cannotCheck(
    "Every file",
    "Style, spelling and lint. Run Checks looks at those on GitHub, and the commit hook looks at the files you commit",
  );
  if (!isPublic(root)) {
    report.cannotCheck(root, "Whether only you can read this repository. GitHub shows it");
  } else if (!process.env["CI"] && !isHookInstalled(root)) {
    report.cannotCheck(
      "This computer",
      "Whether a commit is looked at before it is made. The hook is missing. Run: npx lefthook install",
    );
  }
}

const told = values["before-push"] ? await text(process.stdin) : "";
const outgoing = told ? readPush(told) : whatIsCheckedOut(root);
const otherPrograms = codeOnly
  ? []
  : [
      checkSecrets({ root, files: listFiles(root), outgoing }, report),
      checkDeadCode({ root }, report, { enabled: root === house }),
    ];
const repository = codeOnly ? undefined : await inspect(root, report, outgoing);
const code = codeOnly ? openCode(root, report) : repository;
if (repository) {
  namePlainGaps();
}
if (code) {
  checkPorts(code, report);
  checkCopies(code, report);
  say(`${code.files.length} files looked at`);
} else {
  report.cannotCheck(
    "Everything else",
    "What the other checks would find. They trust the files named above, so they wait until those are right",
  );
}
await Promise.all(otherPrograms);
if (repository && !values["files-only"]) {
  if (isWanted("servers", "tools") && checkTypes(repository, report)) {
    say("Types fit");
  }
  const testing = root === house && !values["skip-self-tests"] ? testChecks() : undefined;
  if (availableParallelism() === 1) {
    await testing;
  }
  if (isWanted("tools")) {
    const tested = await testTools(repository, report, toolShard);
    say(`Shared tools tested: ${tested.join(", ") || "none"}`);
  }
  if (isWanted("servers") && root === house) {
    await testServers();
  }
  if (isWanted("projects")) {
    say(
      `Opened from a clean copy: ${openProjects(repository, report, positionals).join(", ") || "none"}`,
    );
  }
  await testing;
}
report.print();
const { problems, gaps } = report;
process.stdout.write(
  problems.length > 0
    ? `\nREFUSED: ${problems.length} to correct.\n`
    : `\nGOOD, apart from ${gaps.size} things that were not checked.\n`,
);
process.exitCode = problems.length > 0 ? 1 : 0;
