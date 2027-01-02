import { readFile } from "node:fs/promises";
import { text } from "node:stream/consumers";

import {
  type ExecPort,
  exitCodeForError,
  formatDiagnosticError,
  type ResourceKind,
} from "@melodic-software/github-cli";

import {
  ALLOW_DELETE_OPTION,
  ALLOW_DISPATCH_OPTION,
  type ConfigEnvPort,
  type ConfigFsPort,
  DELETE_ENABLED_ENV_VAR,
  DISPATCH_ENABLED_ENV_VAR,
  loadCloudAgentConfig,
  type ResolvedCloudAgentConfig,
} from "./config.ts";
import { type CloudAgentService, createCloudAgentService } from "./core.ts";
import { type BoundedRunKind, MAX_TITLE_CHARS } from "./dispatch-context.ts";
import { CloudAgentError } from "./errors.ts";
import type { ConsolePort, FetchPort, GitHubPort } from "./port-types.ts";

export const CLI_VERSION = "0.1.0";

export interface CliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly readStdin?: (() => Promise<string>) | undefined;
  readonly readFile?: ((filePath: string) => Promise<string>) | undefined;
}

export interface RunCliOptions {
  readonly allowDispatch?: boolean | undefined;
  readonly allowDelete?: boolean | undefined;
  readonly config?: ResolvedCloudAgentConfig | undefined;
  readonly fs?: ConfigFsPort | undefined;
  readonly env?: ConfigEnvPort | undefined;
  readonly github?: GitHubPort | undefined;
  readonly console?: ConsolePort | undefined;
  readonly exec?: ExecPort | undefined;
  readonly fetchImpl?: FetchPort | undefined;
  readonly io?: CliIo | undefined;
}

interface ParsedFlags {
  readonly singles: ReadonlyMap<string, string>;
  readonly multis: ReadonlyMap<string, readonly string[]>;
  readonly booleans: ReadonlySet<string>;
}

export const HELP_TEXT = `cloud-agent ${CLI_VERSION} — starts, checks and cancels agents that run in the cloud

Usage:
  cloud-agent <command> [options]

Global options:
  --config <path>          Explicit config file (overrides CLOUD_AGENT_CONFIG)
  -V, --version            Show version
  -h, --help               Show this help text

Write opt-ins (these commands are refused without theirs):
  --${ALLOW_DISPATCH_OPTION}         dispatch, delegate, cancel (or ${DISPATCH_ENABLED_ENV_VAR}=true)
  --${ALLOW_DELETE_OPTION}           delete (or ${DELETE_ENABLED_ENV_VAR}=true)

Commands:
  targets
  describe       --repo <o/r>
                 Says whether each kind of run can start, how many starts each limit on
                 active runs leaves, and what is left of the REST and GraphQL rate limits.
                 GitHub's secondary limit on writes in a short time cannot be read.
  start-readonly --repo <o/r> --title <text> --task <text> [--context-repo <o/r> ...]
                 [--branch <name>]
                 The title names the task in the imperative mood, in at most ${MAX_TITLE_CHARS} characters.
                 The run name starts with it, for both kinds of run.
                 The agent reads the default branch, or <name>. It gets a sandboxed
                 shell when the config sets readonlyRun.verifyMode, and none otherwise.
  start-draft-pr --repo <o/r> --title <text> --task <text> [--context-repo <o/r> ...]
                 [--branch <name>] [--closes-issue <num>]
                 The draft starts from <name> and targets it, instead of the default branch.
                 Merging its pull request closes the issue <num> of the same repository.
                 GitHub does that only on the default branch, so leave out --branch then.
                 The answer names the open pull requests that change files or folders
                 that the task names, and counts the other active draft runs.
  dispatch       --repo <o/r> --workflow <file.yml> [--ref main] [--input k=v ...]
                 [--context-repo <o/r> ...] [--prefetch-url <https-url> ...]
  delegate       --repo <o/r> --title <text> [--body <text> | --body-file <path|->]
                 [--label <l> ...] [--parent <num>] [--trigger-label <l> ...]
                 [--workflow <file.yml>] [--ref main] [--input k=v ...]
                 [--context-repo <o/r> ...] [--prefetch-url <https-url> ...]
                 [--no-issue-number-input] [--issue-number-key <key>]
  status         --repo <o/r> --kind <issue|pr|run> --id <num>
  cancel         --repo <o/r> --run <num>
  delete         --repo <o/r> --run <num> --confirm   (IRREVERSIBLE: permanently deletes run logs & artifacts)

Prints JSON. Exit codes: 0 done, 1 failed or refused, 2 wrong usage.
`;

