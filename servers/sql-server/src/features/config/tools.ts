import type { FenceCheck } from "../../kernel/policy/project-fence.ts";
import {
  nonEmptyString,
  REQUIRES_USER_INTERACTION,
  type ToolEntry,
} from "../../kernel/policy/tool-registry.ts";
import type { ConfigHandle } from "../../kernel/session/config-generation-types.ts";

interface ApplyConfigHandlerInput {
  readonly args: {
    readonly configText: string;
    readonly expectedFingerprint: string;
  };
  readonly config: ConfigHandle;
  readonly inside?: FenceCheck | undefined;
}

export const APPLY_CONFIG: ToolEntry = {
  definition: {
    name: "apply_config",
    title: "Apply a change to this server's config",
    description:
      "Replaces this server's config file with configText, only when the file's fingerprint is still expectedFingerprint " +
      "(a result's configHeld or configInvalid note carries it while one is present; otherwise describe_environments reports it). configText must parse and pass the config schema and its rules first; otherwise " +
      "nothing is written. A change that widens the config in force is refused (config-widening) and nothing is written: a person makes it in the file by hand and restarts. " +
      "A person approves every call. Returns each changed key by pointer, never a value: the narrowing keys, which apply on the next call, " +
      "any environment the change closes until restart, and the new fingerprint.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["configText", "expectedFingerprint"],
      properties: {
        configText: nonEmptyString("The whole new config file as JSON text."),
        expectedFingerprint: nonEmptyString(
          "The fingerprint of the config file the change was made from: a result's configHeld or configInvalid note fingerprint when one is present, else describe_environments' fingerprint; sha256: and a lowercase hex digest.",
        ),
      },
    },
    annotations: { destructiveHint: true },
    _meta: { [REQUIRES_USER_INTERACTION]: true },
  },
  statementClass: "config",
  handler: async (input) => {
    const { args, config, inside } = input as unknown as ApplyConfigHandlerInput;
    return config.apply({
      configText: args.configText,
      expectedFingerprint: args.expectedFingerprint,
      inside,
    });
  },
};
