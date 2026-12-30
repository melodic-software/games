#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { createRegistrar, RegistrarError } from "@melodic-software/harness-registrar";

import { ConfigError } from "#dist/core/config.js";
import { approvalOptOutProblems } from "#dist/core/policy.js";
import { loadConfigFile, projectDirOf, resolveStateDir } from "#dist/node/config-file.js";
import { createSqlServerDescriptor, DEFAULT_ENTRY_PATH } from "#dist/node/descriptor.js";

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

const HELP_TEXT = `Usage:
  register.mjs register --config <path> [--harness <claude-code|codex|antigravity|json>]
    [--environment <name>...] [--name <name>] [--write] [--no-approval]
    [--state-dir <abs-path>] [--project-dir <abs-path>]
    [--scope <user|local>] [--mode <plugin|global>]
    [--wrapper <cmd...>] [--no-env-forward]
    [--config-path <path>] [--plugin-dir <dir>] [--disabled]
    [--dry-run] [--unsafe-allow-unverified-write]

  register.mjs remove --harness <claude-code|codex|antigravity|json> [--name <name>]
    [--scope <user|local>] [--mode <plugin|global>]
    [--config-path <path>] [--plugin-dir <dir>] [--dry-run]
`;

const CLI_OPTIONS = {
  harness: { type: "string", default: "claude-code" },
  config: { type: "string" },
  environment: { type: "string", multiple: true },
  name: { type: "string", default: "sql-server" },
  write: { type: "boolean" },
  "no-approval": { type: "boolean" },
  "state-dir": { type: "string" },
  "project-dir": { type: "string" },
  scope: { type: "string" },
  mode: { type: "string" },
  wrapper: { type: "string", multiple: true },
  "no-env-forward": { type: "boolean" },
  "config-path": { type: "string" },
  "plugin-dir": { type: "string" },
  disabled: { type: "boolean" },
  "dry-run": { type: "boolean" },
  "unsafe-allow-unverified-write": { type: "boolean" },
};

const refsOf = (auth) => (auth?.type === "sql-login" ? [auth.user.env, auth.password.env] : []);

const takesWrites = (config, entry) =>
  entry.write !== undefined &&
  (entry.write.mode ?? config.defaults?.write?.mode ?? "off") !== "off";

function forwardedNames(config, environments, writeEnabled) {
  const vars = environments
    .map((name) => config.environments[name])
    .filter((entry) => entry !== undefined)
    .flatMap((entry) => [
      ...refsOf(entry.auth),
      ...(writeEnabled && takesWrites(config, entry) ? refsOf(entry.write?.auth) : []),
    ])
    .filter((name) => ENV_NAME.test(name));
  return [...new Set(vars)];
}

function parseWrapperTokens(raw) {
  if (raw === undefined || raw.length === 0) {
    return undefined;
  }
  if (raw.length === 1) {
    const single = raw[0]?.trim() ?? "";
    return single === "" ? undefined : single.split(/\s+/);
  }
  return raw;
}

function assertSafeScope(scope) {
  if (scope === "project") {
    throw new RegistrarError(
      "INVALID_OPTIONS",
      "Refusing project scope for sql-server: project configuration lives inside the repository that agents can edit. Use user or local scope.",
    );
  }
}

function formatPlan(plan) {
  const lines = [
    `# Plan (${plan.harness}: ${plan.serverName})`,
    ...(plan.blockedReason === undefined ? [] : [`BLOCKED: ${plan.blockedReason}`]),
    ...plan.actions.map((action) => {
      if (action.kind === "command") {
        return `$ ${[action.command, ...action.args].join(" ")}`;
      }
      if (action.kind === "write-file") {
        return `WRITE ${action.path}\n${action.content.trimEnd()}`;
      }
      if (action.kind === "remove-path") {
        return `REMOVE ${action.path}`;
      }
      return action.content.trimEnd();
    }),
    ...plan.warnings.map((w) => `WARNING: ${w}`),
    ...plan.notes.map((n) => `NOTE: ${n}`),
  ];
  return `${lines.join("\n")}\n`;
}

function buildOptions(values) {
  const wrapper = parseWrapperTokens(values.wrapper);
  return {
    ...(values.scope === undefined ? {} : { scope: values.scope }),
    ...(values.mode === undefined ? {} : { mode: values.mode }),
    ...(wrapper === undefined ? {} : { wrapper }),
    ...(values["dry-run"] ? { dryRun: true } : {}),
    ...(values["unsafe-allow-unverified-write"] ? { unsafeAllowUnverifiedWrite: true } : {}),
    ...(values["config-path"] === undefined ? {} : { configPath: values["config-path"] }),
    ...(values["plugin-dir"] === undefined ? {} : { pluginDir: values["plugin-dir"] }),
    ...(values.disabled ? { disabled: true } : {}),
  };
}

