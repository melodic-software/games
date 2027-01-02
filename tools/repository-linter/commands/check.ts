import { realpathSync } from "node:fs";
import { availableParallelism } from "node:os";
import { text } from "node:stream/consumers";

import { checkTypes } from "../check-types.ts";
import { exitCodes, readCommandLine } from "../command-line.ts";
import { inspect } from "../inspect.ts";
import { mostWorkers, testTools } from "../open-projects/open-projects.ts";
import {
  changedByPush,
  type Outgoing,
  onlyTheBranch,
  readPush,
  tipsElsewhere,
  whatIsCheckedOut,
} from "../outgoing-commits.ts";
import { hiderFor } from "../private-words.ts";
import { Report } from "../report.ts";
import { folderOfTheLinter, house, type Repository, selectedFiles } from "../repository.ts";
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
  npm run check -- --files-only --before-push      for the push hook: Git tells it which branches will be pushed.
                                                   Looks at what the files that they change can affect, and
                                                   names what it left out. The changes count from the merge base
                                                   with the default branch of the remote "origin". Looks at every
                                                   file if there is no merge base, or if a pushed commit is not
                                                   checked out

Both hooks look at every file if ${settingsFile} or a rule of this linter changed.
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
const isBeforePush = values["before-push"] && !isBeforeCommit;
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

const howToLookAtAll = (flag: string): string => `Without ${flag}, this command looks at that too`;

function nameSettingsNotStaged(differOnDisk: readonly string[]): void {
  if (differOnDisk.includes(settingsFile) || !isInIndex(root, settingsFile)) {
    report.cannotCheck(
      settingsFile,
      "The staged settings. The working tree has another version, and it was used. Stage it, or restore the staged version",
    );
  }
}

const changesTheRules = (path: string): boolean =>
  path === settingsFile || (path.startsWith(`${folderOfTheLinter}/`) && !path.endsWith(".test.ts"));

const selectChanged = (paths: readonly string[]): Selection =>
  paths.some(changesTheRules) ? Selection.everythingInIndex : new Selection(paths);

function selectStaged(): Selection {
  const { paths, differOnDisk } = readStaged(root);
  nameSettingsNotStaged(differOnDisk);
  const selection = selectChanged(paths);
  for (const path of differOnDisk.filter((one) => one !== settingsFile)) {
    report.cannotCheck(
      path,
      selection.includes(path)
        ? "The staged version. The working tree has another one. Stage it, or restore the staged version"
        : "The version in the index. The file has unstaged changes, and the rules used the working tree",
    );
  }
  return selection;
}

function selectPushed(pushed: Outgoing): Selection {
  const { paths, differOnDisk } = readStaged(root);
  const notCommitted = [...new Set([...paths, ...differOnDisk])];
  for (const path of notCommitted) {
    report.cannotCheck(
      path,
      "The committed version. The file has uncommitted changes, and the rules used the working tree",
    );
  }
  const elsewhere = tipsElsewhere(root, pushed);
  for (const commit of elsewhere) {
    report.cannotCheck(
      `Commit ${commit}`,
      "The files of a pushed commit that is not checked out. The rules used the working tree. Check the commit out, and run this command there",
    );
  }
  const changed = changedByPush(root, pushed);
  if (changed === undefined) {
    say(
      "No merge base with the default branch of origin, so every file is looked at. If origin has one, run: git remote set-head origin --auto",
    );
  }
  return changed === undefined || elsewhere.length > 0
    ? Selection.everythingInIndex
    : selectChanged([...changed, ...notCommitted]);
}

function nameUntouched(repository: Repository, { event, flag }: Record<"event" | "flag", string>) {
  const others = repository.files.length - selectedFiles(repository).length;
  if (others > 0) {
    report.cannotCheck(
      `${others} files`,
      `What this ${event} does not touch. ${howToLookAtAll(flag)}`,
    );
  }
}

function nameWhatWaits(repository: Repository): void {
  if (isBeforePush) {
    nameUntouched(repository, { event: "push", flag: "--before-push" });
  }
  if (isBeforeCommit) {
    const flag = "--before-commit";
    nameUntouched(repository, { event: "commit", flag });
    report.cannotCheck(
      "Every file",
      `Whether anything is unused, and what earlier commits hold. ${howToLookAtAll(flag)}`,
    );
  }
}

async function readOutgoing(): Promise<Outgoing> {
  if (isBeforeCommit) {
    return onlyTheBranch(root);
  }
  const told = isBeforePush ? await text(process.stdin) : "";
  return told ? readPush(told) : whatIsCheckedOut(root);
}

function select(pushed: Outgoing): Selection {
  if (isBeforeCommit) {
    return selectStaged();
  }
  return isBeforePush ? selectPushed(pushed) : Selection.everything;
}

const settings = requireSettings();
const outgoing = await readOutgoing();
const selection = select(outgoing);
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
  nameWhatWaits(repository);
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
process.stdout.write(`\n${report.summarize()}\n`);
process.exitCode = report.problems.length > 0 ? 1 : 0;