const MULTI_FLAGS = new Set(["input", "label", "trigger-label", "context-repo", "prefetch-url"]);
const BOOLEAN_FLAGS = new Set([
  "help",
  "version",
  "no-issue-number-input",
  "confirm",
  ALLOW_DISPATCH_OPTION,
  ALLOW_DELETE_OPTION,
]);
const START_FLAGS: ReadonlySet<string> = new Set([
  "config",
  "help",
  "repo",
  "title",
  "task",
  "context-repo",
  "branch",
]);
const REMOVED_FLAG_MESSAGES: ReadonlyMap<string, string> = new Map([
  [
    "run-tests",
    "--run-tests is no longer needed: every read-only run now uses readonlyRun.verifyMode when the config sets it. Remove the option.",
  ],
]);
const ALLOWED_FLAGS_BY_COMMAND: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  targets: new Set(["config", "help", "version"]),
  describe: new Set(["config", "help", "repo"]),
  "start-readonly": START_FLAGS,
  "start-draft-pr": new Set([...START_FLAGS, "closes-issue"]),
  dispatch: new Set([
    "config",
    "help",
    ALLOW_DISPATCH_OPTION,
    "repo",
    "workflow",
    "ref",
    "input",
    "context-repo",
    "prefetch-url",
  ]),
  delegate: new Set([
    "config",
    "help",
    ALLOW_DISPATCH_OPTION,
    "repo",
    "title",
    "body",
    "body-file",
    "label",
    "parent",
    "trigger-label",
    "workflow",
    "ref",
    "input",
    "context-repo",
    "prefetch-url",
    "no-issue-number-input",
    "issue-number-key",
  ]),
  status: new Set(["config", "help", "repo", "kind", "id"]),
  cancel: new Set(["config", "help", ALLOW_DISPATCH_OPTION, "repo", "run"]),
  delete: new Set(["config", "help", ALLOW_DELETE_OPTION, "repo", "run", "confirm"]),
});

function consumeFlagValue(
  args: readonly string[],
  index: number,
  token: string,
  eqIndex: number,
): { readonly value: string; readonly consumedNext: boolean } {
  if (eqIndex >= 0) {
    return { value: token.slice(eqIndex + 1), consumedNext: false };
  }
  const key = token.slice(2);
  const next = args[index + 1];
  if (next === undefined) {
    throw new CloudAgentError("USAGE", `Missing value for flag --${key}`);
  }
  return { value: next, consumedNext: true };
}

function recordFlagValue(
  singles: Map<string, string>,
  multis: Map<string, string[]>,
  key: string,
  value: string,
): void {
  if (MULTI_FLAGS.has(key)) {
    const list = multis.get(key) ?? [];
    list.push(value);
    multis.set(key, list);
    return;
  }
  singles.set(key, value);
}

function assertFlagAllowed(command: string, key: string): void {
  const removed = REMOVED_FLAG_MESSAGES.get(key);
  if (removed !== undefined) {
    throw new CloudAgentError("USAGE", removed);
  }
  const allowed = ALLOWED_FLAGS_BY_COMMAND[command];
  if (allowed !== undefined && !allowed.has(key)) {
    throw new CloudAgentError(
      "USAGE",
      `Unknown flag "--${key}" for command "${command}".`,
      `Valid flags for ${command}: ${[...allowed].map((f) => `--${f}`).join(", ")}.`,
    );
  }
}

function resolveFlagKey(token: string): { readonly key: string; readonly eqIndex: number } {
  if (!token.startsWith("--")) {
    throw new CloudAgentError("USAGE", `Unexpected positional argument: "${token}"`);
  }
  const eqIndex = token.indexOf("=");
  const key = eqIndex >= 0 ? token.slice(2, eqIndex) : token.slice(2);
  return { key, eqIndex };
}

function assertNoTrailingPositionals(args: readonly string[], index: number): void {
  if (index < args.length - 1) {
    throw new CloudAgentError(
      "USAGE",
      `Unexpected positional arguments after "--": ${args.slice(index + 1).join(" ")}`,
    );
  }
}

const SHORT_BOOLEAN_FLAGS: Readonly<Record<string, string>> = Object.freeze({
  "-h": "help",
  "-V": "version",
});

