import { realpathSync } from "node:fs";
import { text } from "node:stream/consumers";

import { checkTypes } from "../check-types.ts";
import { checkCopies } from "../checks/duplicate-code.ts";
import { checkSecrets } from "../checks/secrets.ts";
import { readCommandLine } from "../command-line.ts";
import { inspect } from "../inspect.ts";
import { openProjects, testTools } from "../open-projects/open-projects.ts";
import { readPush } from "../outgoing-commits.ts";
import { hiderFor } from "../private-words.ts";
import { Report } from "../report.ts";
import { house, isPublic } from "../repository.ts";
import { isHookInstalled, runBeside } from "../run.ts";

const help = `Looks at every file, checks types, runs every test and opens every project.

  npm run check
  npm run check -- --files-only                    only looks at files, in about a second
  npm run check -- games/<name>                    opens only that game
  npm run check -- --root <a private repository>   checks another repository in the same way
  npm run check -- --files-only --before-push      for the hook: Git tells it which branches will be pushed
`;
const { values, positionals } = readCommandLine(
  {
    root: { type: "string", default: house },
    "files-only": { type: "boolean", default: false },
    "before-push": { type: "boolean", default: false },
  },
  help,
);
const root = realpathSync(values.root);
const hide = hiderFor(root);
const report = new Report(hide);
const started = Date.now();

const say = (news: string): void => {
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  process.stdout.write(`${seconds.padStart(6)} s  ${hide(news)}\n`);
};

async function testChecks(): Promise<void> {
  const { status, output } = await runBeside("npm", ["run", "--silent", "tests"], house);
  if (status === 0) {
    say("The checks catch what they should");
  } else {
    process.stdout.write(output);
    report.refuse("The checks", "fail their own tests, see above", "Correct it: npm run tests");
  }
}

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
const repository = await inspect(root, report, told ? readPush(told) : undefined);
if (repository) {
  checkSecrets(repository, report);
  checkCopies(repository, report);
  namePlainGaps();
  say(`${repository.files.length} files looked at`);
} else {
  report.cannotCheck(
    "Everything else",
    "What the other checks would find. They trust the files named above, so they wait until those are right",
  );
}
if (repository && !values["files-only"]) {
  if (checkTypes(repository, report)) {
    say("Types fit");
  }
  const testing = root === house ? testChecks() : undefined;
  say(`Shared tools tested: ${testTools(repository, report).join(", ") || "none"}`);
  say(
    `Opened from a clean copy: ${openProjects(repository, report, positionals).join(", ") || "none"}`,
  );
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
