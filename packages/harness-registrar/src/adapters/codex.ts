import { type ServerDescriptor, validateDescriptor } from "../descriptor.ts";
import type {
  ApplyResult,
  ExecPort,
  HarnessAdapter,
  PlannedCommand,
  RegisterOptions,
  RegistrationPlan,
} from "../ports.ts";
import { evaluateInteractiveApprovalSafety } from "../safety.ts";
import { composeWrapper } from "../wrapper.ts";
import {
  type AdapterSafetyContext,
  addWithCli,
  assertMayRegister,
  planCliRemoval,
  removeWithCli,
} from "./registration.ts";

function buildAddPlan(
  descriptor: ServerDescriptor,
  options: RegisterOptions,
): { args: readonly string[]; warnings: string[]; notes: string[] } {
  const transport = composeWrapper(descriptor.transport, options.wrapper);
  const warnings: string[] = [];
  const notes: string[] = [];

  if (transport.kind === "stdio") {
    const args: string[] = ["mcp", "add"];
    if (transport.env !== undefined) {
      const sortedKeys = Object.keys(transport.env).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      for (const key of sortedKeys) {
        const value = transport.env[key];
        if (value !== undefined) {
          args.push("--env", `${key}=${value}`);
        }
      }
    }
    args.push(descriptor.name, "--", transport.command, ...transport.args);
    return { args, warnings, notes };
  }

  const args: string[] = ["mcp", "add", descriptor.name, "--url", transport.url];
  if (transport.oauth ?? true) {
    notes.push(
      `If "${descriptor.name}" uses OAuth authentication, complete login with: codex mcp login ${descriptor.name}`,
    );
  }
  if (transport.headers !== undefined && Object.keys(transport.headers).length > 0) {
    warnings.push(
      "codex mcp add does not accept arbitrary HTTP headers on the command line; configure bearer-token auth or OAuth via `codex mcp login`.",
    );
  }
  return { args, warnings, notes };
}

export function createCodexAdapter(
  exec: ExecPort,
  context: AdapterSafetyContext = {},
): HarnessAdapter {
  const adapter: HarnessAdapter = {
    id: "codex",
    supportsInteractiveApproval: false,

    async plan(descriptor, options = {}): Promise<RegistrationPlan> {
      validateDescriptor(descriptor);
      const { args, warnings, notes } = buildAddPlan(descriptor, options);
      const safety = evaluateInteractiveApprovalSafety(
        descriptor,
        adapter,
        options,
        context.getVerifiedHarnesses?.(),
      );
      const action: PlannedCommand = { kind: "command", command: "codex", args };
      return {
        harness: "codex",
        serverName: descriptor.name,
        actions: [action],
        ...safety,
        warnings: [...safety.warnings, ...warnings],
        notes,
      };
    },

    async apply(descriptor, options = {}): Promise<ApplyResult> {
      assertMayRegister(descriptor, adapter, options, context);
      const plan = await adapter.plan(descriptor, options);
      return options.dryRun
        ? { plan, applied: false }
        : await addWithCli(exec, plan, {
            transportKind: descriptor.transport.kind,
            removeArgs: ["mcp", "remove", descriptor.name],
          });
    },

    async planRemove(name): Promise<RegistrationPlan> {
      return planCliRemoval("codex", name, { command: "codex", args: ["mcp", "remove", name] });
    },

    async remove(name, options = {}): Promise<ApplyResult> {
      return await removeWithCli(exec, await adapter.planRemove(name, options), options);
    },
  };

  return adapter;
}
