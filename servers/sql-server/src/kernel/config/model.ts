import { isPlainObject } from "../policy/values.mjs";
import { compileSchema } from "./schema-validate.ts";
import { validateSemantics } from "./semantics.ts";
import type { SqlServerConfig } from "./types.ts";

const SCHEMA_VERSION = 1;

interface ShortPasswordFlag {
  readonly flag: string;
  readonly next: boolean;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

const PASSWORD_KEY = /^(password|passwd|pwd)$/i;
const CONNECTION_STRING_KEY = /^(connection_?string|conn_?str)$/i;
const PASSWORD_PAIR = /(^|[;\s])(password|passwd|pwd)\s*=/i;
const CONNECTION_STRING_PAIR =
  /(^|;)\s*(server|data source|addr|address|network address|initial catalog|database|user id|uid|authentication)\s*=/i;
const CONNECTION_URL = /^(jdbc:)?(sqlserver|mssql):\/\//i;
const PASSWORD_FLAG =
  /^(?:(?:--?|\/)(?:[\w-]*(?:password|passwd|pwd|passphrase)|(?:[\w-]*[-_])?pass)(?:[=:]|$)|-p[=:])/i;
const SHORT_PASSWORD_FLAGS = new Map<string, ShortPasswordFlag>([
  ...["sqlcmd", "bcp", "osql"].map((name): [string, ShortPasswordFlag] => [
    name,
    { flag: "-P", next: true },
  ]),
  ...[
    "mysql",
    "mysqldump",
    "mysqladmin",
    "mysqlsh",
    "mysqlimport",
    "mysqlcheck",
    "mariadb",
    "mariadb-dump",
    "mariadb-admin",
  ].map((name): [string, ShortPasswordFlag] => [name, { flag: "-p", next: false }]),
]);
const SECRET_LOCATION = /^(?:env|file):./;

const programOf = (path: unknown): string =>
  typeof path === "string"
    ? (path.split(/[\\/]/).pop() ?? "").replace(/\.(?:exe|cmd|sh|bat)$/i, "").toLowerCase()
    : "";

function nextPasswordArg(
  argv: readonly unknown[],
  i: number,
  short: ShortPasswordFlag | undefined,
  isNamed: boolean,
): number | undefined {
  const element = argv[i];
  if (typeof element !== "string") {
    return undefined;
  }
  if (!(short?.next ?? true) && (!isNamed || element === "--password")) {
    return undefined;
  }
  const next = argv[i + 1];
  if (
    typeof next !== "string" ||
    next.startsWith("-") ||
    (element.startsWith("/") && next.startsWith("/"))
  ) {
    return undefined;
  }
  return SECRET_LOCATION.test(next) ? undefined : i + 1;
}

function passwordFlagAt(
  argv: readonly unknown[],
  i: number,
  short: ShortPasswordFlag | undefined,
): number | undefined {
  const element = argv[i];
  if (i === 0 || typeof element !== "string") {
    return undefined;
  }
  const named = PASSWORD_FLAG.exec(element);
  const flag =
    named ?? (short !== undefined && element.startsWith(short.flag) ? [short.flag] : null);
  if (flag === null) {
    return undefined;
  }
  const matched = flag[0];
  if (matched === undefined) {
    return undefined;
  }
  const attached = element.slice(matched.length);
  if (attached !== "" || /[=:]$/.test(matched)) {
    return SECRET_LOCATION.test(attached.replace(/^[=:]/, "")) ? undefined : i;
  }
  return nextPasswordArg(argv, i, short, named !== null);
}

const passwordFlagsIn = (argv: readonly unknown[]): number[] => {
  const short = SHORT_PASSWORD_FLAGS.get(programOf(argv[0]));
  const indices: number[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const found = passwordFlagAt(argv, i, short);
    if (found !== undefined) {
      indices.push(found);
    }
  }
  return indices;
};

function refuseLiteralArray(node: readonly unknown[], path: string): void {
  if (path.endsWith("/command")) {
    const [at] = passwordFlagsIn(node);
    if (at !== undefined) {
      throw new ConfigError(
        `${path}/${at}: holds a literal password; name where the helper finds it, never the value`,
      );
    }
  }
  for (let i = 0; i < node.length; i += 1) {
    refuseLiterals(node[i], `${path}/${i}`);
  }
}

function refuseLiteralString(node: string, path: string): void {
  if (PASSWORD_PAIR.test(node)) {
    throw new ConfigError(
      `${path}: holds a literal password; name an environment variable instead`,
    );
  }
  if (CONNECTION_STRING_PAIR.test(node) || CONNECTION_URL.test(node)) {
    throw new ConfigError(
      `${path}: holds a literal connection string; give server, port and databases as separate properties`,
    );
  }
}

function refuseLiteralObject(node: Record<string, unknown>, path: string): void {
  for (const [key, value] of Object.entries(node)) {
    const at = `${path}/${key}`;
    if (PASSWORD_KEY.test(key) && !isPlainObject(value)) {
      throw new ConfigError(`${at}: holds a literal password; use { "env": "<VARIABLE>" }`);
    }
    if (CONNECTION_STRING_KEY.test(key)) {
      throw new ConfigError(
        `${at}: a literal connection string is not allowed; give server, port and databases as separate properties`,
      );
    }
    refuseLiterals(value, at);
  }
}

function refuseLiterals(node: unknown, path: string): void {
  if (Array.isArray(node)) {
    refuseLiteralArray(node, path);
    return;
  }
  if (typeof node === "string") {
    refuseLiteralString(node, path);
    return;
  }
  if (!isPlainObject(node)) {
    return;
  }
  refuseLiteralObject(node, path);
}

export function createConfigParser(schema: unknown): (config: unknown) => SqlServerConfig {
  const validateV1 = compileSchema(schema);
  return (config: unknown): SqlServerConfig => {
    if (!isPlainObject(config)) {
      throw new ConfigError("the config must be a JSON object");
    }
    if (!Object.hasOwn(config, "schemaVersion")) {
      throw new ConfigError("missing schemaVersion");
    }
    if (config.schemaVersion !== SCHEMA_VERSION) {
      throw new ConfigError(
        `unsupported schemaVersion; this server reads schemaVersion ${SCHEMA_VERSION}`,
      );
    }
    refuseLiterals(config, "");
    const errors = validateV1(config);
    if (errors.length) {
      throw new ConfigError(
        `the config does not match config.v1.schema.json:\n${errors.join("\n")}`,
      );
    }
    const parsed = config as unknown as SqlServerConfig;
    const broken = validateSemantics(parsed);
    if (broken.length) {
      throw new ConfigError(`the config breaks a rule across its keys:\n${broken.join("\n")}`);
    }
    return parsed;
  };
}

export function parseConfigText(text: string, source: string): unknown {
  try {
    return JSON.parse(text.startsWith("\uFEFF") ? text.slice(1) : text);
  } catch {
    throw new ConfigError(`cannot parse ${source}: it is not valid JSON`);
  }
}
