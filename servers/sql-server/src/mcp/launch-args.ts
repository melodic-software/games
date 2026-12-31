import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export interface LaunchArgs {
  readonly configPath: string;
  readonly environments: string[];
  readonly write: boolean;
  readonly approvalOptOut?: true;
  readonly stateDir?: string;
  readonly projectDir?: string;
}

const USAGE =
  "usage: sql-server-mcp --config <path> --environment <name> [--environment <name> ...] [--write] [--no-approval] [--state-dir <absolute path>] [--project-dir <absolute path>]";

function parseRawArgs(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      options: {
        config: { type: "string" },
        environment: { type: "string", multiple: true },
        write: { type: "boolean" },
        "no-approval": { type: "boolean" },
        "state-dir": { type: "string" },
        "project-dir": { type: "string" },
      },
      strict: true,
      allowPositionals: false,
    }).values;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new UsageError(`${message}\n${USAGE}`);
  }
}

function validateAbsoluteOptional(value: string | undefined, flag: string): string | undefined {
  if (value !== undefined && !isAbsolute(value)) {
    throw new UsageError(`${flag} must be an absolute path\n${USAGE}`);
  }
  return value;
}

function validateEnvironments(raw: readonly string[] | undefined): string[] {
  const environments = raw === undefined ? [] : [...raw];
  if (environments.length === 0 || environments.some((name) => name === "")) {
    throw new UsageError(`--environment is required\n${USAGE}`);
  }
  const repeated = environments.find((name, i) => environments.indexOf(name) !== i);
  if (repeated !== undefined) {
    throw new UsageError(`--environment ${repeated} is given more than once\n${USAGE}`);
  }
  return environments;
}

export function parseRegistrationArgs(argv: readonly string[]): LaunchArgs {
  const values = parseRawArgs(argv);
  if (typeof values.config !== "string" || values.config === "") {
    throw new UsageError(`--config is required\n${USAGE}`);
  }
  const environments = validateEnvironments(values.environment);
  const stateDir = validateAbsoluteOptional(values["state-dir"], "--state-dir");
  const projectDir = validateAbsoluteOptional(values["project-dir"], "--project-dir");
  return {
    configPath: values.config,
    environments,
    write: Boolean(values.write),
    ...(values["no-approval"] ? { approvalOptOut: true as const } : {}),
    ...(stateDir === undefined ? {} : { stateDir }),
    ...(projectDir === undefined ? {} : { projectDir }),
  };
}
