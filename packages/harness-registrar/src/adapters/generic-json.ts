import {
  type ServerDescriptor,
  type ServerTransport,
  validateDescriptor,
  validateServerName,
} from "../descriptor.ts";
import type { ApplyResult, HarnessAdapter, RegisterOptions, RegistrationPlan } from "../ports.ts";
import { evaluateInteractiveApprovalSafety } from "../safety.ts";
import { composeWrapper } from "../wrapper.ts";
import { type AdapterSafetyContext, assertMayRegister } from "./registration.ts";
import { toServerEntry } from "./server-entry.ts";

function toGenericEntry(transport: ServerTransport): Record<string, unknown> {
  const entry = toServerEntry(transport);
  return transport.kind === "http" &&
    transport.headers !== undefined &&
    Object.keys(transport.headers).length > 0
    ? { ...entry, headers: { ...transport.headers } }
    : entry;
}

export function createGenericJsonAdapter(context: AdapterSafetyContext = {}): HarnessAdapter {
  const adapter: HarnessAdapter = {
    id: "json",
    supportsInteractiveApproval: false,

    async plan(
      descriptor: ServerDescriptor,
      options: RegisterOptions = {},
    ): Promise<RegistrationPlan> {
      validateDescriptor(descriptor);
      const transport = composeWrapper(descriptor.transport, options.wrapper);
      const safety = evaluateInteractiveApprovalSafety(
        descriptor,
        adapter,
        options,
        context.getVerifiedHarnesses?.(),
      );
      const payload = {
        mcpServers: {
          [descriptor.name]: toGenericEntry(transport),
        },
      };
      const content = `${JSON.stringify(payload, null, 2)}\n`;
      return {
        harness: "json",
        serverName: descriptor.name,
        actions: [{ kind: "stdout", content }],
        ...safety,
        notes: [],
      };
    },

    async apply(descriptor: ServerDescriptor, options: RegisterOptions = {}): Promise<ApplyResult> {
      assertMayRegister(descriptor, adapter, options, context);
      const plan = await adapter.plan(descriptor, options);
      const action = plan.actions[0];
      const output = action?.kind === "stdout" ? action.content : "";
      if (options.dryRun) {
        return { plan, applied: false, output };
      }
      return { plan, applied: true, output };
    },

    async planRemove(name: string): Promise<RegistrationPlan> {
      validateServerName(name);
      return {
        harness: "json",
        serverName: name,
        actions: [],
        warnings: [],
        notes: [
          `Generic JSON harness does not persist registrations on disk; remove "${name}" from your client's mcpServers JSON manually.`,
        ],
      };
    },

    async remove(name: string): Promise<ApplyResult> {
      const plan = await adapter.planRemove(name);
      return { plan, applied: false };
    },
  };

  return adapter;
}