function parseFlags(command: string, args: readonly string[]): ParsedFlags {
  const singles = new Map<string, string>();
  const multis = new Map<string, string[]>();
  const booleans = new Set<string>();

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i] ?? "";
    if (token === "--") {
      assertNoTrailingPositionals(args, i);
      break;
    }
    const shortFlag = SHORT_BOOLEAN_FLAGS[token];
    if (shortFlag !== undefined) {
      booleans.add(shortFlag);
      continue;
    }
    const { key, eqIndex } = resolveFlagKey(token);
    assertFlagAllowed(command, key);
    if (BOOLEAN_FLAGS.has(key)) {
      if (eqIndex >= 0) {
        throw new CloudAgentError("USAGE", `Flag --${key} takes no value.`);
      }
      booleans.add(key);
      continue;
    }
    const { value, consumedNext } = consumeFlagValue(args, i, token, eqIndex);
    if (consumedNext) {
      i += 1;
    }
    recordFlagValue(singles, multis, key, value);
  }

  return { singles, multis, booleans };
}

function requireString(flags: ParsedFlags, name: string): string {
  const value = flags.singles.get(name);
  if (value === undefined || value.trim() === "") {
    throw new CloudAgentError("USAGE", `Missing required option --${name}`);
  }
  return value;
}

function parseIntFlag(raw: string, name: string): number {
  if (!/^\d+$/.test(raw.trim())) {
    throw new CloudAgentError("USAGE", `Option --${name} must be a positive integer; got "${raw}"`);
  }
  const value = Number.parseInt(raw.trim(), 10);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new CloudAgentError("USAGE", `Option --${name} must be a positive integer; got "${raw}"`);
  }
  return value;
}

function requireKind(flags: ParsedFlags): ResourceKind {
  const kind = requireString(flags, "kind");
  if (kind !== "issue" && kind !== "pr" && kind !== "run") {
    throw new CloudAgentError("USAGE", `Invalid --kind "${kind}": expected issue, pr, or run.`);
  }
  return kind;
}

function parseKeyValuePairs(pairs: readonly string[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (pairs === undefined) {
    return out;
  }
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx <= 0) {
      throw new CloudAgentError("USAGE", `Invalid --input "${pair}": expected key=value.`);
    }
    out[pair.slice(0, idx)] = pair.slice(idx + 1);
  }
  return out;
}

async function readBodyFileFromPort(
  bodyFile: string,
  io: CliIo,
  fs: ConfigFsPort | undefined,
): Promise<string> {
  if (io.readFile !== undefined) {
    return io.readFile(bodyFile);
  }
  if (fs !== undefined) {
    const content = await fs.readFile(bodyFile);
    if (content === undefined) {
      throw new CloudAgentError(
        "USAGE",
        `Body file not found: ${bodyFile}`,
        "Pass an existing path to --body-file or use --body-file - for stdin.",
      );
    }
    return content;
  }
  return readFile(bodyFile, "utf8");
}

async function resolveDelegateBody(
  flags: ParsedFlags,
  io: CliIo,
  fs?: ConfigFsPort | undefined,
): Promise<string> {
  const bodyFile = flags.singles.get("body-file");
  const inlineBody = flags.singles.get("body");
  if (bodyFile !== undefined && inlineBody !== undefined) {
    throw new CloudAgentError("USAGE", "Specify either --body or --body-file, not both.");
  }
  if (bodyFile === undefined) {
    return inlineBody ?? "";
  }
  if (bodyFile === "-") {
    return (io.readStdin ?? (() => text(process.stdin)))();
  }
  return readBodyFileFromPort(bodyFile, io, fs);
}

function startBoundedRun(service: CloudAgentService, kind: BoundedRunKind, flags: ParsedFlags) {
  const closesIssue = flags.singles.get("closes-issue");
  return service.startBoundedRun(kind, {
    repository: requireString(flags, "repo"),
    title: requireString(flags, "title"),
    task: requireString(flags, "task"),
    contextRepos: flags.multis.get("context-repo"),
    branch: flags.singles.get("branch"),
    closesIssue: closesIssue === undefined ? undefined : parseIntFlag(closesIssue, "closes-issue"),
  });
}

