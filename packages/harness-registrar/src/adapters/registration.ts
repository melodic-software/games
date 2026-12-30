import {
  RegistrarError,
  type ServerDescriptor,
  validateDescriptor,
  validateServerName,
} from "../descriptor.ts";
import { HTTP_MCP_ADD_TIMEOUT_MS, STDIO_MCP_ADD_TIMEOUT_MS } from "../node-ports.ts";
import type {
  ApplyResult,
  ExecPort,
  ExecResult,
  HarnessAdapter,
  HarnessId,
  PlannedCommand,
  RegisterOptions,
  RegistrationPlan,
  RemoveOptions,
} from "../ports.ts";
import { assertInteractiveApprovalSafety } from "../safety.ts";

export interface AdapterSafetyContext {
  readonly getVerifiedHarnesses?: () => readonly HarnessId[];
}

/** Every adapter calls this before it registers anything. */
export function assertMayRegister(
  descriptor: ServerDescriptor,
  adapter: HarnessAdapter,
  options: RegisterOptions,
  context: AdapterSafetyContext = {},
): void {
  validateDescriptor(descriptor);
  assertInteractiveApprovalSafety(descriptor, adapter, options, context.getVerifiedHarnesses?.());
}

function commandOf(plan: RegistrationPlan): PlannedCommand {
  const [action] = plan.actions;
  if (action?.kind !== "command") {
    throw new RegistrarError("COMMAND_FAILED", `Missing planned ${plan.harness} command.`);
  }
  return action;
}

function toApplyResult(plan: RegistrationPlan, what: string, result: ExecResult): ApplyResult {
  if (result.exitCode !== 0) {
    throw new RegistrarError(
      "COMMAND_FAILED",
      `${what} failed (exit ${result.exitCode}): ${result.stderr.trim() || result.stdout.trim()}`,
    );
  }
  return {
    plan,
    applied: true,
    ...(result.stdout.trim() === "" ? {} : { output: result.stdout }),
  };
}

const isAlreadyExistsFailure = ({ exitCode, stderr, stdout }: ExecResult): boolean =>
  exitCode !== 0 && /already exists/i.test(`${stderr}\n${stdout}`);

/** Adds a server with the harness's own CLI. An entry that already has the name is replaced. */
export async function addWithCli(
  exec: ExecPort,
  plan: RegistrationPlan,
  {
    transportKind,
    removeArgs,
  }: {
    readonly transportKind: ServerDescriptor["transport"]["kind"];
    readonly removeArgs: readonly string[];
  },
): Promise<ApplyResult> {
  const { command, args } = commandOf(plan);
  const timeoutMs = transportKind === "http" ? HTTP_MCP_ADD_TIMEOUT_MS : STDIO_MCP_ADD_TIMEOUT_MS;
  let result = await exec.exec(command, args, { timeoutMs });
  if (isAlreadyExistsFailure(result)) {
    await exec.exec(command, removeArgs);
    result = await exec.exec(command, args, { timeoutMs });
  }
  return toApplyResult(plan, `${command} mcp add`, result);
}

export function planCliRemoval(
  harness: HarnessId,
  name: string,
  { command, args }: Pick<PlannedCommand, "command" | "args">,
): RegistrationPlan {
  validateServerName(name);
  return {
    harness,
    serverName: name,
    actions: [{ kind: "command", command, args }],
    warnings: [],
    notes: [],
  };
}

export async function removeWithCli(
  exec: ExecPort,
  plan: RegistrationPlan,
  { dryRun }: RemoveOptions,
): Promise<ApplyResult> {
  if (dryRun) {
    return { plan, applied: false };
  }
  const { command, args } = commandOf(plan);
  return toApplyResult(plan, `${command} mcp remove`, await exec.exec(command, args));
}