function descriptorFromConfig({
  config,
  configPath,
  stateDir,
  projectDir,
  name = "sql-server",
  environments,
  write,
  approvalOptOut = false,
  nodePath = process.execPath,
  entryPath = DEFAULT_ENTRY_PATH,
  forwardEnv = true,
}) {
  const allowed = environments?.length ? [...environments] : Object.keys(config.environments);
  const missing = allowed.find((env) => !Object.hasOwn(config.environments, env));
  if (missing !== undefined) {
    return { ok: false, reason: `environment ${missing} is not in the config` };
  }
  const writeEnabled =
    write === undefined
      ? allowed.some((e) => takesWrites(config, config.environments[e]))
      : Boolean(write);
  const localWriteOnly =
    writeEnabled &&
    allowed.every((e) => {
      const entry = config.environments[e];
      return !takesWrites(config, entry) || Boolean(entry.local);
    });
  const notes = [];
  let optOut = false;
  if (approvalOptOut) {
    const problems = approvalOptOutProblems(config, allowed, {
      write: writeEnabled,
    });
    if (problems.length === 0) {
      optOut = true;
    } else {
      notes.push(...problems.map((p) => `--no-approval left out: ${p}`));
    }
  }
  const envNames = forwardEnv ? forwardedNames(config, allowed, writeEnabled) : [];
  const descriptor = createSqlServerDescriptor({
    name,
    command: nodePath,
    entryPath,
    configPath: resolve(configPath),
    stateDir,
    projectDir,
    environments: allowed,
    writeEnabled,
    localWriteOnly,
    approvalOptOut: optOut,
    envNames,
  });
  return {
    ok: true,
    descriptor,
    environments: allowed,
    write: writeEnabled,
    localWriteOnly,
    approvalOptOut: optOut,
    envNames,
    notes,
  };
}

async function runRegister(values, io) {
  if (!values.config) {
    io.stderr(`register: --config is required\n${HELP_TEXT}`);
    return 2;
  }
  assertSafeScope(values.scope);
  const config = loadConfigFile(values.config, {
    projectDir: io.projectDir ?? projectDirOf(values["project-dir"]),
  });
  const built = descriptorFromConfig({
    config,
    configPath: values.config,
    stateDir: values["state-dir"] ?? resolveStateDir({ env: io.env, platform: io.platform }),
    projectDir: values["project-dir"],
    name: values.name,
    environments: values.environment,
    write: Boolean(values.write),
    approvalOptOut: Boolean(values["no-approval"]),
    forwardEnv: !values["no-env-forward"],
  });
  if (!built.ok) {
    io.stderr(`register: ${built.reason}\n`);
    return 1;
  }
  for (const note of built.notes) {
    io.stderr(`NOTE: ${note}\n`);
  }
  const opts = buildOptions(values);
  if (values["dry-run"]) {
    const plan = await io.registrar.plan(values.harness, built.descriptor, opts);
    io.stdout(formatPlan(plan));
    return plan.blockedReason === undefined ? 0 : 1;
  }
  const result = await io.registrar.apply(values.harness, built.descriptor, opts);
  for (const warning of result.plan.warnings) {
    io.stderr(`WARNING: ${warning}\n`);
  }
  for (const note of result.plan.notes) {
    io.stderr(`NOTE: ${note}\n`);
  }
  if (result.output !== undefined) {
    io.stdout(result.output);
  }
  return 0;
}

async function runRemove(values, io) {
  const opts = buildOptions(values);
  if (values["dry-run"]) {
    const plan = await io.registrar.planRemove(values.harness, values.name, opts);
    io.stdout(formatPlan(plan));
    return 0;
  }
  const result = await io.registrar.remove(values.harness, values.name, opts);
  for (const note of result.plan.notes) {
    io.stderr(`NOTE: ${note}\n`);
  }
  if (result.output !== undefined) {
    io.stdout(result.output);
  }
  return 0;
}

function buildCliIo(overrides) {
  return {
    stdout: overrides.stdout ?? ((text) => process.stdout.write(text)),
    stderr: overrides.stderr ?? ((text) => process.stderr.write(text)),
    env: overrides.env ?? process.env,
    platform: overrides.platform ?? process.platform,
    projectDir: overrides.projectDir,
    registrar: overrides.registrar ?? createRegistrar(),
  };
}

function parseRegisterCommand(argv) {
  const isNamed = argv[0] === "register" || argv[0] === "remove";
  const sub = isNamed ? argv[0] : "register";
  const args = isNamed ? argv.slice(1) : argv;
  const { values } = parseArgs({
    args,
    options: CLI_OPTIONS,
    strict: true,
    allowPositionals: false,
  });
  return { sub, values };
}

export async function runRegisterCli(argv, overrides = {}) {
  const io = buildCliIo(overrides);
  if (argv.length === 0 || ["--help", "-h", "help"].includes(argv[0])) {
    io.stdout(HELP_TEXT);
    return 0;
  }
  let parsed;
  try {
    parsed = parseRegisterCommand(argv);
  } catch (error) {
    io.stderr(`register: ${error instanceof Error ? error.message : String(error)}\n${HELP_TEXT}`);
    return 2;
  }
  try {
    return parsed.sub === "remove"
      ? await runRemove(parsed.values, io)
      : await runRegister(parsed.values, io);
  } catch (error) {
    if (error instanceof ConfigError || error instanceof RegistrarError) {
      io.stderr(`register: ${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

const isDirect =
  Boolean(process.argv[1]) &&
  (() => {
    try {
      return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    } catch {
      return false;
    }
  })();

if (isDirect) {
  process.exitCode = await runRegisterCli(process.argv.slice(2));
}