async function executeCommand(
  service: CloudAgentService,
  command: string,
  flags: ParsedFlags,
  context: { readonly io: CliIo; readonly fs?: ConfigFsPort | undefined },
): Promise<unknown> {
  switch (command) {
    case "targets":
      return service.listTargets();

    case "describe":
      return service.describeTarget({ repository: requireString(flags, "repo") });

    case "start-readonly":
      return startBoundedRun(service, "readonlyRun", flags);

    case "start-draft-pr":
      return startBoundedRun(service, "draftPrRun", flags);

    case "dispatch":
      return service.dispatchWorkflow({
        repository: requireString(flags, "repo"),
        workflow: requireString(flags, "workflow"),
        ref: flags.singles.get("ref"),
        inputs: parseKeyValuePairs(flags.multis.get("input")),
        contextRepos: flags.multis.get("context-repo"),
        prefetchUrls: flags.multis.get("prefetch-url"),
      });

    case "delegate": {
      const parentRaw = flags.singles.get("parent");
      const body = await resolveDelegateBody(flags, context.io, context.fs);
      return service.delegateIssue({
        repository: requireString(flags, "repo"),
        title: requireString(flags, "title"),
        body,
        labels: flags.multis.get("label"),
        parentIssueNumber: parentRaw === undefined ? undefined : parseIntFlag(parentRaw, "parent"),
        triggerLabels: flags.multis.get("trigger-label"),
        workflow: flags.singles.get("workflow"),
        ref: flags.singles.get("ref"),
        inputs: parseKeyValuePairs(flags.multis.get("input")),
        contextRepos: flags.multis.get("context-repo"),
        prefetchUrls: flags.multis.get("prefetch-url"),
        includeIssueNumberInput: !flags.booleans.has("no-issue-number-input"),
        issueNumberInputKey: flags.singles.get("issue-number-key"),
      });
    }

    case "status":
      return service.getStatus({
        repository: requireString(flags, "repo"),
        kind: requireKind(flags),
        id: parseIntFlag(requireString(flags, "id"), "id"),
      });

    case "cancel":
      return service.cancelRun({
        repository: requireString(flags, "repo"),
        runId: parseIntFlag(requireString(flags, "run"), "run"),
      });

    case "delete": {
      const runId = parseIntFlag(requireString(flags, "run"), "run");
      if (!flags.booleans.has("confirm")) {
        throw new CloudAgentError(
          "CONFIRMATION_REQUIRED",
          `Refusing irreversible deletion of workflow run ${runId} without --confirm.`,
          "Deleting a workflow run permanently destroys its logs and artifacts. Re-run with --confirm to proceed.",
        );
      }
      return service.deleteRun({ repository: requireString(flags, "repo"), runId });
    }

    default:
      throw new CloudAgentError(
        "USAGE",
        `Unknown command "${command}".`,
        'Run "cloud-agent --help" for usage.',
      );
  }
}

export async function runCli(
  argv: readonly string[],
  options: RunCliOptions = {},
): Promise<number> {
  const io: CliIo = options.io ?? {
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
  };

  if (argv.length === 0 || argv[0] === "-h" || argv[0] === "--help") {
    io.stdout(HELP_TEXT);
    return 0;
  }
  if (argv[0] === "-V" || argv[0] === "--version") {
    io.stdout(`cloud-agent ${CLI_VERSION}\n`);
    return 0;
  }

  try {
    const command = argv[0] ?? "";
    if (!Object.hasOwn(ALLOWED_FLAGS_BY_COMMAND, command)) {
      throw new CloudAgentError(
        "USAGE",
        `Unknown command "${command}".`,
        'Run "cloud-agent --help" for usage.',
      );
    }
    const flags = parseFlags(command, argv.slice(1));
    if (flags.booleans.has("help")) {
      io.stdout(HELP_TEXT);
      return 0;
    }
    if (flags.booleans.has("version")) {
      io.stdout(`cloud-agent ${CLI_VERSION}\n`);
      return 0;
    }

    const config =
      options.config ??
      (await loadCloudAgentConfig({
        configPath: flags.singles.get("config"),
        fs: options.fs,
        env: options.env,
        warn: (message) => io.stderr(`${message}\n`),
      }));

    const service = createCloudAgentService({
      config,
      allowDispatch: options.allowDispatch || flags.booleans.has(ALLOW_DISPATCH_OPTION),
      allowDelete: options.allowDelete || flags.booleans.has(ALLOW_DELETE_OPTION),
      github: options.github,
      console: options.console,
      exec: options.exec,
      fetchImpl: options.fetchImpl,
    });

    const data = await executeCommand(service, command, flags, { io, fs: options.fs });
    io.stdout(`${JSON.stringify(data, null, 2)}\n`);
    return 0;
  } catch (error) {
    io.stderr(`${JSON.stringify(formatDiagnosticError(error))}\n`);
    return exitCodeForError(error);
  }
}
