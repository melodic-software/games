import { realpathSync } from "node:fs";
import { availableParallelism } from "node:os";
import { basename } from "node:path";
import { text } from "node:stream/consumers";

import { checkTypes } from "../check-types.ts";
import { exitCodes, readCommandLine } from "../command-line.ts";
import { inspect } from "../inspect.ts";
import { mostWorkers, testTools } from "../open-projects/open-projects.ts";
import { type Outgoing, onlyTheBranch, readPush, whatIsCheckedOut } from "../outgoing-commits.ts";
import { hiderFor } from "../private-words.ts";
import { Report } from "../report.ts";
import { house, type Repository, selectedFiles } from "../repository.ts";
import { checkDeadCode } from "../rules/dead-code.ts";
import { isHookInstalled, millisecondsPerSecond, runBeside } from "../run.ts";
import { isInIndex, readStaged, Selection } from "../selection.ts";
import { readSettings, runs, type Settings, settingsFile, WrongSettings } from "../settings.ts";

const help = `Looks at every file, checks types and runs every test.

  npm run check
  npm run check -- --files-only                    only looks at files
  npm run check -- --skip-self-tests               skips re-running repository-linter tests
  npm run check -- --only tools                    runs only shared tool/library tests
  npm run check -- --only servers                  only checks types, and builds and tests the servers
  npm run check -- --tool-shard 1/2                runs one shard of shared tool/library tests: a
                                                   share of each large one, and some small ones whole
  npm run check -- --root <folder>                 checks another folder by its own repository-linter.json.
                                                   Without --files-only, this also runs the test commands
                                                   of that folder, so only use it on a folder you trust
  npm run check -- --root <folder> --dead-code     also runs the knip that is installed in that folder,
                                                   so only use it on a folder you trust
  npm run check -- --files-only --before-commit    for the commit hook: looks at what the staged files can
                                                   affect, and names what it left out
  npm run check -- --files-only --before-push      for the hook: Git tells it which branches will be pushed
`;
const { values } = readCommandLine(
  {
    root: { type: "string", default: house },
    "files-only": { type: "boolean", default: false },
    "before-commit": { type: "boolean", default: false },
    "before-push": { type: "boolean", default: false },
    "skip-self-tests": { type: "boolean", default: false },
    only: { type: "string", default: "" },
    "tool-shard": { type: "string", default: "" },
    "dead-code": { type: "boolean", default: false },
  },
  help,
);
const isWanted = (...targets: string[]): boolean => ["", ...targets].includes(values.only);
if (!isWanted("servers", "tools")) {
  process.stderr.write(`Unknown --only target "${values.only}" (expected "servers" or "tools").\n`);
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
const isBeforeCommit = values["before-commit"];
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

const testRules = (): Promise<void> =>
  runOwnTests({
    script: "tests",
    good: "The rules catch what they should",
    where: "The rules",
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
    "Style, spelling, lint and secrets. Run Checks looks at those on GitHub, and the commit hook looks at the files you commit",
  );
  if (!process.env["CI"] && !isBeforeCommit && !isHookInstalled(root)) {
    report.cannotCheck(
      "This computer",
      "Whether a commit is looked at before it is made. The hook is missing. Run: npx lefthook install",
    );
  }
}

function requireSettings(): Settings {
  try {
    return readSettings(root);
  } catch (error) {
    if (!(error instanceof WrongSettings)) {
      throw error;
    }
    process.stderr.write(`${hide(error.message)}\n`);
    process.exit(exitCodes.wrongRequest);
  }
}

const howToLookAtAll = "Without --before-commit, this command looks at that too";

function nameSettingsNotStaged(differOnDisk: readonly string[]): void {
  if (differOnDisk.includes(settingsFile) || !isInIndex(root, settingsFile)) {
    report.cannotCheck(
      settingsFile,
      "What the staged settings say. The file on disk is another version, and it was used. Stage it, or put the staged version back",
    );
  }
}

const isManifest = (path: string): boolean => /^(?:module|package)\.json$/.test(basename(path));

function selectStaged(): Selection {
  const { paths, differOnDisk } = readStaged(root);
  nameSettingsNotStaged(differOnDisk);
  const selection = paths.includes(settingsFile)
    ? Selection.everythingInIndex
    : new Selection(paths);
  for (const path of differOnDisk.filter((one) => one !== settingsFile)) {
    if (selection.includes(path)) {
      report.cannotCheck(
        path,
        "What is staged. The file on disk is another version. Stage it again, or put the staged version back",
      );
    } else if (isManifest(path)) {
      report.cannotCheck(
        path,
        "What Git holds. The file on disk is another version, and the rules that rely on manifests used it",
      );
    }
  }
  return selection;
}

function nameWhatWaits(repository: Repository): void {
  const others = repository.files.length - selectedFiles(repository).length;
  if (others > 0) {
    report.cannotCheck(`${others} files`, `What this commit does not touch. ${howToLookAtAll}`);
  }
  report.cannotCheck(
    "Every file",
    `Whether anything is unused, and what earlier commits hold. ${howToLookAtAll}`,
  );
}

async function readOutgoing(): Promise<Outgoing> {
  if (isBeforeCommit) {
    return onlyTheBranch(root);
  }
  const told = values["before-push"] ? await text(process.stdin) : "";
  return told ? readPush(told) : whatIsCheckedOut(root);
}

const settings = requireSettings();
const selection = isBeforeCommit ? selectStaged() : Selection.everything;
const outgoing = await readOutgoing();
const isKnipTrusted = root === house || values["dead-code"];
const isDeadCodeWanted = runs(settings, "dead-code") && !isBeforeCommit;
if (isDeadCodeWanted && !isKnipTrusted) {
  report.cannotCheck(
    "Every file",
    "Whether a file, an export or a dependency is unused. That runs the knip of this folder. If you trust the folder, add: --dead-code",
  );
}
const deadCode = checkDeadCode({ root }, report, { enabled: isDeadCodeWanted && isKnipTrusted });
const repository = await inspect(root, report, { outgoing, selection, settings });
if (repository) {
  namePlainGaps();
  if (isBeforeCommit) {
    nameWhatWaits(repository);
  }
  say(`${selectedFiles(repository).length} of ${repository.files.length} files looked at`);
} else {
  report.cannotCheck(
    "Everything else",
    "What the other rules would find. They trust the files named above, so they wait until those are right",
  );
}
await deadCode;
if (repository && !values["files-only"]) {
  if (isWanted("servers", "tools") && checkTypes(repository, report)) {
    say("Types fit");
  }
  const testing = root === house && !values["skip-self-tests"] ? testRules() : undefined;
  if (availableParallelism() === 1) {
    await testing;
  }
  const areServersWanted = isWanted("servers") && root === house;
  const suitesBesideWorkers = [testRules, testServers].length;
  const hasRoomForServers = availableParallelism() >= mostWorkers + suitesBesideWorkers;
  const serving = areServersWanted && hasRoomForServers ? testServers() : undefined;
  if (isWanted("tools")) {
    const tested = await testTools(repository, report, toolShard);
    say(`Shared tools tested: ${tested.join(", ") || "none"}`);
  }
  if (areServersWanted && !hasRoomForServers) {
    await testServers();
  }
  await Promise.all([testing, serving]);
}
report.print();
const { problems, gaps } = report;
process.stdout.write(
  problems.length > 0
    ? `\nREFUSED: ${problems.length} to correct.\n`
    : `\nGOOD, apart from ${gaps.size} things that were not checked.\n`,
);
process.exitCode = problems.length > 0 ? 1 : 0;
